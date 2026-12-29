import { requireCodec } from './bits.js';
import { gameRowBreak } from './symbol-sets.js';

// Published in-game order. Only the documented character positions are usable.
// Each call owns its own copy, including when running several clue candidates.
const start = [
  70, 16, 0, 74, 30, 13, 49, 12, 78, 60, 56, 45, 11, 67, 2, 62, 51, 79, 40, 72, 65, 47, 8, 44, 35,
  43, 32, 14, 73, 15, 19, 26, 46, 28, 1, 17, 38, 21, 25, 53, 29, 81, 23, 57, 18, 24, 69, 75, 55, 48,
  42, 59, 82, 64, 66, 22, 6, 9, 71, 61, 31, 58, 7, 52, 37, 39, 3, 68, 5, 54, 4, 20, 10, 41, 50, 80,
  36, 76, 63, 34, 27, 77, 33,
];
const letters = [
  ...'zyxwvutsrqponmlkjihgfedcba., ',
  ...Array(4),
  '?',
  ...Array(13),
  ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789',
];
export const eyeDirection = ['●', '↑', '→', '↓', '←'];
export function eyeRows(text) {
  return text
    .replace(/[●↑→↓←]/gu, (c) => String(eyeDirection.indexOf(c)))
    .split(gameRowBreak)
    .map((row) => row.replace(/[ \t]/g, '').replace(/5$/, ''));
}
export function splitEyes(text) {
  const rows = eyeRows(text).filter(Boolean);
  requireCodec(rows.length && rows.length % 2 === 0, '眼睛行应当上下成对，请核对换行。');
  const cards = [];
  for (let i = 0; i < rows.length; i += 2) {
    const top = rows[i],
      bottom = rows[i + 1];
    for (const [j, row] of [
      [i, top],
      [i + 1, bottom],
    ]) {
      const pos = row.search(/[^0-4]/u);
      requireCodec(pos < 0, '第 ' + (j + 1) + ' 行第 ' + (pos + 1) + ' 列需要 0～4 或对应方向。');
    }
    requireCodec(
      (top.length === bottom.length && top.length % 3 === 0) ||
        (top.length === bottom.length + 1 && top.length % 3 === 2),
      '第 ' +
        (i + 1) +
        '、' +
        (i + 2) +
        ' 行无法配对。每三个上下列对应两个三角形，末尾可多一个正三角形。',
    );
    for (let j = 0; j < top.length; j += 3) {
      const group = [top[j] + top[j + 1] + bottom[j]];
      if (j + 2 < top.length) group.push(bottom[j + 2] + bottom[j + 1] + top[j + 2]);
      for (const code of group) {
        const n = Number.parseInt(code, 5);
        requireCodec(
          n < 83,
          '第 ' +
            (i + 1) +
            ' 行附近，第 ' +
            (cards.length + 1) +
            ' 个三角形 ' +
            code +
            ' 超出游戏的 0～82 范围。',
        );
        cards.push(n);
      }
    }
  }
  return { cards, rows };
}
export function drawRows(cards, width = 26) {
  requireCodec(Number.isInteger(width) && width >= 1 && width <= 80, '每组行可放 1～80 个三角形。');
  const rows = [];
  for (let first = 0; first < cards.length; first += width) {
    let top = '',
      bottom = '';
    for (let i = first; i < Math.min(first + width, cards.length); i++) {
      const [a, b, c] = cards[i].toString(5).padStart(3, '0');
      if ((i - first) % 2 === 0) {
        top += a + b;
        bottom += c;
      } else {
        top += c;
        bottom += b + a;
      }
    }
    rows.push(top, bottom);
  }
  return rows;
}

export function noitaEyes(input, decode, options = {}) {
  let rows,
    cards = [],
    text = '';
  const numbered = options.eyeFormat === 'cards';
  if (decode) {
    if (numbered) {
      const numbers = input.trim().split(/[\s,，]+/u);
      requireCodec(
        numbers.every((n) => /^\d{1,2}$/.test(n) && +n <= 82),
        '三角形编号应为 0～82，用空格或逗号分隔。',
      );
      cards = numbers.map(Number);
    } else ({ cards, rows } = splitEyes(input));
  }
  const size = decode ? cards.length : input.length;
  requireCodec(size > 0 && size <= 8192, '请一次输入 1～8192 个字符或三角形。');
  let order = start.slice();
  const steps = [];
  for (let i = 0; i < size; i++) {
    const pos = decode ? order.indexOf(cards[i]) : letters.indexOf(input[i]);
    requireCodec(
      pos >= 0,
      '第 ' + (i + 1) + ' 个字符不在已知字表中。只接收英文字母、数字、空格和英文句点、逗号、问号。',
    );
    const ch = letters[pos];
    requireCodec(
      ch !== undefined,
      '第 ' + (i + 1) + ' 个三角形落在未确认的位置 ' + (pos + 1) + '，请检查此前的方向和分行。',
    );
    if (decode) text += ch;
    else cards.push(order[pos]);
    steps.push(
      [i + 1, cards[i].toString(5).padStart(3, '0'), cards[i], pos + 1, ch === ' ' ? '␠' : ch].join(
        '\t',
      ),
    );
    // The position changes after every character. A row break is not a reset.
    const tail = order.pop();
    order.splice(pos, 0, tail);
    order = order.map((_, j) => order[(j % 2 ? 0 : 41) + Math.floor(j / 2)]);
  }
  rows ??= drawRows(cards, Number(options.rowLength || 26));
  const output = numbered ? cards.join(' ') : rows.join('\n');
  const message = decode ? text : input;
  return {
    text: decode ? text : output,
    diagram: { kind: 'eyes', rows },
    note:
      cards.length +
      ' 个三角形 · ' +
      rows.length +
      ' 行 · ' +
      cards.length * 3 +
      ' 只眼睛。' +
      (message.endsWith(' ') ? '末尾含空格，复制时请保留。' : ''),
    details:
      '方向 0 中、1 上、2 右、3 下、4 左。上行 a b f、下行 c e d 依次读 abc 和 def。位置随字符更新，换行不中断。\n\n序号\t三位\t编号\t位置\t字符\n' +
      steps.join('\n'),
  };
}
