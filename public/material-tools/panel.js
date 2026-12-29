import {
  Box,
  Button,
  Disclosure,
  Field,
  Input,
  Link,
  Option,
  Select,
  Status,
  Toolbar,
  updateStatus,
  onDisconnect,
} from '../ui/index.js';

export const node = (tag, text) => Box({ tag, text });
export const select = (values) => Select({ children: values.map(([v, t]) => Option(t, v)) });
export const input = (type, value, attrs = {}) => Input({ type, value, attrs });
export const field = (label, control) => Field({ label, control });
export function download(blob, name) {
  const url = URL.createObjectURL(blob);
  Link({ attrs: { href: url, download: name } }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function png(canvas) {
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(Error('无法导出 PNG。'))), 'image/png'),
  );
}
export function canvas(width, height) {
  if (!(width > 0 && height > 0) || width * height > 24000000 || Math.max(width, height) > 16384)
    throw Error('画面过大，请减少数量或尺寸。');
  const value = node('canvas');
  value.width = width;
  value.height = height;
  value.style.maxWidth = '100%';
  value.style.height = 'auto';
  return value;
}
export function action(text, fn) {
  return Button({ text, on: { click: fn } });
}
export function section(title, label, work) {
  const controls = Toolbar(),
    out = Box(),
    status = Status();
  const run = action(label, execute),
    stop = action('停止', () => {
      clear();
      updateStatus(status, '已停止。');
    });
  const root = Disclosure({
    className: 'material-workspace',
    children: [node('summary', title), controls, Toolbar({ children: [run, stop] }), status, out],
  });
  root.open = true;
  let current,
    resources = [];
  stop.disabled = true;
  function clear() {
    current?.abort();
    current = null;
    for (const release of resources.splice(0)) release();
    out.replaceChildren();
    updateStatus(status, '');
    run.disabled = false;
    stop.disabled = true;
  }
  function execute() {
    clear();
    const controller = new AbortController();
    current = controller;
    run.disabled = true;
    stop.disabled = false;
    updateStatus(status, '正在本机处理…');
    const { signal } = controller;
    const check = () => signal.throwIfAborted();
    return Promise.resolve()
      .then(() =>
        work({
          out,
          check,
          signal,
          keep(release) {
            if (signal.aborted) release();
            else resources.push(release);
          },
          message(text) {
            check();
            updateStatus(status, text);
          },
        }),
      )
      .then(() => {
        if (!signal.aborted) updateStatus(status, '处理完成。', 'success');
      })
      .catch((error) => {
        if (!signal.aborted) {
          clear();
          updateStatus(status, error.message || String(error), 'error');
        }
      })
      .finally(() => {
        if (current === controller) {
          run.disabled = false;
          stop.disabled = true;
        }
      });
  }
  controls.addEventListener('input', clear);
  controls.addEventListener('change', clear);
  const leaving = () => {
    if (run.disabled || resources.length) clear();
  };
  document.addEventListener('arg:panelchange', leaving);
  onDisconnect(root, () => {
    document.removeEventListener('arg:panelchange', leaving);
    clear();
  });
  function sources(items) {
    const links = items.map(([label, href]) =>
      Link({ text: label, attrs: { href, target: '_blank', rel: 'noopener noreferrer' } }),
    );
    root.append(
      Disclosure({ children: [node('summary', '所用项目与来源'), Toolbar({ children: links })] }),
    );
  }
  return { root, controls, out, clear, sources, execute };
}
export async function archive(entries) {
  const [{ zipSync }, { validateArchivePaths }] = await Promise.all([
    import('../vendor/round2/fflate.js'),
    import('../round2/archive-engine.js'),
  ]);
  validateArchivePaths(entries.map(([name]) => name));
  const files = Object.create(null);
  let total = 0;
  for (const [name, value] of entries) {
    const bytes = value instanceof Blob ? new Uint8Array(await value.arrayBuffer()) : value;
    total += bytes.length;
    if (total > 128 * 1024 * 1024) throw Error('打包超过 128 MB。');
    files[name] = bytes;
  }
  return new Blob([zipSync(files, { level: 0 })], { type: 'application/zip' });
}
