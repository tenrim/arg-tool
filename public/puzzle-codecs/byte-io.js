// Strict editor conversions and views only. Do not import a codec table here:
// both the main thread and the conversion worker use this module.
import { hexOf, parseHex, readFixed, requireCodec, writeFixed } from './bits.js';

export const b64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function bitString(bytes, limit = bytes.length) {
  let result = '';
  for (const b of bytes.subarray(0, limit)) result += b.toString(2).padStart(8, '0');
  return result;
}
export function bytesView(bytes, format) {
  if (format === 'hex') return hexOf(bytes);
  if (format === 'bits') return bitString(bytes);
  return writeFixed(bytes, b64, 6, '=');
}
export function sourceBytes(text, format) {
  if (format === 'hex') return parseHex(text);
  if (format === 'base64') return readFixed(text.replace(/\s/g, ''), b64, 6);
  if (format === 'bits') {
    const bits = text.replace(/\s/g, '');
    requireCodec(bits.length % 8 === 0 && /^[01]+$/.test(bits), '二进制输入需每 8 位一组。');
    return Uint8Array.from(bits.match(/.{8}/g), (s) => Number.parseInt(s, 2));
  }
  requireCodec(format === 'text', '未知的输入形式。');
  return text;
}
