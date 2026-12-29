import { takeWorker } from '../prepared-worker.js';
import { lookupWorker, releaseLookup } from '../idle-worker.js';
import { Link, onDisconnect } from '../ui/index.js';
import { createConversionSession } from '../conversion-session.js';
const sessions = new Map();
export const getExpansionSession = (id) => sessions.get(id) || null;
export function saveFile(data, name, type = 'text/plain;charset=utf-8') {
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  try {
    Link({ text: name, attrs: { href: url, download: name } }).click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
export function startWorkerJob(
  payload,
  { audio = false, onProgress = () => {}, signal, timeoutMs = 30000 } = {},
) {
  let worker;
  const promise = new Promise((resolve, reject) => {
    let ended = false,
      timer;
    const end = (error, value) => {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      if (!error && !audio && worker) releaseLookup(worker);
      else worker?.terminate();
      error ? reject(error) : resolve(value);
    };
    const abort = () => end(Object.assign(Error('已停止'), { name: 'AbortError' }));
    if (signal?.aborted) {
      reject(Object.assign(Error('已停止'), { name: 'AbortError' }));
      return;
    }
    worker = audio
      ? takeWorker(new URL('../audio-worker.js', import.meta.url), { type: 'module' })
      : lookupWorker(new URL('./worker.js', import.meta.url), { type: 'module' });
    timer = setTimeout(() => end(Error('运算超时，已停止；请缩小输入范围后重试。')), timeoutMs);
    signal?.addEventListener('abort', abort, { once: true });
    worker.onmessage = ({ data }) => {
      if (ended) return;
      if (data.kind === 'progress') {
        onProgress(data);
        return;
      }
      data.error ? end(Error(data.error)) : end(null, data.result ?? data);
    };
    worker.onerror = (event) => {
      event.preventDefault();
      end(Error(event.message || '本地线程无法启动，请重试。'));
    };
    worker.onmessageerror = () => end(Error('无法读取运算结果。'));
    worker.postMessage({ ...payload, resourceBase: new URL('../', import.meta.url).href });
  });
  return promise;
}
export function taskSession(
  view,
  {
    id,
    options = () => ({}),
    execute,
    render,
    save,
    source = 'text',
    onInvalidate = () => {},
    canRun = () => true,
  },
) {
  const api = createConversionSession(view, {
    id,
    source,
    inline: true,
    options,
    canRun,
    onInvalidate,
    render,
    runningText: '正在本地计算…',
    successText: '已完成',
    execute: (input, config, { signal, onProgress }) =>
      execute(input, config, {
        signal,
        onProgress: (p) =>
          onProgress(
            p.message ||
              p.text ||
              `正在处理${p.progress !== undefined ? ' ' + Math.round(p.progress * 100) + '%' : ''}…`,
          ),
      }),
    copy: async (text) => {
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        throw Error('请选中结果后手动复制。');
      }
    },
    save: save || ((result) => saveFile(result.output, '迷雾工具箱-' + id + '.txt')),
  });
  sessions.set(id, api);
  onDisconnect(view.root, () => {
    if (sessions.get(id) === api) sessions.delete(id);
  });
  return api;
}
