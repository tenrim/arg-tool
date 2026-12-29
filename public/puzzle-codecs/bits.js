// Fixed width digits (most significant bit first unless explicitly reversed).
// A partial digit never owns an extra byte. Do not coerce a malformed tail to zero.
export function requireCodec(condition, message) {
  if (!condition) throw Object.assign(new Error(message), { code: 'INPUT_INVALID' });
}
export function groups(bytes, width, little = false) {
  const words = new Uint16Array(Math.ceil((bytes.length * 8) / width)),
    mask = (1 << width) - 1;
  let available = 0,
    rest = 0,
    index = 0;
  for (const byte of bytes) {
    rest = little ? rest | (byte << available) : (rest << 8) | byte;
    available += 8;
    while (available >= width) {
      available -= width;
      words[index++] = little ? rest & mask : (rest >>> available) & mask;
      if (little) rest >>>= width;
    }
  }
  if (available) words[index] = little ? rest & mask : (rest << (width - available)) & mask;
  return words;
}
export function unpack(
  words,
  width,
  { little = false, size = Math.floor((words.length * width) / 8), allowTail = false } = {},
) {
  requireCodec(
    size >= 0 && Math.ceil((size * 8) / width) === words.length,
    '编码长度不符合分组规则，请检查是否漏掉或多抄了符号。',
  );
  const bytes = new Uint8Array(size);
  let rest = 0,
    available = 0,
    idx = 0;
  for (const word of words) {
    requireCodec(Number.isInteger(word) && word >= 0 && word < 2 ** width, '编码值超出当前字表。');
    rest = little ? rest | (word << available) : (rest << width) | word;
    available += width;
    while (available >= 8 && idx < size) {
      available -= 8;
      bytes[idx++] = little ? rest & 255 : (rest >>> available) & 255;
      if (little) rest >>>= 8;
    }
  }
  requireCodec(
    allowTail || (rest & ((1 << available) - 1)) === 0,
    '编码尾部含非零补位，请核对字表或使用填充位检查。',
  );
  return bytes;
}
export function positions(tokens, alphabet) {
  const map = new Map(alphabet.map((c, i) => [c, i]));
  return Uint16Array.from(tokens, (c) => {
    const n = map.get(c);
    requireCodec(n !== undefined, '当前字表没有符号「' + String(c).slice(0, 32) + '」。');
    return n;
  });
}
export function symbols(digits, alphabet, sep = '') {
  let text = '';
  for (const n of digits) {
    const symbol = alphabet[n];
    requireCodec(symbol !== undefined, '数值超出了当前字表。');
    text += (text ? sep : '') + symbol;
    requireCodec(text.length <= 8 * 1024 * 1024, '编码文本超过 8 Mi 个字符，请缩短材料。');
  }
  return text;
}
export function block(width) {
  let n = 1;
  while ((width * n) % 8) n++;
  return n;
}
export function stripPad(value, pad, mode = 'auto') {
  if (!pad) return { body: value, count: 0 };
  let end = value.length;
  while (end >= pad.length && value.endsWith(pad, end)) end -= pad.length;
  const count = (value.length - end) / pad.length;
  requireCodec(mode !== 'none' || count === 0, '此格式不应带有填充符。');
  return { body: value.slice(0, end), count };
}
export function checkPad(length, width, count, mode) {
  const unit = block(width);
  if (mode === 'required' || count)
    requireCodec(count === (unit - (length % unit)) % unit, '填充符数量与编码长度不匹配。');
}
export function readFixed(text, alphabet, width, mode = 'auto', pad = '=') {
  const { body, count } = stripPad(text, pad, mode);
  const digits = positions([...body], [...alphabet]);
  checkPad(digits.length, width, count, mode);
  return unpack(digits, width);
}
export function writeFixed(bytes, alphabet, width, pad = '') {
  const digits = groups(bytes, width),
    unit = block(width);
  return symbols(digits, [...alphabet]) + pad.repeat((unit - (digits.length % unit)) % unit);
}
export const utf8 = (text) => new TextEncoder().encode(text);
export function strictText(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    requireCodec(false, '需要有效 UTF-8 文本。请检查文件或字符集。');
  }
}
export function printable(bytes) {
  try {
    const s = strictText(bytes);
    return /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u.test(s) ? null : s;
  } catch {
    return null;
  }
}
export function hexOf(bytes, limit = bytes.length) {
  let s = '';
  for (const v of bytes.subarray(0, limit))
    s += (s ? ' ' : '') + v.toString(16).padStart(2, '0').toUpperCase();
  return s;
}
export function parseHex(text) {
  const out = new Uint8Array(Math.floor(text.length / 2));
  let count = 0;
  for (const [field] of text.matchAll(/\S+/gu)) {
    const digits = field.replace(/^0x/i, '');
    requireCodec(
      digits.length % 2 === 0 && /^[0-9a-f]+$/i.test(digits),
      '十六进制每字节需要两位数字。每个字段都须包含完整字节。',
    );
    for (let i = 0; i < digits.length; i += 2)
      out[count++] = Number.parseInt(digits.slice(i, i + 2), 16);
  }
  return count === out.length ? out : out.slice(0, count);
}
