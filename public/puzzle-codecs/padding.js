import {
  requireCodec,
  positions,
  unpack,
  writeFixed,
  printable,
  hexOf,
  checkPad,
  stripPad,
} from './bits.js';
import { b32, b64, b32hex, b64url } from './multibase.js';

const choices = {
  base32: [b32, 5],
  base32hex: [b32hex, 5],
  base64: [b64, 6],
  base64url: [b64url, 6],
};
export function inspectPadding(text, format = 'base64') {
  const [alphabet, width] = choices[format] || [];
  requireCodec(alphabet, '未知的填充方式。');
  const lines = text.trim().split(/\s+/u);
  requireCodec(text.trim() && lines.length <= 65536, '请提供 1～65,536 段编码。');
  let tails = '',
    odd = 0,
    usable = 0;
  const records = lines.map((line, i) => {
    try {
      requireCodec(/^[\x21-\x7e]+$/.test(line), '应为 ASCII 符号。');
      const { body, count } = stripPad(width === 5 ? line.toUpperCase() : line, '=');
      const digits = positions([...body], [...alphabet]);
      checkPad(digits.length, width, count, 'auto');
      const data = unpack(digits, width, { allowTail: true });
      const n = (digits.length * width) % 8;
      const bits = n ? (digits.at(-1) & ((1 << n) - 1)).toString(2).padStart(n, '0') : '';
      if (bits.includes('1')) odd++;
      if (bits) usable++;
      tails += bits;
      return { bits, normalized: writeFixed(data, alphabet, width, '='), bytes: data };
    } catch (e) {
      if (e.code !== 'INPUT_INVALID') throw e;
      requireCodec(false, '第 ' + (i + 1) + ' 段：' + e.message);
    }
  });
  const whole = Uint8Array.from(tails.match(/.{8}/g) || [], (s) => Number.parseInt(s, 2));
  const spare = tails.slice(whole.length * 8);
  return { records, tails, whole, spare, odd, usable };
}
export function paddingReport(text, options = {}) {
  const { records, tails, whole, spare, odd, usable } = inspectPadding(text, options.format);
  const lines = [
    '总计 ' + records.length + ' 段，可检查 ' + usable + ' 段，含非零补位 ' + odd + ' 段。',
  ];
  if (odd === 0) lines.push(usable ? '所有补位均为 0。' : '完整分组没有空余位。');
  else lines.push('非零补位也可能是非规范编码。需结合题目核对。');
  if (tails) lines.push('末位顺序拼接（' + tails.length + ' 位）\n' + tails);
  if (whole.length)
    lines.push(
      '完整字节\n' + hexOf(whole),
      'UTF-8\n' + (printable(whole) ?? '包含二进制数据或不可打印字符'),
    );
  if (spare) lines.push('不足一字节的余位\n' + spare);
  lines.push(
    '逐段补位与规范形式',
    ...records.map(({ bits, normalized }, i) => i + 1 + '  ' + (bits || '无') + '  ' + normalized),
  );
  return {
    text: lines.join('\n'),
    normalized: records.map((r) => r.normalized).join('\n'),
    payload: whole,
    tails,
  };
}

export function embedPadding(text, bits, format = 'base64') {
  const { records, tails } = inspectPadding(text, format);
  requireCodec(/^[01]+$/.test(bits), '请提供要写入的 0、1 位串。');
  requireCodec(
    bits.length <= tails.length,
    '需要 ' + bits.length + ' 位，现有材料仅能容纳 ' + tails.length + ' 位。',
  );
  const [alphabet] = choices[format];
  let cursor = 0;
  const lines = records.map(({ normalized, bits: space }) => {
    if (!space.length) return normalized;
    const part = bits.slice(cursor, cursor + space.length).padEnd(space.length, '0');
    cursor += space.length;
    const last = normalized.indexOf('=') - 1;
    const digit = alphabet.indexOf(normalized[last]) + Number.parseInt(part, 2);
    return normalized.slice(0, last) + alphabet[digit] + normalized.slice(last + 1);
  });
  return {
    text: lines.join('\n'),
    note:
      '写入 ' +
      bits.length +
      ' 位，余下 ' +
      (tails.length - bits.length) +
      ' 位补 0。输出保留各段明文，补齐等号。严格解码器可能拒绝非零补位。',
  };
}
