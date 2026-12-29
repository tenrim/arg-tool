import { requireCodec } from './bits.js';
const hasBracket = /[\[\]【】]/u;
export function dniInputDigit(input, digit) {
  return input.trim() && !hasBracket.test(input) ? String(digit) : '[' + digit + ']';
}
export function dni(input, decode, options = {}) {
  const s = input.trim();
  let digits,
    n = 0n;
  if (decode) {
    if (hasBracket.test(s)) {
      const tokens = s
        .replaceAll('【', '[')
        .replaceAll('】', ']')
        .replace(/\]\[/g, '] [')
        .split(/[\s,，·]+/u);
      requireCodec(
        tokens.every((t) => /^\[(?:[0-9]{1,2}|X)\]$/i.test(t)),
        '请将每位数字写在成对的方括号内，也可只用空格分隔数字。',
      );
    }
    const parts = s
      .replace(/[\[【]/g, ' ')
      .replace(/[\]】]/g, ' ')
      .trim()
      .split(/[\s,，·]+/u);
    requireCodec(parts.length <= 1024, '最多输入 1024 位 D’ni 数字。');
    if (parts.length === 1 && /^(?:X|25)$/i.test(parts[0])) {
      digits = ['X'];
      n = 25n;
    } else {
      requireCodec(
        parts.every((c) => /^(?:[0-9]|1[0-9]|2[0-4])$/.test(c)),
        '每格应为 0～24 的整数。独立的特殊符号 X 表示 25。',
      );
      digits = parts.map(Number);
      for (const value of digits) n = n * 25n + BigInt(value);
    }
  } else {
    requireCodec(/^[0-9]{1,1432}$/.test(s), '请输入不超过 1432 位的十进制非负整数。');
    n = BigInt(s);
    let v = n;
    digits = [];
    do {
      digits.unshift(Number(v % 25n));
      v /= 25n;
    } while (v);
    if (n === 25n && options.special25) digits = ['X'];
    requireCodec(digits.length <= 1024, '最多支持 1024 位 D’ni 数字。');
  }
  const rows = [];
  for (let i = 0; i < digits.length; i += 16) rows.push(digits.slice(i, i + 16));
  return {
    text: decode ? String(n) : digits.map((x) => '[' + x + ']').join(' '),
    diagram: { kind: 'dni', rows },
    note:
      n === 25n
        ? '25 通常写作 [1] [0]，单独的交叉符号 [X] 也表示 25。'
        : '每格 0～24，从右往左依次是个位、25 位、625 位……',
    details:
      digits[0] === 'X'
        ? '[X] = 25'
        : digits.map((d, i) => d + ' × 25^' + (digits.length - i - 1)).join(' + ') + ' = ' + n,
  };
}
