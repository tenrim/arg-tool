import { takeWorker } from './prepared-worker.js';
import { element as uiElement } from './ui/index.js';
import { pngImageBytes, rgbaPreview } from './image-png.js';
import { rasterFormat } from './forensics/image-format.js';
import { storedTiffInput, tiffToPng } from './image-tiff.js';
import { webpPixels } from './image-bitmap.js';

// Keep the input owner, comparison input and exports independent. A cancelled
// job only terminates its own worker, including a pending dynamic import.
export function imageTask(payload, signal) {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const worker = takeWorker(new URL('./image-worker.js', import.meta.url), { type: 'module' });
    const abort = () => finish(Error('任务已取消'));
    const timer = setTimeout(() => finish(Error('图片处理超时，请使用较小图片')), 45000);
    function finish(error, value) {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      worker.terminate();
      if (error) reject(error);
      else resolve(value);
    }
    signal?.addEventListener('abort', abort, { once: true });
    worker.onmessage = ({ data }) => finish(data.error ? Error(data.error) : null, data.result);
    worker.onerror = (event) => {
      event.preventDefault();
      finish(Error('图片分析线程出错，请重试'));
    };
    try {
      worker.postMessage(payload);
    } catch (error) {
      finish(error);
    }
  });
}
export async function decodeImage(file, signal) {
  if (file.size > 32 * 1024 * 1024) throw Error('图片文件超过 32 MB');
  const buffer = await file.arrayBuffer();
  signal?.throwIfAborted();
  const raw = new Uint8Array(buffer);
  let pixels, samples, storedPixels, width, height, method;
  const format = rasterFormat(raw);
  const tiff = format === 'tiff';
  if (tiff || (raw[0] === 137 && raw[1] === 80 && raw[2] === 78 && raw[3] === 71)) {
    const input = tiff ? storedTiffInput(buffer) : buffer;
    const pngBytes = pngImageBytes(tiff ? await tiffToPng(input, 8_000_000, signal) : raw);

    // Keep the default IDAT image separate from any APNG frames. All color
    // types use the same checked, non-premultiplied sample decoder.
    const header = new DataView(pngBytes.buffer, pngBytes.byteOffset, pngBytes.byteLength);
    const associated = input !== buffer;
    const decoded = await imageTask({ action: 'png-read', bytes: pngBytes, associated }, signal);
    if (associated) ({ pixels, storedPixels } = decoded);
    else {
      if (decoded instanceof Uint16Array) samples = decoded;
      pixels = rgbaPreview(decoded);
    }
    width = header.getUint32(16);
    height = header.getUint32(20);
    method = tiff
      ? associated
        ? '经典 TIFF 首图（预乘透明度已还原，原始取样保留存储值）'
        : '经典 TIFF 首图（本地解码像素）'
      : samples
        ? 'PNG 原始像素（每通道 16 位，预览取高 8 位）'
        : 'PNG 原始像素（按行展开）';
  } else if (format === 'webp') {
    ({ pixels, width, height } = await webpPixels(file, { signal }));
    method = 'WebP 首帧（浏览器解码像素）';
  } else {
    let bitmap;
    try {
      bitmap = await createImageBitmap(file, {
        imageOrientation: 'none',
        premultiplyAlpha: 'none',
        colorSpaceConversion: 'none',
      });
    } catch {
      throw Error('无法读取图片，请选择有效的 PNG、JPEG、GIF、WebP 或经典 TIFF');
    }
    try {
      width = bitmap.width;
      height = bitmap.height;
      if (width * height > 8_000_000) throw Error('图片超过 8 百万像素');
      const source = uiElement('canvas');
      source.width = width;
      source.height = height;
      source.getContext('2d').drawImage(bitmap, 0, 0);
      pixels = source.getContext('2d').getImageData(0, 0, width, height).data;
      method = '浏览器解码像素';
    } finally {
      bitmap.close();
    }
  }
  signal?.throwIfAborted();

  return { pixels, samples, storedPixels, width, height, method };
}
