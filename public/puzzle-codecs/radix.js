import { groups, unpack, requireCodec, positions, symbols, block, checkPad } from './bits.js';
import { alphabetUnits } from './units.js';

// A leading zero digit represents one complete zero byte, just as in
// multibase base36. Batch conversion avoids a BigInt operation per byte.
export function radixDigits(bytes, base) {
  requireCodec(bytes.length <= 65536, '整体进制转换最多 64 KiB，可改用固定位分组处理大材料。');
  let first = 0;
  while (bytes[first] === 0) first++;
  let hex = '';
  for (const b of bytes.subarray(first)) hex += b.toString(16).padStart(2, '0');
  if (!hex) return Array(first).fill(0);
  let n = BigInt('0x' + hex);
  const result = [],
    stride = Math.floor(48 / Math.log2(base)),
    power = BigInt(base ** stride);
  while (n > 0n) {
    let low = Number(n % power);
    n /= power;
    for (let j = 0; j < stride && (n || low); j++) {
      result.push(low % base);
      low = Math.floor(low / base);
    }
  }
  return Array(first).fill(0).concat(result.reverse());
}
export function radixBytes(digits, base) {
  let zeros = 0;
  while (digits[zeros] === 0) zeros++;
  requireCodec(
    zeros + Math.floor(((digits.length - zeros - 1) * Math.log2(base)) / 8) <= 65536,
    '整体进制还原超出 64 KiB。',
  );
  if (zeros === digits.length) {
    requireCodec(zeros <= 65536, '整体进制还原超出 64 KiB。');
    return new Uint8Array(zeros);
  }
  let n = 0n;
  const stride = Math.floor(48 / Math.log2(base));
  for (let i = zeros; i < digits.length; i += stride) {
    const count = Math.min(stride, digits.length - i);
    let value = 0;
    for (let j = 0; j < count; j++) value = value * base + digits[i + j];
    n = n * BigInt(base ** count) + BigInt(value);
  }
  const h = n.toString(16),
    hex = h.length % 2 ? '0' + h : h;
  const bytes = new Uint8Array(zeros + hex.length / 2);
  requireCodec(bytes.length <= 65536, '整体进制还原超出 64 KiB。');
  for (let i = 0; i < hex.length; i += 2)
    bytes[zeros + i / 2] = Number.parseInt(hex.slice(i, i + 2), 16);
  return bytes;
}
function activePadding({ mode = 'fixed', padType, padding = '' }) {
  if (mode !== 'fixed' || padType === 'none') return '';
  if (padType === 'auto') return '=';
  if (padType === 'custom') requireCodec(padding, '请填写自定义填充符。');
  return padding;
}
export function tableUnits(value, style, separator = '', pad = '') {
  if (style === 'words')
    return value.split(separator || /\s+/u).filter((word) => word && word !== pad);
  if (separator)
    return value
      .split(separator)
      .filter((token) => token && token !== pad)
      .flatMap((token) => Array.from(alphabetUnits(token, style)));
  return Array.from(alphabetUnits(pad ? value.replaceAll(pad, '') : value, style));
}
export function extractAlphabet(text, opts = {}) {
  const units = tableUnits(text, opts.unit, opts.separator, activePadding(opts));
  requireCodec(units.length, '除去分隔符与填充符后没有可统计的符号。');
  const counts = new Map();
  for (const x of units) counts.set(x, (counts.get(x) || 0) + 1);
  requireCodec(counts.size <= 65536, '最多统计 65,536 种符号。');
  const list = Array.from(counts);
  if (opts.order === 'freq') list.sort((a, b) => b[1] - a[1]);
  if (opts.order === 'unicode')
    list.sort((a, b) => a[0].codePointAt(0) - b[0].codePointAt(0) || (a[0] < b[0] ? -1 : 1));
  const items = list.map(([k]) => k);
  let unit = opts.unit || 'char';
  let alphabet = items.join(unit === 'words' ? '\n' : '');
  // Adjacent regional indicators and modifiers can merge after sorting or
  // removing separators. Adopt the same units that were actually counted.
  if (unit === 'emoji') {
    const segments = Array.from(alphabetUnits(alphabet, unit));
    if (segments.length !== items.length || segments.some((s, i) => s !== items[i])) {
      if (items.every((s) => !/[\r\n]/u.test(s))) {
        unit = 'words';
        alphabet = items.join('\n');
      } else if (items.every((s) => [...s].length === 1)) unit = 'char';
      else unit = null;
    }
  }
  if (unit === 'words' && items.some((s) => /[\r\n]/u.test(s))) unit = null;
  return { count: units.length, list, unit, alphabet };
}
function checkTokens(table, sep, pad) {
  requireCodec(table.length >= 2 && table.length <= 65536, '字表需要 2～65,536 个不同的符号。');
  const alphabet = pad ? [...table, pad] : table;
  requireCodec(new Set(alphabet).size === alphabet.length, '字表中存在重复符号，请先去重。');
  if (sep)
    requireCodec(
      alphabet.every((a) => (a + sep).indexOf(sep) === a.length),
      '分隔符已出现在字表内或与符号末尾重叠。',
    );
  else {
    const sorted = [...alphabet].sort();
    for (let i = 1; i < sorted.length; i++)
      requireCodec(
        !sorted[i].startsWith(sorted[i - 1]),
        '符号有相同前缀，请指定分隔符以便准确拆分。',
      );
  }
  return alphabet;
}
// Concatenating emoji can change grapheme boundaries (flags, skin tones, ZWJ).
// Tokenise against the supplied alphabet instead of re-segmenting the result.
export function tokenize(text, alphabet, sep = '') {
  if (!text) return [];
  if (sep) return text.split(sep);
  const root = new Map(),
    out = [];
  for (const a of alphabet) {
    let node = root;
    for (const char of a) {
      if (!node.has(char)) node.set(char, new Map());
      node = node.get(char);
    }
    node.symbol = a;
  }
  let node = root,
    pos = 0;
  for (const c of text) {
    pos++;
    node = node.get(c);
    requireCodec(node, '第 ' + pos + ' 个字符与当前字表不符。');
    if (node.symbol) {
      out.push(node.symbol);
      node = root;
    }
  }
  requireCodec(node === root, '末尾的符号不完整。');
  return out;
}
export function customCodec(input, decode, options) {
  const {
    unit = 'char',
    alphabet = '',
    reverse = false,
    mode = 'fixed',
    little = false,
    separator = '',
  } = options;
  const table = Array.from(alphabetUnits(alphabet, unit));
  if (reverse) table.reverse();
  const base = table.length,
    width = Math.log2(base);
  const pad = activePadding(options);
  const tokensWithPadding = checkTokens(table, separator, pad);
  requireCodec(['fixed', 'integer', 'bytes'].includes(mode), '未知的转换规则。');
  if (mode === 'fixed')
    requireCodec(
      Number.isInteger(width) && width <= 16,
      '固定位模式需要 2 的整数次幂个符号，例如 2、4、8、16、32 或 64。',
    );
  if (mode === 'bytes') requireCodec(base === 256, '逐字节映射需要正好 256 个符号。');
  if (!decode) {
    const words =
      mode === 'integer'
        ? radixDigits(input, base)
        : mode === 'bytes'
          ? input
          : groups(input, width, little);
    const result = symbols(words, table, separator);
    if (!pad || !words.length) return result;
    const n = block(width);
    return result + (separator + pad).repeat((n - (words.length % n)) % n);
  }
  // A word can end in the padding character without being padding itself.
  const tokens = tokenize(input, tokensWithPadding, separator);
  let count = 0;
  while (pad && tokens.at(-1) === pad) {
    tokens.pop();
    count++;
  }
  const digits = positions(tokens, table);
  if (mode === 'integer') return radixBytes(digits, base);
  if (mode === 'bytes') return Uint8Array.from(digits);
  checkPad(digits.length, width, count, pad ? 'required' : 'none');
  if (width > 8) {
    const min = Math.floor(((digits.length - 1) * width) / 8) + 1,
      max = Math.floor((digits.length * width) / 8);
    const size = options.byteLength ? Number(options.byteLength) : max;
    requireCodec(
      !!options.byteLength || min === max || !digits.length,
      '仅凭字表无法区分 ' + min + ' 与 ' + max + ' 字节，请在「原字节数」填入实际长度。',
    );
    requireCodec(Number.isInteger(size) && size >= 0 && size <= max, '原字节数超出当前材料容量。');
    return unpack(digits, width, { little, size });
  }
  return unpack(digits, width, { little });
}
