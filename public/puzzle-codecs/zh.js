import {
  requireCodec,
  utf8,
  strictText,
  positions,
  symbols,
  readFixed,
  writeFixed,
} from './bits.js';
import { b32 } from './multibase.js';
import { surnames, valueWords } from './symbol-sets.js';
export { surnames, valueWords };
export const asciiNames =
  '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ.-_+=/?#%&*';
export function familyNames(input, decode, { surnameMode = 'direct' } = {}) {
  const escape = surnameMode === 'url';
  if (decode) {
    const nameText = input.replace(/[\s]/gu, '').replaceAll('褔', '福');
    const text = symbols(positions([...nameText], [...surnames]), asciiNames);
    if (!escape) return utf8(text);
    try {
      return utf8(decodeURIComponent(text));
    } catch {
      requireCodec(false, '还原出的内容不是有效的百分号编码。请改用直接映射。');
    }
  }
  const text = strictText(input);
  const encoded = escape
    ? encodeURIComponent(text).replace(
        /[!'()~]/g,
        (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase(),
      )
    : text;
  requireCodec(
    [...encoded].every((c) => asciiNames.includes(c)),
    '百家姓字表只包含英文字母、数字和 .-_+=/?#%&* 。其他文字请选择百分号转义。',
  );
  return symbols(positions([...encoded], [...asciiNames]), surnames);
}
export function coreValues(input, decode, { policy = 'random' } = {}) {
  if (!decode) {
    let text = '';
    for (const b of input) {
      for (const x of [b >> 4, b & 15]) {
        if (x < 10) text += valueWords[x];
        else
          text +=
            policy === 'ten' || (policy === 'random' && Math.random() < 0.5)
              ? valueWords[10] + valueWords[x - 10]
              : valueWords[11] + valueWords[x - 6];
      }
    }
    return text;
  }
  const words = input.replace(/\s/gu, '');
  requireCodec(words.length % 2 === 0, '价值观词组不完整。');
  const digits = [];
  for (let i = 0; i < words.length; i += 2) {
    const n = valueWords.indexOf(words.slice(i, i + 2));
    requireCodec(n >= 0, '第 ' + (i / 2 + 1) + ' 个词组不在十二词表中。');
    if (n < 10) digits.push(n);
    else {
      const k = valueWords.indexOf(words.slice(i + 2, i + 4));
      const num = k + (n === 10 ? 10 : 6);
      requireCodec(num >= 10 && num <= 15, '“诚信”或“友善”后缺少合法的余数词。');
      digits.push(num);
      i += 2;
    }
  }
  requireCodec(digits.length % 2 === 0, '转换后的十六进制位不成对。');
  return Uint8Array.from(
    { length: digits.length / 2 },
    (_, i) => digits[i * 2] * 16 + digits[i * 2 + 1],
  );
}

let tables;
async function codeTables() {
  if (tables) return tables;
  const { ccc } = await import('../vendor/puzzle-codecs/tables/ccc.js');
  const forward = [],
    back = new Map();
  ccc.split(' ').forEach((s, i) => {
    if (!s) return;
    const n = i % 1056;
    forward[n] ??= [...s];
    for (const c of s) back.set(c, n);
  });
  return (tables = { forward, back });
}
export async function telegraph(
  input,
  decode,
  { cccMode = 'bytes', variantGlyph = 'first', wrap = false } = {},
) {
  const { forward, back } = await codeTables();
  if (!decode) {
    let src =
      cccMode === 'digits' ? strictText(input).replace(/\s/gu, '') : writeFixed(input, b32, 5);
    // Unicode case folding can expand one invalid input character into several valid digits.
    const invalid = src.match(/[^A-Za-z2-7=]/u);
    if (invalid)
      requireCodec(false, '「' + invalid[0] + '」不在 Base32 字表中，请使用 A～Z、a～z、2～7。');
    src = src.toUpperCase();
    requireCodec(/^[A-Z2-7]*={0,6}$/.test(src), '需要 Base32 字符 A～Z、2～7，可带末尾填充。');
    if (src.includes('=')) readFixed(src, b32, 5, 'required');
    const chars = src.replace(/=+$/, '');
    let text = '';
    for (let i = 0; i < chars.length; i += 2) {
      const digit = b32.indexOf(chars[i]);
      const n = i + 1 === chars.length ? 1024 + digit : 32 * digit + b32.indexOf(chars[i + 1]);
      const candidates = forward[n];
      if (wrap && i && i % 32 === 0) text += '\n';
      text +=
        candidates[variantGlyph === 'random' ? Math.floor(Math.random() * candidates.length) : 0];
    }
    return text;
  }
  let output = '';
  const glyphs = Array.from(input.replace(/\s/gu, ''));
  for (const [i, ch] of glyphs.entries()) {
    const n = back.get(ch);
    requireCodec(n !== undefined, '电码表中没有「' + ch + '」。');
    if (n >= 1024) requireCodec(i === glyphs.length - 1, '单字符尾码只能出现在密文末尾。');
    output += n >= 1024 ? b32[n - 1024] : b32[n >>> 5] + b32[n % 32];
  }
  return cccMode === 'digits' ? utf8(output) : readFixed(output, b32, 5, 'none');
}
