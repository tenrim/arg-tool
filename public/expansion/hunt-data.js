export const ENGLISH_DATASETS = Object.freeze(
  [
    ['standard', '上游完整默认词库（含词类）'],
    ['large', 'dict_large 完整词表'],
    ['raw', 'dict.txt 原始完整词表'],
    ['alternate', '备用字型词库'],
    ['twl06', 'TWL06 原始完整词表'],
    ['idioms', '英语惯用语完整表'],
  ].map(([id, title]) => Object.freeze({ id, title })),
);

// A character class is one token. Only a standalone ? is OneWord's # alias.
export function wildcardTokens(query) {
  const tokens = [];
  for (const [token] of query.matchAll(/\[[^\]]*\]|./gu)) {
    if (token === '[') throw Error('请补全通配符字符组的右方括号。');
    if (token === ']') throw Error('请补全通配符字符组的左方括号。');
    if (token === '*' && tokens.at(-1) === '*') continue;
    tokens.push(token === '?' ? '#' : token);
  }
  return tokens;
}

// The upstream parser uses parseInt for h and skips unrecognized conditions.
// Reject incomplete conditions before they can broaden an intersection.
function validateChineseConditions(query) {
  for (const [, group] of query.matchAll(/\{([^}]*)\}/gu)) {
    for (const condition of group.split('&')) {
      if (condition.startsWith('h') && !/^\+?0*[1-9]\d*$/u.test(condition.slice(1).trim()))
        throw Error('笔画数须为正整数，例如 {h4}。');
      if (!/^[zbhpt]/u.test(condition) || !condition.slice(1).trim())
        throw Error('请补全汉字条件，使用 z、b、h、p 或 t 开头，例如 {h4&b木}。');
    }
  }
}

export function validateWordLimits({ task, mode, query = '', min = 3, distance = 1 }) {
  if (task === 'chinese') validateChineseConditions(query);
  if (mode === 'wildcard') wildcardTokens(query);
  if (task === 'wordsearch' && (!Number.isInteger(min) || min < 2 || min > 30))
    throw Error('最少字数须为 2～30 之间的整数。');
  if (mode === 'fuzzy' && (!Number.isInteger(distance) || distance < 1 || distance > 3))
    throw Error('允许的编辑距离须为 1～3 之间的整数。');
}

// Cell coordinates belong to the original text. Case conversion, which can
// expand a single scalar, is applied only after the rows have been split.
export function wordGrid(text) {
  return text
    .trim()
    .split(/\n/u)
    .map((line) => [...line.replace(/\s/gu, '')]);
}
export async function loadEnglishRecords(
  id = 'standard',
  resourceBase = new URL('../', import.meta.url),
) {
  if (!ENGLISH_DATASETS.some((x) => x.id === id)) throw Error('未知词库。');
  const response = await fetch(
    new URL('vendor/expansion/hunt/english-' + id + '.json', resourceBase),
  );
  if (!response.ok) throw Error('本地完整词库载入失败，请重试。');
  const rows = await response.json();
  if (
    !Array.isArray(rows) ||
    rows.some((x) => typeof x.word !== 'string' || !Number.isInteger(x.flags))
  )
    throw Error('词库格式无效。');
  return rows;
}
export function dictionaryByPattern(rows, { filter = 31 } = {}) {
  const words = {};
  for (const { word, flags } of rows) {
    if (filter !== 31 && !(flags & 15 & filter) && !(flags & 16 && filter & 16)) continue;
    const ids = new Map();
    let next = 0;
    const pattern = [...word]
      .map((c) => {
        if (!ids.has(c)) ids.set(c, String.fromCharCode(97 + next++));
        return ids.get(c);
      })
      .join('');
    (words[pattern] ??= []).push(word);
  }
  return words;
}
