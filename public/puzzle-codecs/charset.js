import { requireCodec, utf8, strictText } from './bits.js';
let gbTable;
// Use the browser's WHATWG GBK decoder in both directions; exclude replacements
// and incomplete pairs. A missing mapping is an error, never "?".
function legacyTable() {
  if (gbTable) return gbTable;
  const map = new Map([['€', 128]]);
  const reader = new TextDecoder('gbk');
  const pair = new Uint8Array(2);
  for (let i = 0x81; i <= 0xfe; i++) {
    pair[0] = i;
    for (let j = 0x40; j < 0xff; j++) {
      if (j === 0x7f) continue;
      pair[1] = j;
      const c = reader.decode(pair);
      if (c.length === 1 && c !== '�' && !map.has(c)) map.set(c, i * 256 + j);
    }
  }
  return (gbTable = map);
}
export function encodeText(text, charset = 'utf-8') {
  if (charset === 'utf-8') return utf8(text);
  if (charset === 'gbk' || charset === 'latin1') {
    const a = [];
    for (const c of text) {
      let n = c.codePointAt(0);
      if (charset === 'gbk' && n > 127) n = legacyTable().get(c);
      requireCodec(
        n !== undefined && (charset === 'gbk' || n < 256),
        '字符「' + c + '」不能用当前字符集表示。',
      );
      if (n >= 256) a.push(n >>> 8);
      a.push(n & 255);
    }
    return Uint8Array.from(a);
  }
  requireCodec(charset === 'utf-16le' || charset === 'utf-16be', '不支持的字符集。');
  const view = new DataView(new ArrayBuffer(text.length * 2));
  for (let i = 0; i < text.length; i++)
    view.setUint16(i * 2, text.charCodeAt(i), charset === 'utf-16le');
  return new Uint8Array(view.buffer);
}
export function decodeText(bytes, charset = 'utf-8') {
  if (charset === 'utf-8') return strictText(bytes);
  if (charset === 'latin1') {
    let result = '';
    for (const b of bytes) result += String.fromCharCode(b);
    return result;
  }
  try {
    return new TextDecoder(charset, { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    requireCodec(false, '此结果不是有效的 ' + charset + ' 文本。');
  }
}
