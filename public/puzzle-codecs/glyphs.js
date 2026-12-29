import { runes, zu, galactic, moves } from '../vendor/puzzle-codecs/tables/glyphs.js';
import { requireCodec } from './bits.js';
import { tokenize } from './radix.js';

const latin = Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ');
import { gameRowBreak, similar } from './symbol-sets.js';
const privateUse = latin.map((_, i) => String.fromCodePoint(0xeb40 + i));
const aliases = { '!': '!', K: 'K/Q', U: 'U/V' };
const moveNames = {
  UP: '↑',
  DOWN: '↓',
  LEFT: '←',
  RIGHT: '→',
  上: '↑',
  下: '↓',
  左: '←',
  右: '→',
  跳: 'A',
  跳跃: 'A',
  JUMP: 'A',
};
const alternate = { '３': '3', '４': '4', '５': '5', '６': '6', '７': '7' };
const alphabets = {
  'noita-runes': [runes, 5, 6],
  galactic: [galactic, 7, 7],
  fez: [zu, 5, 5],
  moves: [moves, 3, 3],
};
export function glyphType(id, o) {
  return id === 'fez' && o.fezSet === 'moves' ? 'moves' : id;
}
function rotate(mask) {
  return [6, 3, 0, 7, 4, 1, 8, 5, 2].map((i) => mask[i]).join('');
}
export function glyphTable(id, options = {}) {
  const kind = glyphType(id, options),
    [table, w, h] = alphabets[kind];
  const cells = Object.entries(table)
    .filter(([key]) => {
      if (kind !== 'fez') return true;
      return options.fezSet === 'numbers' ? !latin.includes(key) : latin.includes(key);
    })
    .map(([key, code]) => ({
      key,
      mask: kind === 'moves' && options.moveOrientation === 'wall' ? rotate(code) : code,
      label: kind === 'fez' ? (alternate[key] ? alternate[key] + ' 乙' : aliases[key] || key) : key,
    }));
  if (kind === 'noita-runes') cells.sort((a, b) => sortGroup(a.key) - sortGroup(b.key));
  return { kind, w, h, cells };
}
function sortGroup(key) {
  return latin.includes(key) ? 0 : /\d/.test(key) ? 1 : 2;
}
// Retain original spans. One tile may be several letters, a shared-glyph
// label, a direction with no delimiter, or a two-digit number.
function inputTiles(text, kind, o) {
  if (kind === 'moves') return text.matchAll(/[↑→↓←上下左右]|跳跃?|[^\s,，↑→↓←上下左右跳]+/gu);
  if (kind === 'fez' && o.fezSet === 'numbers') return text.matchAll(/[^\s,，]+/gu);
  return text.matchAll(kind === 'fez' ? /\[(?:k\/q|u\/v)\]|\r\n|./gisu : /\r\n|./gsu);
}
export function undoGlyphInput(id, text, options) {
  let end = 0,
    previous = 0;
  for (const match of inputTiles(text, glyphType(id, options), options)) {
    previous = end;
    end = match.index + match[0].length;
  }
  return text.slice(0, previous);
}
function readKeys(text, { kind, cells }, o) {
  const numbers = kind === 'fez' && o.fezSet === 'numbers';
  if (numbers || kind === 'moves')
    requireCodec(!/^[,，]|[,，]$/u.test(text.trim()), '开头和结尾请勿使用逗号。');
  else requireCodec(/^[\x20-\x7e\n\r]*$/.test(text), '请使用当前游戏字表中的拉丁字母或标点。');
  let keys = Array.from(inputTiles(text, kind, o), ([raw]) => raw.toUpperCase());
  if (numbers) {
    requireCodec(
      keys.every((c) => /^(?:[0-9３-７]|10)$/.test(c)),
      'FEZ 数字为 0 至 10，多枚数字请用空格隔开。',
    );
    if (o.numberStyle === 'second')
      keys = keys.map((k) =>
        Number(k) >= 3 && Number(k) <= 7 ? String.fromCharCode(0xff10 + Number(k)) : k,
      );
  } else if (kind === 'moves') {
    keys = keys.map((k) => moveNames[k] || k);
  } else {
    keys = keys.map((k) => {
      if (k === '\r' || k === '\n' || k === '\r\n') return ' ';
      if (kind === 'fez' && (k === 'Q' || k === '[K/Q]')) return 'K';
      if (kind === 'fez' && (k === 'V' || k === '[U/V]')) return 'U';
      return k;
    });
  }
  const allowed = new Set(cells.map((x) => x.key));
  const bad = keys.findIndex((k) => k !== ' ' && !allowed.has(k));
  requireCodec(bad < 0, '第 ' + (bad + 1) + ' 个符号「' + keys[bad] + '」不在当前字表中。');
  return keys;
}
function arrange(keys, vertical, wrap) {
  requireCodec(Number.isInteger(wrap) && wrap > 0 && wrap <= 64, '每行或每列请放 1～64 个符号。');
  if (vertical) {
    const rows = Array.from({ length: Math.min(wrap, keys.length) }, () => []);
    for (let i = 0; i < keys.length; i++) rows[i % wrap].unshift(keys[i]);
    return rows.map((row) => (row.length === rows[0].length ? row : ['', ...row]));
  }
  const rows = [];
  for (let i = 0; i < keys.length; i += wrap) rows.push(keys.slice(i, i + wrap));
  return rows;
}
function flatten(rows, vertical) {
  if (!vertical) {
    const keys = rows.flat();
    requireCodec(!keys.includes(''), '只有竖排末列可以含空缺。');
    return keys;
  }
  const max = rows.reduce((n, row) => Math.max(n, row.length), 0);
  const out = [];
  let gap = false;
  for (let x = 0; x < max; x++)
    for (const [y, row] of rows.entries()) {
      const cell = row.at(-1 - x);
      const empty = cell === undefined || cell === '';
      requireCodec(
        empty ? x === max - 1 && y > 0 : !gap,
        '从右数第 ' + (x + 1) + ' 列第 ' + (y + 1) + ' 格有误，只有竖排末列底部可以连续补空。',
      );
      if (empty) gap = true;
      else out.push(cell);
    }
  return out;
}
function matrixRows(rows, { w, h, cells }) {
  const byKey = new Map(cells.map((x) => [x.key, x.mask]));
  byKey.set(' ', '0'.repeat(w * h));
  byKey.set('', '-'.repeat(w * h));
  return rows
    .map((row) =>
      Array.from({ length: h }, (_, line) =>
        row
          .map((key) =>
            byKey
              .get(key)
              .slice(line * w, (line + 1) * w)
              .replaceAll('0', '·')
              .replaceAll('1', '█'),
          )
          .join(' '),
      ).join('\n'),
    )
    .join('\n\n');
}
function parseMatrix(input, { w, h, cells }) {
  const reverse = new Map(cells.map((c) => [c.mask, c.key]));
  reverse.set('0'.repeat(w * h), ' ');
  reverse.set('-'.repeat(w * h), '');
  const lines = input
    .trim()
    .replace(/[█#■]/gu, '1')
    .replace(/[.·□]/gu, '0')
    .split(gameRowBreak)
    .map((line) => line.trim())
    .filter(Boolean);
  requireCodec(
    lines.length > 0 && lines.length % h === 0,
    '点阵每组需要 ' + h + ' 行，黑点用 █ 或 1 表示，空点用 · 或 0 表示。',
  );
  const rows = [];
  for (let y = 0; y < lines.length; y += h) {
    const group = lines.slice(y, y + h).map((line) => line.replace(/\s/g, ''));
    const len = group[0].length;
    requireCodec(
      group.every((line) => line.length === len) && len % w === 0,
      '第 ' + (y + 1) + ' 行开始的矩阵需要等长，宽度为 ' + w + ' 的倍数。',
    );
    const keys = [];
    for (let x = 0; x < len; x += w) {
      const code = group.map((line) => line.slice(x, x + w)).join(''),
        key = reverse.get(code);
      requireCodec(
        key !== undefined,
        '第 ' + (y + 1) + ' 行，第 ' + (x / w + 1) + ' 个图形未在当前字表找到。',
      );
      keys.push(key);
    }
    rows.push(keys);
  }
  return rows;
}
function decodeKeys(keys, table, o) {
  if (table.kind === 'moves') return keys.join(' ');
  if (table.kind === 'fez') {
    if (o.fezSet === 'numbers') return keys.map((k) => alternate[k] || k).join(' ');
    return keys
      .map((k) =>
        k === 'K' || k === 'U' ? (o.ambiguity === 'first' ? k : '[' + aliases[k] + ']') : k,
      )
      .join('');
  }
  return keys.join('');
}
export function glyphCodec(id, input, decode, options = {}) {
  const table = glyphTable(id, options);
  const vertical = id === 'fez' && options.reading !== 'row';
  let keys, rows, text;
  const sga = id === 'galactic' && options.sgaStyle && options.sgaStyle !== 'matrix';
  const forms = options.sgaStyle === 'pua' ? privateUse : similar;
  if (decode) {
    if (sga) {
      const tokens = tokenize(
        input.replace(/\r\n?/g, '\n').replaceAll('ℸ ̣', 'ℸ').replaceAll('ℸ̣', 'ℸ'),
        [...forms, ' ', '\n'],
      );
      keys = tokens.map((t) => (t === ' ' || t === '\n' ? ' ' : latin[forms.indexOf(t)]));
    } else {
      rows = parseMatrix(input, table);
      keys = flatten(rows, vertical);
    }
    text = decodeKeys(keys, table, options);
  } else keys = readKeys(input, table, options);
  requireCodec(keys.length > 0 && keys.length <= 4096, '一次可转换 1～4096 个符号。');
  rows ??= arrange(keys, vertical, Number(options.wrap || (vertical ? 8 : 16)));
  if (!decode)
    text = sga
      ? keys.map((k) => (k === ' ' ? ' ' : forms[latin.indexOf(k)])).join('')
      : matrixRows(rows, table);
  const note =
    table.kind === 'fez' && options.fezSet !== 'numbers'
      ? 'K 与 Q、U 与 V 共形，须按语境区分。'
      : table.kind === 'galactic'
        ? '仅转写字母，附魔台文字不能预测附魔效果。'
        : table.kind === 'moves'
          ? '方块表示跳跃，LT 与 RT 表示左右旋转。'
          : '';
  return {
    text,
    note: [
      keys.length + ' 个符号',
      vertical ? '从右向左逐列向下读。短列用横线占位。' : '从左向右逐行读。',
      note,
    ].join(' · '),
    diagram: {
      kind: 'matrix',
      rows,
      w: table.w,
      h: table.h,
      patterns: Object.fromEntries(table.cells.map((c) => [c.key, c.mask])),
    },
  };
}
export function editGlyph(id, text, key, options) {
  const table = glyphTable(id, options),
    vertical = id === 'fez' && options.reading !== 'row';
  const characters = id === 'galactic' && options.sgaStyle !== 'matrix' && !!options.sgaStyle;
  let keys = [];
  if (text)
    keys = characters
      ? Array.from(glyphCodec(id, text, true, options).text)
      : flatten(parseMatrix(text, table), vertical);
  if (key === null) keys.pop();
  else keys.push(key);
  if (!keys.length) return '';
  requireCodec(keys.length <= 4096, '一次可录入 4096 个符号。');
  if (characters) return glyphCodec(id, keys.join(''), false, options).text;
  return matrixRows(arrange(keys, vertical, Number(options.wrap)), table);
}
