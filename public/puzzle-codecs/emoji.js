import { emojis, ecoji } from '../vendor/puzzle-codecs/tables/emoji.js';
import { groups, unpack, positions, symbols, requireCodec } from './bits.js';
const emoji256 = Array.from(emojis);
export function base256(input, decode) {
  return decode
    ? Uint8Array.from(positions([...input.replace(/[\r\n]/g, '')], emoji256))
    : symbols(input, emoji256);
}
const pad = '☕';
const tails = [Array.from('⚜🏍📑🙋'), Array.from('🥷🛼📑🙋')];
const alphabets = ecoji.map((text) => Array.from(text));
const lookup = alphabets.map((list, i) => new Map([...list, ...tails[i]].map((c, n) => [c, n])));

export function encodeEcoji(bytes, version = 2) {
  const which = Number(version) === 1 ? 0 : 1;
  const digits = groups(bytes, 10);
  let count = digits.length;
  const rem = bytes.length % 5;
  if (rem === 4) count--;
  const letters = symbols(digits.subarray(0, count), alphabets[which]);
  if (rem === 4) return letters + tails[which][bytes.at(-1) & 3];
  return letters + (rem === 0 ? '' : pad.repeat(which ? 1 : 4 - rem));
}
function ecoGroup(chars, version) {
  const nums = [];
  let last = false;
  for (const c of chars) {
    const n = lookup[version].get(c);
    if (n === undefined || last) return null;
    if (n >= 1024) {
      if (nums.length !== 3) return null;
      last = true;
      nums.push((n - 1024) << 8);
    } else nums.push(n);
  }
  if (last) return unpack(nums, 10, { size: 4 });
  const size = chars.length === 4 ? 5 : chars.length;
  return unpack(nums, 10, { size });
}
// Validate each 4-rune group independently. The reference decoder accepts
// concatenated V1 and V2 records, including short V2 padding at boundaries.
export function decodeEcoji(text, version = 'auto') {
  const input = Array.from(text.replace(/[\r\n]/g, ''));
  const result = new Uint8Array(input.length * 2);
  let size = 0;
  for (let i = 0; i < input.length;) {
    const pos = i;
    while (i < input.length && i - pos < 4 && input[i] !== pad) i++;
    const tokens = input.slice(pos, i);
    requireCodec(tokens.length > 0, 'Ecoji 组首不能是填充符。');
    while (i < input.length && i - pos < 4 && input[i] === pad) i++;
    const count = i - pos - tokens.length;
    let bytes;
    if (version !== '1' && version !== 1 && ((tokens.length === 4 && !count) || count === 1))
      bytes = ecoGroup(tokens, 1);
    if (!bytes && version !== '2' && version !== 2 && i - pos === 4) bytes = ecoGroup(tokens, 0);
    requireCodec(bytes, '第 ' + (pos + 1) + ' 个符号起的 Ecoji 组不完整、版本混用或填充错误。');
    result.set(bytes, size);
    size += bytes.length;
  }
  return result.slice(0, size);
}
export function variationByte(c) {
  const v = c.codePointAt(0);
  if (v >= 0xfe00 && v <= 0xfe0f) return v - 0xfe00;
  if (v >= 0xe0100 && v <= 0xe01ef) return v - 0xe0100 + 16;
  return -1;
}
export function variationRuns(text) {
  const spans = [];
  let bytes = [],
    offset = 0;
  for (const ch of text) {
    const b = variationByte(ch);
    if (b < 0) {
      if (bytes.length)
        spans.push({ offset: offset - bytes.length, bytes: Uint8Array.from(bytes) });
      bytes = [];
    } else bytes.push(b);
    offset++;
  }
  if (bytes.length) spans.push({ offset: offset - bytes.length, bytes: Uint8Array.from(bytes) });
  return spans;
}
export function variation(input, decode, { carrier = '🌫', run = 1, skip = 0 } = {}) {
  if (!decode) {
    requireCodec(input.length, '请提供要写入的内容。');
    requireCodec(
      carrier && variationRuns(carrier).length === 0,
      '载体自带变体选择符，请去掉 VS16 等选择符或更换符号，以免与数据混在一起。',
    );
    let text = carrier;
    for (const b of input) text += String.fromCodePoint(b < 16 ? 0xfe00 + b : 0xe0100 + b - 16);
    return text;
  }
  const spans = variationRuns(input);
  requireCodec(spans.length > 0, '未找到变体选择符。');
  const index = Number(run) - 1;
  requireCodec(
    Number.isInteger(index) && index >= -1 && index < spans.length,
    '指定的变体选择符段不存在。',
  );
  const bytes =
    index === -1 ? Uint8Array.from(spans.flatMap((s) => Array.from(s.bytes))) : spans[index].bytes;
  requireCodec(
    Number.isInteger(+skip) && +skip >= 0 && +skip < bytes.length,
    '跳过的选择符数量超出当前段。',
  );
  return bytes.slice(+skip);
}
