// Thin protocol adapter for the unchanged official GCHQ CyberChef ChefWorker.
const MAX_BYTES = 32 * 1024 * 1024;
const RESOURCE_BASE = new URL('./', import.meta.url);
const ROOT = new URL('./vendor/cyberchef/', import.meta.url);
// One idle engine across tool pages; never pool an active/failed computation.
let idleClient = null;
let preparingClient = null;
// Only the visible analysis page requests a speculative, input-free bootstrap.
// A real task can take it mid-download; only an unclaimed bootstrap is cancelled on leave.
export function prepareCyberChef() {
  if ((idleClient && !idleClient.closed) || preparingClient || navigator.connection?.saveData)
    return;
  if (typeof Worker === 'undefined') return;
  const client = new CyberChefClient();
  preparingClient = client;
  client.ready.catch(() => {
    if (preparingClient === client) preparingClient = null;
  });
}
export function cancelCyberChefPreparation() {
  preparingClient?.close();
  preparingClient = null;
}
export function acquireCyberChef(onStatus = () => {}) {
  const client = preparingClient || idleClient;
  if (preparingClient) preparingClient = null;
  else idleClient = null;
  if (!client || client.closed) return new CyberChefClient(onStatus);
  client.onStatus = onStatus;
  return client;
}
export function releaseCyberChef(client) {
  if (!client || client.closed) return;
  if (!client.loaded || client.pending || client.highlightPending) {
    client.close();
    return;
  }
  client.onStatus = () => {};
  client.response = null;
  // Ordered before the next bake, clears the previous Dish but keeps code loaded.
  client.worker.postMessage({ action: 'clearSession' });
  if (idleClient && idleClient !== client) idleClient.close();
  idleClient = client;
}
export class CyberChefClient {
  constructor(onStatus = () => {}) {
    this.onStatus = onStatus;
    this.onStatus('正在加载本地 CyberChef 引擎…');
    this.pending = null;
    this.highlightPending = null;
    this.worker = new Worker(new URL('./cyberchef-worker.js', import.meta.url));
    this.ready = new Promise((resolve, reject) => {
      this.resolveReady = resolve;
      this.rejectReady = reject;
    });
    // UI may create the client before the first bake. Keep failures handled.
    this.ready.catch(() => {});
    this.timer = setTimeout(() => this.fail(new Error('运算引擎加载超时，请重试')), 30000);
    this.worker.onmessage = ({ data: message }) => {
      const data = message.data;
      if (message.action === 'workerLoaded') {
        this.loaded = true;
        clearTimeout(this.timer);
        this.onStatus('引擎已就绪，正在准备计算…');
        this.resolveReady();
      } else if (message.action === 'bootstrapError' || message.action === 'resourceError')
        this.fail(new Error(data.message));
      else if (message.action === 'preparePlist') {
        if (this.pending) this.preparePlist(data, this.pending);
      } else if (message.action === 'bakeComplete') {
        if (!this.pending) return;
        if (data.error) this.rejectBake(new Error(data.error.displayStr || String(data.error)));
        // Upstream OperationError/DishError stop early but keep error=false.
        // A normal completed recipe reports its full length (including disabled steps).
        else if (
          Number.isInteger(data.progress) &&
          data.progress < this.pending.recipeConfig.length &&
          !this.pending.recipeConfig[data.progress]?.breakpoint
        ) {
          this.rejectBake(
            new Error(String(data.dish?.value || '处理链未完成，请检查输入和参数。')),
          );
        } else if ([7, 8].includes(data.dish?.type)) {
          const files = data.dish.type === 7 ? [data.dish.value] : data.dish.value;
          if (
            !Array.isArray(files) ||
            files.length > 256 ||
            files.some((file) => !(file instanceof Blob)) ||
            files.reduce((n, file) => n + file.size, 0) > MAX_BYTES
          ) {
            this.fail(new Error('结果超过 256 个文件或 32 MB，请缩小输入。'));
            return;
          }
          // ChefWorker.js:152-161 transfers getDishAs(ArrayBuffer) by identity.
          // A List<File> is cloneable, but is never a transferable ArrayBuffer.
          if (this.pending.structured || data.dish.type === 8) {
            clearTimeout(this.timer);
            const pending = this.pending;
            this.pending = null;
            pending.resolve({ ...data, files, bytes: new Uint8Array() });
          } else {
            this.response = data;
            this.worker.postMessage({
              action: 'getDishAs',
              data: { dish: data.dish, type: 'ArrayBuffer', id: 'raw' },
            });
          }
        } else if (this.pending?.preserveHtml && data.dish?.type === 3) {
          // DishHTML drops all tags when converting to ArrayBuffer. Single
          // tasks and the full chain need the original output for download.
          clearTimeout(this.timer);
          const pending = this.pending;
          this.pending = null;
          const bytes = new TextEncoder().encode(String(data.dish.value));
          if (bytes.length > MAX_BYTES) {
            pending.reject(new Error('结果超过 32 MB，请缩小输入。'));
            this.close();
            return;
          }
          pending.resolve({ ...data, bytes });
        } else {
          this.response = data;
          this.worker.postMessage({
            action: 'getDishAs',
            data: { dish: data.dish, type: 'ArrayBuffer', id: 'raw' },
          });
        }
      } else if (message.action === 'dishReturned' && data.id === 'raw') {
        const bytes = new Uint8Array(data.value);
        if (bytes.length > MAX_BYTES) {
          this.fail(new Error('结果超过 32 MB，请缩小输入。'));
          return;
        }
        clearTimeout(this.timer);
        const pending = this.pending;
        this.pending = null;
        const response = this.response;
        this.response = null;
        pending?.resolve({ ...response, bytes });
      } else if (message.action === 'bakeError')
        this.rejectBake(new Error(data.error?.displayStr || String(data.error)));
      else if (message.action === 'highlightsCalculated') {
        const task = this.highlightPending;
        this.highlightPending = null;
        task?.resolve(data);
      } else if (message.action === 'statusMessage') this.onStatus(String(data.message));
      else if (message.action === 'progressMessage')
        this.onStatus(`${data.progress} / ${data.total}`);
    };
    this.worker.onerror = (event) => {
      event.preventDefault();
      this.fail(new Error('CyberChef 运算线程出错，请重试'));
    };
    this.worker.onmessageerror = () => this.fail(new Error('运算结果无法读取，请重试'));
    // Hosting may replace the entry URL with a blob bootstrap. The original
    // module directory, not WorkerGlobalScope.location, owns local resources.
    this.worker.postMessage({ action: 'initialize', data: { resourceBase: RESOURCE_BASE.href } });
    this.worker.postMessage({ action: 'setLogLevel', data: 'silent' });
    // A same-origin absolute path also survives Jimp's path.join when it loads
    // bitmap font pages. Passing https:// here gets reduced to https:/ by Jimp.
    this.worker.postMessage({ action: 'docURL', data: ROOT.pathname.replace(/\/$/, '') });
  }
  async preparePlist({ input, port }, pending) {
    const controller = new AbortController();
    pending.plist = controller;
    try {
      const { preparePlist } = await import('./clue-analysis/binary-plist.js');
      if (this.pending !== pending) return;
      const value = await preparePlist(new Uint8Array(input), controller.signal);
      if (this.pending === pending) port.postMessage(value);
    } catch (error) {
      if (this.pending === pending)
        port.postMessage({ error: error.message || '属性列表解析失败。' });
    } finally {
      port.close();
      delete pending.plist;
    }
  }
  async bake(
    input,
    recipeConfig,
    { structured = false, preserveHtml = structured, attemptHighlight = false } = {},
  ) {
    // Chef.mjs:50 and Utils.mjs:476–488 infer Latin-1 from the characters
    // in a string. Feed text as the same UTF-8 bytes as an uploaded file.
    // Keep a leading literal BOM on the string path for character operations
    // (it already forces the upstream UTF-8 encoder for byte operations).
    if (typeof input === 'string' && !input.startsWith('\uFEFF'))
      input = new TextEncoder().encode(input).buffer;
    const size =
      typeof input === 'string' ? new TextEncoder().encode(input).length : input?.byteLength;
    if (!Number.isFinite(size) || size > MAX_BYTES)
      throw new Error('输入最多 32 MB，请缩小内容后重试。');
    await this.ready;
    if (this.closed) throw new Error('运算已停止');
    if (this.pending) throw new Error('已有正在执行的处理链');
    this.onStatus('正在执行处理链…');
    return new Promise((resolve, reject) => {
      this.pending = {
        resolve,
        reject,
        structured,
        preserveHtml,
        recipeConfig: structuredClone(recipeConfig),
      };
      this.timer = setTimeout(
        () => this.fail(new Error('运行超过两分钟，已停止。请缩小输入或简化处理链后重试。')),
        120000,
      );
      this.worker.postMessage({
        action: 'bake',
        data: { input, recipeConfig, options: { attemptHighlight }, bakeId: 1, inputNum: 0 },
      });
    });
  }
  fail(error) {
    this.close(error);
  }
  // ChefWorker reports completed operation failures separately from worker/resource
  // failures (11b86fec, src/core/ChefWorker.js:99-134). Reset the dish, retain code.
  // Timeouts, cancellation, malformed messages and resource errors still terminate.
  rejectBake(error) {
    clearTimeout(this.timer);
    const pending = this.pending;
    pending?.plist?.abort();
    this.pending = null;
    this.response = null;
    this.worker.postMessage({ action: 'clearSession' });
    pending?.reject(error);
  }
  async highlight(recipeConfig, direction, pos) {
    await this.ready;
    if (this.closed) throw Error('运算已停止');
    if (this.pending || this.highlightPending) throw Error('请等待当前运算结束');
    if (!['forward', 'reverse'].includes(direction) || !Array.isArray(pos))
      throw Error('无效高亮请求');
    return new Promise((resolve, reject) => {
      this.highlightPending = { resolve, reject };
      this.worker.postMessage({ action: 'highlight', data: { recipeConfig, direction, pos } });
    });
  }
  close(error = new Error('运算已停止')) {
    clearTimeout(this.timer);
    this.closed = true;
    this.worker.terminate();
    this.rejectReady(error);
    this.pending?.plist?.abort();
    this.pending?.reject(error);
    this.pending = null;
    this.response = null;
    this.highlightPending?.reject(error);
    this.highlightPending = null;
  }
}
