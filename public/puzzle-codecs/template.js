import { requireCodec } from './bits.js';

// Literal syntax only. Never evaluate JavaScript or interpolate expressions.
const tick = String.fromCharCode(96);
const simple = { r: '\r', n: '\n', t: '\t', b: '\b', v: '\v', f: '\f', 0: '\0' };
export function packLiteral(s) {
  let result = tick;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\\' || c === tick || (c === '$' && s[i + 1] === '{')) result += '\\' + c;
    else if (c === '\r') result += '\\r';
    else if (c === '\0') result += /\d/.test(s[i + 1]) ? '\\x00' : '\\0';
    else if (c === '<' && s.slice(i, i + 8).toLowerCase() === '</script') {
      result += '<\\/';
      i++;
    } else result += c;
  }
  return result + tick;
}
export function unpackLiteral(source) {
  const s = source.trim().replace(/\r\n?/g, '\n');
  requireCodec(
    s.length >= 2 && s[0] === tick && s.at(-1) === tick,
    '请粘贴一对反引号包裹的模板文本。',
  );
  let out = '';
  for (let i = 1; i < s.length - 1; i++) {
    const c = s[i];
    requireCodec(c !== tick && !(c === '$' && s[i + 1] === '{'), '不接受模板表达式或多段脚本。');
    if (c !== '\\') {
      out += c;
      continue;
    }
    const next = s[++i];
    requireCodec(
      i < s.length - 1 && !/[1-9]/.test(next) && !(next === '0' && /\d/.test(s[i + 1])),
      '无效的模板转义。',
    );
    if (next === 'x' || next === 'u') {
      const count = next === 'x' ? 2 : 4;
      const bracket = next === 'u' && s[i + 1] === '{';
      const end = bracket ? s.indexOf('}', i + 2) : i + 1 + count;
      const part = s.slice(i + (bracket ? 2 : 1), end);
      requireCodec(
        end > 0 && end < s.length && /^[0-9a-f]+$/i.test(part) && Number.parseInt(part, 16) < 128,
        '转义值不在 7 位 ASCII 范围中。',
      );
      out += String.fromCharCode(Number.parseInt(part, 16));
      i = end - (bracket ? 0 : 1);
    } else if (next !== '\n') out += simple[next] ?? next;
  }
  return out;
}
