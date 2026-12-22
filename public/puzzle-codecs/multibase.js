import { readFixed, writeFixed, requireCodec, positions, symbols } from './bits.js';
import { radixDigits, radixBytes } from './radix.js';
import { base256 } from './emoji.js';
import { b64 } from './byte-io.js';
export const b32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567',
  b32hex = '0123456789ABCDEFGHIJKLMNOPQRSTUV';
export { b64 };
export const b64url = b64.slice(0, 62) + '-_';
const hex = '0123456789abcdef',
  numbers = '0123456789',
  letters = 'abcdefghijklmnopqrstuvwxyz';
const a36 = numbers + letters;
const btc = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz',
  flickr = '123456789abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ';
const chars45 = numbers + letters.toUpperCase() + ' $%*+-./:';
const consonants = 'bdfghjklmnprstvz',
  vowels = 'aiou';
export function proquint(data, decode) {
  if (!decode) {
    requireCodec(
      data.length % 2 === 0,
      'Proquint 每两个字节对应一个词，需要偶数字节。可切到十六进制检查原文长度。',
    );
    let text = '';
    for (let i = 0; i < data.length; i += 2) {
      const n = (data[i] << 8) | data[i + 1];
      text +=
        (i ? '-' : '') +
        consonants[n >>> 12] +
        vowels[(n >>> 10) & 3] +
        consonants[(n >>> 6) & 15] +
        vowels[(n >>> 4) & 3] +
        consonants[n & 15];
    }
    return text;
  }
  const words = data ? data.toLowerCase().split('-') : [];
  const out = new Uint8Array(words.length * 2);
  words.forEach((word, i) => {
    requireCodec(word.length === 5, '第 ' + (i + 1) + ' 组需要五个字母，词组之间使用连字符。');
    let n = 0;
    for (let j = 0; j < 5; j++) {
      const chars = j % 2 ? vowels : consonants;
      const digit = chars.indexOf(word[j]);
      requireCodec(digit >= 0, '第 ' + (i + 1) + ' 组不符合辅音和元音交替规则。');
      n = n * chars.length + digit;
    }
    out[i * 2] = n >>> 8;
    out[i * 2 + 1] = n & 255;
  });
  return out;
}
export function integerCodec(input, decode, table) {
  const alphabet = Array.from(table);
  return decode
    ? radixBytes(positions([...input], alphabet), alphabet.length)
    : symbols(radixDigits(input, alphabet.length), alphabet);
}
export function base36(input, decode, upper = false) {
  requireCodec(!decode || /^[a-z0-9]*$/i.test(input), 'Base36 只接受数字和英文字母。');
  if (decode) return integerCodec(input.toLowerCase(), true, a36);
  return integerCodec(input, false, upper ? a36.toUpperCase() : a36);
}
function base45(data, decode) {
  if (!decode) {
    let text = '';
    for (let i = 0; i < data.length; i += 2) {
      const pair = i + 1 < data.length;
      const n = pair ? data[i] * 256 + data[i + 1] : data[i];
      text +=
        chars45[n % 45] +
        chars45[Math.floor(n / 45) % 45] +
        (pair ? chars45[Math.floor(n / 2025)] : '');
    }
    return text;
  }
  const words = positions([...data], [...chars45]);
  requireCodec(words.length % 3 !== 1, 'Base45 末组长度不对。');
  const result = [];
  for (let i = 0; i < words.length; i += 3) {
    const pair = i + 2 < words.length;
    const n = words[i] + 45 * words[i + 1] + 2025 * (words[i + 2] || 0);
    requireCodec(n < (pair ? 65536 : 256), 'Base45 数值溢出。');
    if (pair) result.push(n >>> 8);
    result.push(n & 255);
  }
  return Uint8Array.from(result);
}
export const multiFormats = [
  ['0', 'base2', '01', 1],
  ['7', 'base8', '01234567', 3],
  ['9', 'base10', numbers],
  ['f', 'base16', hex, 4],
  ['F', 'base16upper', hex.toUpperCase(), 4],
  ...[
    ['v', 'base32hex', b32hex],
    ['t', 'base32hexpad', b32hex],
    ['b', 'base32', b32],
    ['c', 'base32pad', b32],
  ].flatMap(([prefix, id, a]) => [
    [prefix, id, a.toLowerCase(), 5],
    [prefix.toUpperCase(), id + 'upper', a, 5],
  ]),
  ['h', 'base32z', 'ybndrfg8ejkmcpqxot1uwisza345h769', 5],
  ['k', 'base36', a36],
  ['K', 'base36upper', a36.toUpperCase()],
  ['R', 'base45'],
  ['z', 'base58btc', btc],
  ['Z', 'base58flickr', flickr],
  ['m', 'base64', b64, 6],
  ['M', 'base64pad', b64, 6],
  ['u', 'base64url', b64url, 6],
  ['U', 'base64urlpad', b64url, 6],
  ['p', 'proquint'],
  ['🚀', 'base256emoji'],
];
export function multi(input, decode, choice = 'b') {
  const prefix = decode ? (input.startsWith('🚀') ? '🚀' : input[0]) : choice;
  const spec = multiFormats.find((x) => x[0] === prefix);
  requireCodec(spec, '未知或保留的 Multibase 前缀。');
  const [, id, alphabet, width] = spec,
    padded = id.includes('pad');
  const data = decode ? input.slice(prefix.length) : input;
  if (decode && 'fFvVtTbBcCkK'.includes(prefix)) {
    requireCodec(
      prefix === prefix.toUpperCase() ? !/[a-z]/.test(data) : !/[A-Z]/.test(data),
      'Multibase 正文的字母大小写与前缀不符。',
    );
  }
  if (prefix === 'p') {
    requireCodec(!decode || data.startsWith('ro-'), 'Multibase 的 Proquint 前缀必须为 pro-。');
    return decode ? proquint(data.slice(3), true) : 'pro-' + proquint(data, false);
  }
  if (prefix === '🚀') return decode ? base256(data, true) : prefix + base256(data, false);
  if (prefix === 'R') return decode ? base45(data, true) : prefix + base45(data, false);
  if (!width)
    return decode
      ? integerCodec(data, true, alphabet)
      : prefix + integerCodec(data, false, alphabet);
  return decode
    ? readFixed(data, alphabet, width, padded ? 'required' : 'none')
    : prefix + writeFixed(data, alphabet, width, padded ? '=' : '');
}
