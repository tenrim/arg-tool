import { groups, unpack, requireCodec, positions, symbols, readFixed, writeFixed } from './bits.js';
import { base2048, base32768, hexagrams } from '../vendor/puzzle-codecs/tables/qntm.js';
import { alpha128 } from '../vendor/puzzle-codecs/tables/r128.js';
import { packLiteral, unpackLiteral } from './template.js';

const cache = new Map();
function repertoire(width) {
  if (cache.has(width)) return cache.get(width);
  const chars = [],
    lookup = new Map();
  for (const pair of width === 11 ? base2048 : base32768) {
    for (let j = 0; j < pair.length; j += 2) {
      for (let i = pair.charCodeAt(j); i <= pair.charCodeAt(j + 1); i++) {
        const c = String.fromCharCode(i);
        lookup.set(c, chars.length);
        chars.push(c);
      }
    }
  }
  cache.set(width, { chars, lookup });
  return { chars, lookup };
}
export function wideBase(input, decode, width) {
  const { chars, lookup } = repertoire(width),
    main = 1 << width,
    short = width - 8;
  if (!decode) {
    const digits = groups(input, width),
      last = digits.length - 1;
    const bits = (input.length * 8) % width;
    if (bits > 0 && bits <= short)
      digits[last] = main + (digits[last] >>> 8) + (1 << (short - bits)) - 1;
    else if (bits) digits[last] |= (1 << (width - bits)) - 1;
    return symbols(digits, chars);
  }
  const text = input.replace(/[\r\n]/g, '');
  const digits = new Uint16Array(text.length);
  let tail = false;
  for (let i = 0; i < text.length; i++) {
    const n = lookup.get(text[i]);
    requireCodec(n !== undefined, '第 ' + (i + 1) + ' 个符号不在 Base' + main + ' 字表中。');
    if (n >= main) {
      requireCodec(i === text.length - 1, '只有末位能使用短字表。');
      tail = true;
      digits[i] = (n - main) << 8;
    } else digits[i] = n;
  }
  const total = digits.length * width - (tail ? 8 : 0),
    pad = total % 8;
  requireCodec(total >= 0 && (!tail || pad < short), '短字表与有效位数不匹配。');
  const mask = (1 << pad) - 1;
  const n = digits.length - 1;
  requireCodec(((digits[n] >>> (tail ? 8 : 0)) & mask) === mask, '尾部补位应当全部为 1。');
  if (n >= 0) digits[n] &= ~(mask << (tail ? 8 : 0));
  return unpack(digits, width, { size: Math.floor(total / 8) });
}

export function base16384(input, decode, options = {}) {
  if (!decode) {
    let s = '';
    for (const n of groups(input, 14)) s += String.fromCharCode(0x4e00 + n);
    const left = input.length % 7;
    return s + (left || options.marker === 'always' ? String.fromCharCode(0x3d00 + left) : '');
  }
  let text = input.replace(/[\r\n]/g, '').replace(/^\uFEFF/u, '');
  let tail = text.charCodeAt(text.length - 1) - 0x3d00;
  if (tail >= 0 && tail <= 6) text = text.slice(0, -1);
  else tail = 0;
  requireCodec(
    /^[\u4e00-\u8dff]*$/u.test(text),
    'Base16384 只使用 U+4E00～U+8DFF 和末尾的长度标记。',
  );
  const digits = Uint16Array.from(text, (c) => c.charCodeAt(0) - 0x4e00);
  const size = tail ? Math.floor((text.length - 1) / 4) * 7 + tail : (text.length / 4) * 7;
  requireCodec(
    Number.isInteger(size) && (text.length > 0 || !input),
    'Base16384 长度标记缺失或损坏。',
  );
  return unpack(digits, 14, { size });
}
const latin128 = Array.from({ length: 128 }, (_, i) => String.fromCharCode(i));
const illegal122 = [0, 10, 13, 34, 38, 92];
const illegalFukui = [0, 9, 10, 13, 34, -1, 38, 92];
function escaped7(input, decode, is122) {
  const escapes = is122 ? illegal122 : illegalFukui;
  const marker = is122 ? 15 : 10;
  if (!decode) {
    const digits = groups(input, 7);
    let s = '';
    for (let i = 0; i < digits.length; i++) {
      const word = digits[i],
        index = escapes.indexOf(word);
      if (index === -1) s += String.fromCharCode(word);
      else if (i === digits.length - 1 && (is122 || input.length % 7))
        s += String.fromCharCode(marker * 128 + word);
      else s += String.fromCharCode((is122 ? 2 * index + 1 : index + 1) * 128 + (digits[++i] ?? 0));
    }
    return s;
  }
  const words = [];
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i),
      prefix = code >>> 7,
      low = code & 127;
    if (prefix === marker) {
      requireCodec(
        i === input.length - 1 && escapes.includes(low),
        '缩短标记应位于末尾并携带特殊值。',
      );
    } else if (prefix) {
      const extra = escapes[is122 ? (prefix - 1) / 2 : prefix - 1];
      requireCodec(extra >= 0, '无法识别第 ' + (i + 1) + ' 个转义符号。');
      words.push(extra);
      if (!is122 && i === input.length - 1 && words.length % 8 === 0 && low === 0) break;
    } else requireCodec(!escapes.includes(low), '输入中有未转义的控制字符。');
    words.push(low);
  }
  const bytes = unpack(words, 7);
  requireCodec(escaped7(bytes, false, is122) === input, '末尾分组不完整或与所选格式不符。');
  return bytes;
}
export function base122(data, decode) {
  return escaped7(data, decode, true);
}
export function base128(data, decode, { variant = 'latin', chunk = 7, alphabet } = {}) {
  if (variant === 'literal')
    return decode
      ? base128(unpackLiteral(data), true, { variant: 'ascii' })
      : packLiteral(base128(data, false, { variant: 'ascii' }));
  if (variant === 'fukui') return escaped7(data, decode, false);
  if (variant === 'ascii')
    return decode ? unpack(positions([...data], latin128), 7) : symbols(groups(data, 7), latin128);
  const stride = Number(chunk);
  requireCodec(
    Number.isInteger(stride) && stride >= 7 && stride <= 126 && stride % 7 === 0,
    '块长应是 7～126 之间 7 的倍数。',
  );
  const index = ['latin', 'cyrillic', 'greek'].indexOf(variant);
  const chars =
    variant === 'custom'
      ? [...(alphabet || '')]
      : variant === 'raw'
        ? latin128
        : [...(alpha128[index] || '')];
  requireCodec(
    chars.length === 128 && new Set(chars).size === 128,
    '字表需要恰好 128 个不同的字符。',
  );
  if (!decode) {
    const digits = groups(data, 7);
    const residue = data.length % 7;
    if (residue) digits[digits.length - 1] >>>= 7 - residue;
    return symbols(digits, chars) + chars[data.length % stride];
  }
  const words = positions(
    Array.from(variant === 'raw' || variant === 'custom' ? data : data.replace(/[\r\n]/g, '')),
    chars,
  );
  const size = Math.floor(((words.length - 1) * 7) / 8),
    tail = size % 7;
  requireCodec(words.length && size % stride === words.at(-1), '块长与最后的长度标记不匹配。');
  if (tail) {
    requireCodec(words.at(-2) < 1 << tail, '尾部的有效位数不符。');
    words[words.length - 2] <<= 7 - tail;
  }
  return unpack(words.subarray(0, -1), 7);
}

// The King Wen ordering uses the Unicode sequence. qntm orders by line bits.
const king = Array.from({ length: 64 }, (_, i) => String.fromCharCode(0x4dc0 + i)).join('');
import { names, simplified, wuyrNames } from './symbol-sets.js';
export { hexagramNames } from './symbol-sets.js';
function parseNames(text) {
  let out = '';
  for (let pos = 0; pos < text.length;) {
    if (king.includes(text[pos]) || '☯='.includes(text[pos])) {
      out += text[pos++];
      continue;
    }
    let match = -1;
    for (const len of [2, 1]) {
      const token = text.slice(pos, pos + len);
      match = names.indexOf(token);
      if (match < 0) match = simplified.indexOf(token);
      if (match < 0) match = wuyrNames.indexOf(token);
      if (match >= 0) break;
    }
    requireCodec(match >= 0, '未识别的卦名，位置 ' + (pos + 1) + '。');
    pos += names[match].length;
    out += king[match];
  }
  return out;
}
export function hexagram(input, decode, { order = 'binary', display = 'symbol' } = {}) {
  const alphabet = order === 'binary' ? hexagrams.slice(0, 64) : king;
  const pad = order === 'binary' ? '☯' : '';
  if (decode)
    return readFixed(parseNames(input.replace(/[\s·、,，]/g, '')), alphabet, 6, 'auto', pad || '=');
  const text = writeFixed(input, alphabet, 6, pad);
  if (display === 'symbol') return text;
  const table = display === 'trad' ? names : display === 'wuyr' ? wuyrNames : simplified;
  return Array.from(text, (c) => (c === '☯' ? c : table[king.indexOf(c)])).join('');
}
