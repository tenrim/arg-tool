import { Button } from './controls.js';
import { Box, Toolbar } from './layout.js';
import { Status, updateStatus } from './feedback.js';
import { Dialog, dialogController } from './overlays.js';

const alternateAnchors = new WeakMap();

// A tool with a file input mode may keep its picker hidden until a file arrives.
export function registerFileDropAnchor(input, visibleControl, { fallbackFor } = {}) {
  alternateAnchors.set(input, { visibleControl, fallbackFor });
}

function visible(node) {
  return (
    node &&
    !node.closest('[hidden],[inert],details:not([open])') &&
    (node.checkVisibility
      ? node.checkVisibility({ visibilityProperty: true })
      : node.getClientRects().length > 0 && getComputedStyle(node).visibility === 'visible')
  );
}

function targets(scope) {
  return [...scope.querySelectorAll('input[type=file]:enabled:not([webkitdirectory])')].flatMap(
    (input) => {
      const label = [...input.labels].find(visible);
      const anchor =
        label || (visible(input) ? input : alternateAnchors.get(input)?.visibleControl);
      if (!visible(anchor)) return [];
      const name =
        input.getAttribute('aria-label') ||
        label?.querySelector('button')?.textContent ||
        input.labels[0]?.textContent.trim() ||
        '选择文件';
      return [{ input, anchor: anchor.closest('[data-file-drop-zone]') || anchor, name }];
    },
  );
}

function accepts(input, files) {
  const formats = input.accept
    .toLowerCase()
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return (
    (input.multiple || files.length === 1) &&
    files.every(
      (file) =>
        !formats.length ||
        formats.some((rule) => {
          if (rule === '*/*') return true;
          if (rule.startsWith('.')) return file.name.toLowerCase().endsWith(rule);
          if (rule.endsWith('/*')) return file.type.toLowerCase().startsWith(rule.slice(0, -1));
          return rule === file.type.toLowerCase();
        }),
    )
  );
}

function deliver(input, files) {
  const transfer = new DataTransfer();
  for (const file of files) transfer.items.add(file);
  input.files = transfer.files;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

export function mountPageFileDrop({ activePanel, openFromHome }) {
  const notice = Status({ className: 'ui-file-drop-notice', hidden: true });
  const choices = Toolbar();
  const cancel = Button({ text: '取消' });
  const picker = Dialog({
    attrs: { 'aria-label': '选择文件放入的位置' },
    children: [Box({ tag: 'h2', text: '将文件放到哪里？' }), choices, cancel],
  });
  document.body.append(notice, picker);
  const dialog = dialogController(picker, { closeButton: cancel });
  let timer,
    revision = 0;
  function hideNotice() {
    clearTimeout(timer);
    notice.hidden = true;
  }
  function announce(message, error = false) {
    clearTimeout(timer);
    updateStatus(notice, message, error ? 'error' : 'info');
    notice.hidden = false;
    timer = setTimeout(hideNotice, 4500);
  }
  const hasFiles = (e) => Array.from(e.dataTransfer?.types || []).includes('Files');
  function scopeFor(target) {
    return (
      target.closest('dialog[open]') ||
      document.querySelector('dialog:modal') ||
      target.closest('.panel:not([hidden])') ||
      activePanel()
    );
  }
  document.addEventListener('dragover', (e) => {
    if (!hasFiles(e) || e.defaultPrevented) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (picker.open) return;
    const message = '松开以载入文件';
    if (notice.hidden || notice.textContent !== message) {
      clearTimeout(timer);
      updateStatus(notice, message);
      notice.hidden = false;
    }
  });
  document.addEventListener('dragleave', (e) => {
    if (!e.relatedTarget) hideNotice();
  });
  document.addEventListener('dragend', hideNotice);
  picker.addEventListener('close', () => {
    if (!picker.open) choices.replaceChildren();
  });
  document.addEventListener('arg:panelchange', () => {
    dialog.close();
    hideNotice();
  });
  document.addEventListener('drop', async (e) => {
    if (!hasFiles(e) || e.defaultPrevented) return;
    e.preventDefault();
    hideNotice();
    const visit = ++revision,
      target = e.target,
      scope = scopeFor(target);
    if (!scope || scope === picker) return;
    const files = Array.from(e.dataTransfer.files);
    if (
      target.closest('label')?.control?.webkitdirectory ||
      Array.from(e.dataTransfer.items).some((item) => item.webkitGetAsEntry?.()?.isDirectory) ||
      !files.length
    ) {
      announce('请拖入文件；导入整个目录时请使用「选择文件夹」。', true);
      return;
    }
    try {
      if (scope.id === 'panel-home') {
        const input = await openFromHome(files);
        if (visit === revision && input) deliver(input, files);
        return;
      }
      const all = targets(scope);
      const local = all.filter(({ input, anchor }) => anchor.contains(target) || target === input);
      const accepted = (local.length ? local : all).filter(({ input }) => accepts(input, files));
      // Some generic pickers forward images to a dedicated picker. Resolve
      // that alias only when the actual destination is visible and eligible.
      const inputs = new Set(accepted.map(({ input }) => input));
      const candidates = accepted.filter(
        ({ input }) => !inputs.has(alternateAnchors.get(input)?.fallbackFor),
      );
      if (!candidates.length) {
        announce(
          !all.length
            ? '当前页面没有可接收文件的入口。'
            : files.length > 1
              ? '当前入口不支持这组文件，请核对数量和格式。'
              : '文件格式不符合当前入口的要求。',
          true,
        );
        return;
      }
      if (candidates.length === 1) {
        deliver(candidates[0].input, files);
        return;
      }
      choices.replaceChildren(
        ...candidates.map(({ input, name }) =>
          Button({
            text: name,
            on: {
              click: () => {
                dialog.close();
                if (targets(scope).some((item) => item.input === input)) deliver(input, files);
              },
            },
          }),
        ),
      );
      dialog.open();
    } catch (error) {
      announce(error.message || '无法载入文件，请使用选择文件按钮。', true);
    }
  });
}
