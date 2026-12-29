import { takeWorker } from '../prepared-worker.js';
import { captureFailure } from '../feedback/model.js';
import { onDisconnect } from '../ui/index.js';
import { copy, download } from '../round1/common.js';
import { acquireCyberChef, releaseCyberChef } from '../cyberchef-client.js';
import { getCatalogue } from '../chef-tools/catalog.js';
import { foundationRecipe, foundationInput, foundationOutput } from './foundation.js';
import { localizedError } from '../cyberchef-i18n.js';
import { createConversionSession } from '../conversion-session.js';

const sessions = new Map();
export const getConversionSession = (id) => sessions.get(id) || null;

export function conversionSession(view, { id, options, draw }) {
  const api = createConversionSession(view, {
    id: id + '-result',
    options,
    runningText: '正在转换…',
    successText: '转换完成',
    execute: (text, config, hooks) => convert(id, text, config, hooks),
    render: (result, config, text) => draw?.(result, text, config),
    copy,
    save: (result) => download(result.output, id + '-结果.txt'),
    failure(error) {
      captureFailure(error);
      return localizedError(error.message);
    },
  });
  sessions.set(id, api);
  onDisconnect(view.root, () => {
    if (sessions.get(id) === api) sessions.delete(id);
  });
  return api;
}

// Keep these handles local to this execution. A queued event from an old
// Worker must never reject, release or replace the next execution's client.
async function convert(id, text, config, { signal, isRunning, invalidate, onProgress }) {
  let worker, client, rejectWorker;
  const timer = setTimeout(() => {
    if (isRunning()) invalidate('转换超过 30 秒，已停止。');
  }, 30000);
  const stop = () => {
    clearTimeout(timer);
    client?.close();
    worker?.terminate();
    rejectWorker?.(Error('已停止'));
  };
  signal.addEventListener('abort', stop, { once: true });
  try {
    if (id === 'basics' && config.family !== 'radix') {
      const catalogue = await getCatalogue();
      if (!isRunning()) return;
      const recipe = foundationRecipe(catalogue, text, config);
      client = acquireCyberChef(onProgress);
      const input = foundationInput(text, config);
      const cooked = await client.bake(input, recipe, { structured: true });
      if (!isRunning()) return;
      return { output: foundationOutput(cooked, recipe, input) };
    }
    return await new Promise((resolve, reject) => {
      rejectWorker = reject;
      worker = takeWorker(new URL('./worker.js', import.meta.url));
      worker.onmessage = ({ data }) =>
        data.error ? reject(Error(data.error)) : resolve(data.result);
      worker.onerror = (event) => {
        event.preventDefault();
        reject(Error('转换线程加载失败，请重试。'));
      };
      worker.onmessageerror = () => reject(Error('无法读取转换结果。'));
      worker.postMessage({
        kind: id === 'basics' ? 'radix64' : id,
        text,
        options: config,
        resourceBase: new URL('../', import.meta.url).href,
      });
    });
  } finally {
    signal.removeEventListener('abort', stop);
    clearTimeout(timer);
    if (!signal.aborted) {
      worker?.terminate();
      releaseCyberChef(client);
    }
  }
}
