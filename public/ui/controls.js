import { create, attributes, uid, onDisconnect } from './core.js';
import { animatePresence } from './motion.js';
const textareaFits = new WeakMap();
export function setTextareaValue(node, value, { feedback = true } = {}) {
  node.value = String(value ?? '');
  textareaFits.get(node)?.();
  if (feedback && node.readOnly && node.value) animatePresence(node, { kind: 'feedback' });
}

function button(name, options) {
  const node = create(name, 'button', options);
  if (!node.hasAttribute('type')) node.type = options.type || 'button';
  if (options.variant) node.dataset.variant = options.variant;
  // Graphics controls (e.g. piano keys) own an opaque, meaningful surface.
  // Keep shared press/focus behavior without transferring their paint to a menu.
  if (options.appearance === 'custom') node.dataset.appearance = 'custom';
  if (options.layout === 'stacked') node.dataset.layout = 'stacked';
  if (options.disabled != null) node.disabled = options.disabled;
  if (options.label) node.setAttribute('aria-label', options.label);
  return node;
}
export const Button = (options = {}) => button('button', options);
export function IconButton(options = {}) {
  if (!options.label && !options.attrs?.['aria-label']) throw Error('图标按钮需要可访问名称。');
  return button('icon-button', options);
}
export function Input(options = {}) {
  const node = create('input', 'input', options);
  attributes(node, { type: options.type, placeholder: options.placeholder });
  if (options.value != null) node.value = options.value;
  return node;
}
export function Textarea(options = {}) {
  const node = create('textarea', 'textarea', options);
  attributes(node, { rows: options.rows, placeholder: options.placeholder });
  if (options.value != null) node.value = options.value;
  if (options.autoSize || node.dataset.fit === 'content') {
    node.dataset.fit = 'content';
    let frame,
      lastWidth = -1;
    const minRows = options.minRows || Number(node.dataset.minRows) || 4;
    const maxRows = options.maxRows || Number(node.dataset.maxRows) || 12;
    node.style.setProperty('--ui-textarea-min-rows', minRows);
    const fit = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (
          !node.isConnected ||
          node.closest('[hidden], [data-startup-inert]:not([data-startup-visible])') ||
          !node.clientWidth
        )
          return;
        const style = getComputedStyle(node),
          line = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.75;
        const padding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
        node.style.height = '0px';
        node.style.height = `${Math.min(maxRows * line + padding + 2, Math.max(minRows * line + padding + 2, node.scrollHeight + 2))}px`;
      });
    };
    const resize = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width !== lastWidth) {
        lastWidth = entry.contentRect.width;
        fit();
      }
    });
    resize.observe(node);
    node.addEventListener('input', fit);
    document.addEventListener('arg:preferenceschange', fit);
    textareaFits.set(node, fit);
    onDisconnect(node, () => {
      resize.disconnect();
      node.removeEventListener('input', fit);
      document.removeEventListener('arg:preferenceschange', fit);
      cancelAnimationFrame(frame);
      textareaFits.delete(node);
    });
  }
  return node;
}
export const Select = (options) => create('select', 'select', options);
export const OptionGroup = (options) => create('option-group', 'optgroup', options);
export function Option(text, value = text, defaultSelected = false, selected = false) {
  const node = create('option', 'option', { text });
  node.value = value;
  node.defaultSelected = defaultSelected;
  node.selected = selected;
  return node;
}
export function Field(options = {}) {
  const node = create('field', options.tag || 'label', options);
  if (!options.className) node.classList.add('ui-field');
  if (options.span) node.dataset.span = options.span;
  if (options.labelVisibility) setFieldLabelVisibility(node, options.labelVisibility);
  if (options.label != null) node.append(create('field-label', 'span', { text: options.label }));
  if (options.control) {
    const control = options.control;
    if (!control.id) control.id = uid('field');
    if (node.tagName === 'LABEL') node.htmlFor = control.id;
    node.append(control);
    if (options.description || options.error) {
      const hint = create('field-description', 'span', {
        id: uid('field-hint'),
        text: options.error || options.description,
      });
      node.append(hint);
      control.setAttribute('aria-describedby', hint.id);
      if (options.error) control.setAttribute('aria-invalid', 'true');
    }
  }
  return node;
}
export function setFieldLabelVisibility(field, visibility) {
  if (visibility === 'screen-reader') field.dataset.labelVisibility = visibility;
  else delete field.dataset.labelVisibility;
}
// Search is one control surface. Its nested input must not draw a second frame.
export function SearchField(options = {}) {
  const node = create('search-field', 'label', options);
  if (options.icon) node.append(options.icon);
  if (options.control) {
    const control = options.control;
    if (!control.id) control.id = uid('search');
    node.htmlFor = control.id;
    if (options.label) control.setAttribute('aria-label', options.label);
    node.append(control);
  }
  return node;
}
const fileNameRefresh = new WeakMap();
// Restoring a selection must not start a second read in the owning controller.
export function setFilePickerFiles(input, files, { sourceName = '' } = {}) {
  // Clearing .value mutates the live FileList the caller may need to restore.
  input.files = files ?? new DataTransfer().files;
  // A consumed import can be selected again while its source remains visible.
  fileNameRefresh.get(input)?.(files ? '' : sourceName);
}
export function FilePicker(options = {}) {
  const node = create('file-picker', options.tag || 'label', options);
  if (options.input) {
    if (node.tagName === 'LABEL')
      node.htmlFor = options.input.id || (options.input.id = uid('file'));
    node.append(options.input);
    if (options.triggerLabel) {
      options.input.hidden = true;
      const trigger = Button({
        className: options.buttonClass || 'secondary-button',
        text: options.triggerLabel,
      });
      trigger.addEventListener('click', (event) => {
        event.preventDefault();
        options.input.click();
      });
      node.append(trigger);
      if (options.showFilename !== false) {
        const filename = create('file-name', 'span');
        const refresh = (sourceName = '') => {
          filename.textContent =
            [...options.input.files].map((file) => file.name).join('、') ||
            sourceName ||
            '尚未选择文件';
        };
        const changed = () => refresh();
        refresh();
        fileNameRefresh.set(options.input, refresh);
        // Some controllers are mounted before the wrapper and can finish
        // synchronously. Their accepted or restored source must win.
        options.input.addEventListener('change', changed, true);
        onDisconnect(node, () => {
          options.input.removeEventListener('change', changed, true);
          if (fileNameRefresh.get(options.input) === refresh) fileNameRefresh.delete(options.input);
        });
        node.append(filename);
      }
    }
  }
  return node;
}
export const Link = (options) => create('link', 'a', options);
