import { element as uiElement } from './ui/index.js';
import { pngChunks } from './media.js';
import { rasterFormat } from './forensics/image-format.js';
const scriptPromises = new Map();
function loadScript(url) {
  if (scriptPromises.has(url)) return scriptPromises.get(url);
  const promise = new Promise((resolve, reject) => {
    const script = uiElement('script');
    script.src = url;
    script.async = true;
    const failed = (message) => {
      clearTimeout(timer);
      script.remove();
      scriptPromises.delete(url);
      reject(new Error(message));
    };
    const timer = setTimeout(() => failed('分析组件下载超时，请检查网络后重试'), 45000);
    script.onload = () => {
      clearTimeout(timer);
      resolve();
    };
    script.onerror = () => failed('分析组件下载失败，请检查网络后重试');
    document.head.append(script);
  });
  scriptPromises.set(url, promise);
  return promise;
}

async function metadataSource(file, check) {
  const header = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  check();
  if (rasterFormat(header) !== 'png') return { source: file };
  const bytes = new Uint8Array(await file.arrayBuffer());
  check();
  // exifr 7.1.3 reads PNG tEXt as UTF-8. Decode both keywords and values
  // through the PNG inspector, leaving every other chunk to exifr.
  const text = new Map(),
    parts = [];
  let start = 0;
  for (const chunk of pngChunks(bytes)) {
    if (chunk.type !== 'tEXt') continue;
    parts.push(file.slice(start, chunk.offset));
    start = chunk.offset + chunk.bytes + 12;
    const separator = chunk.text.indexOf('\0');
    if (separator < 1) continue;
    const key = chunk.text.slice(0, separator);
    if (!text.has(key)) text.set(key, []);
    text.get(key).push(chunk.text.slice(separator + 1));
  }
  if (!parts.length) return { source: file };
  parts.push(file.slice(start));
  return { source: new Blob(parts, { type: 'image/png' }), text };
}

export class ImageInspector {
  constructor() {
    this.sequence = 0;
  }
  cancel() {
    this.sequence++;
  }
  async run(kind, image, { source = 'original', view, progress = () => {} }) {
    this.cancel();
    const sequence = this.sequence;
    const active = () => sequence === this.sequence;
    const check = () => {
      if (!active()) throw new Error('任务已取消');
    };
    if (kind === 'png') {
      const chunks = pngChunks(new Uint8Array(await image.file.arrayBuffer()));
      check();
      return {
        text: chunks.length ? JSON.stringify(chunks, null, 2) : '此文件不是 PNG。',
        label: 'PNG 数据块',
      };
    }
    if (kind === 'qr') {
      progress('正在识别二维码…');
      await loadScript(new URL('./vendor/jsqr.js', import.meta.url).href);
      check();
      const input = source === 'view' ? view : image;
      const result = window.jsQR(input.pixels, input.width, input.height, {
        inversionAttempts: 'attemptBoth',
      });
      check();
      return {
        text: result
          ? result.data
          : '没有检测到可识别的二维码。可尝试调整对比度、反色后选择当前视图重新识别。',
        label: '二维码',
        found: !!result,
      };
    }
    if (kind === 'exif') {
      progress('正在准备元数据组件…');
      await loadScript(new URL('./vendor/exifr.js', import.meta.url).href);
      check();
      const { source, text } = await metadataSource(image.file, check);
      const data = await window.exifr.parse(source, {
        // Keep camera wall-clock strings and their separate OffsetTime tags.
        reviveValues: false,
        tiff: true,
        exif: true,
        gps: true,
        xmp: true,
        iptc: true,
      });
      check();
      const report = text ? Object.assign(Object.create(null), data) : data;
      for (const [key, values] of text || []) {
        if (Object.hasOwn(report, key)) values.unshift(report[key]);
        report[key] = values.length === 1 ? values[0] : values;
      }
      return {
        text: report
          ? JSON.stringify(report, null, 2)
          : '没有读取到支持的 EXIF / XMP / IPTC 元数据。',
        label: 'EXIF / XMP / IPTC 元数据',
      };
    }
    throw new Error('未知图片分析方式');
  }
}
