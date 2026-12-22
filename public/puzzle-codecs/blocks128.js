// rpuntaie's command-line file consists of a charset header, blank line,
// and wrapped single-byte blocks. Its CLI always writes defaultchars (Latin-1)
// regardless of the declared display encoding. Do not derive file bytes by
// encoding the documented Cyrillic/Greek display alphabets in ISO-8859-5/7.
import { alpha128 } from '../vendor/puzzle-codecs/tables/r128.js';
import { requireCodec, utf8, strictText } from './bits.js';

const languages = ['latin', 'cyrillic', 'greek'];
const iso = [1, 5, 7];
const header = '# vim: fileencoding=iso-8859-';
const latin = alpha128[0];
const strides = Array.from({ length: 18 }, (_, i) => (i + 1) * 7);
function singleByte(data) {
  let result = '';
  for (let i = 0; i < data.length; i += 16384)
    result += String.fromCharCode(...data.subarray(i, i + 16384));
  return result;
}
export function inferredStride(text, variant, requested = 7) {
  // Raw blocks may contain CR and LF as digits. They have no line wrapping.
  if (variant === 'raw') {
    const size = Math.floor(((text.length - 1) * 7) / 8);
    const tail = text.charCodeAt(text.length - 1);
    return [Number(requested), 70, ...strides].find(
      (n) => strides.includes(n) && size % n === tail,
    );
  }
  const alphabet = alpha128[languages.indexOf(variant)];
  if (!alphabet) return Number(requested);
  const compact = text.replace(/[\r\n]/g, '');
  const size = Math.floor(((compact.length - 1) * 7) / 8),
    tail = alphabet.indexOf(compact.at(-1));
  const firstLine = text.search(/[\r\n]/),
    width = firstLine > 0 ? (firstLine * 7) / 8 : 0;
  return [width, Number(requested), 70, ...strides].find(
    (n) => strides.includes(n) && size % n === tail,
  );
}
export function rpuntaieFile(text, variant, chunk = 7) {
  const which = languages.indexOf(variant);
  if (which < 0) return null;
  const block = (Number(chunk) * 8) / 7;
  requireCodec(strides.includes(Number(chunk)), '分块长度应取 7～126 的七倍数。');
  const prefix = utf8(header + iso[which] + '\n\n');
  const breaks = Math.max(0, Math.ceil((text.length - 1) / block) - 1);
  const bytes = new Uint8Array(prefix.length + text.length + breaks);
  bytes.set(prefix);
  let offset = prefix.length;
  const table = new Map(Array.from(alpha128[which], (ch, n) => [ch, latin.charCodeAt(n)]));
  for (let i = 0; i < text.length; i++) {
    if (i && i % block === 0 && i < text.length - 1) bytes[offset++] = 10;
    const b = table.get(text[i]);
    requireCodec(b !== undefined, '无法将字表字符写入单字节文件。');
    bytes[offset++] = b;
  }
  return bytes;
}

export function read128Input(data, options) {
  const source = typeof data === 'string' ? data : singleByte(data.subarray(0, 48));
  if (!source.startsWith(header))
    return { text: typeof data === 'string' ? data : strictText(data) };
  const prefix = /^# vim: fileencoding=iso-8859-([157])\r?\n(?:\r?\n)*/.exec(source);
  requireCodec(prefix, 'Base128 文件头不正确，需要 ISO-8859-1、5 或 7。');
  const index = iso.indexOf(Number(prefix[1]));
  const variant = languages[index];
  const body =
    typeof data === 'string'
      ? data.slice(prefix[0].length)
      : singleByte(data.subarray(prefix[0].length));
  const table = new Map(Array.from(latin, (c, i) => [c, alpha128[index][i]]));
  let text = '';
  if (typeof data === 'string' && index > 0 && /[\u0370-\u04ff]/.test(body)) {
    const reader = new TextDecoder('iso-8859-' + iso[index], { fatal: true });
    const positions = new Map();
    for (const c of latin) {
      try {
        positions.set(reader.decode(Uint8Array.of(c.charCodeAt(0))), table.get(c));
      } catch {
        /* ISO-8859-7 has undefined positions. Only the original byte file is lossless. */
      }
    }
    table.clear();
    for (const [k, v] of positions) table.set(k, v);
  }
  for (const ch of body) {
    const digit = ch === '\n' || ch === '\r' ? ch : table.get(ch);
    requireCodec(
      digit !== undefined,
      '文件中出现不属于声明字表的字符。请直接选择原文件，避免编辑器改写字节。',
    );
    text += digit;
  }
  const chunk = inferredStride(text, variant, options.chunk);
  requireCodec(chunk && text.trim().length >= 3, '分块文件缺少数据，或长度标记有误。');
  return { text, variant, chunk, iso: iso[index] };
}
