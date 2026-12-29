import { SolverParser } from '../vendor/expansion/cipher-constraints/solver-parser.js';

// The imported parser identifies many rules by their first character. Check the
// entire expression before passing it to the corresponding upstream operation.
const origin = /^(?:每一[行列格]|第(?:(\d+)([行列格])|\[(\d+(?:,\d+)*)\]格))/u;
const modifier = /^(?:的\[(?:本格|[上下左右]+)(?:,(?:本格|[上下左右]+))*\]|空白的格子)/u;
const expressions = [
  /^(?:互不相[同等]|按顺序组成单词)$/u,
  /^(?:大于(?:等于)?|小于(?:等于)?|的和[是为])-?\d+$/u,
  /^的系数[是为]\[-?\d+(?:,-?\d+)*\][,的]线性组合[是为]-?\d+$/u,
  /^从(?:左到右|上到下)连续的[黑白红蓝黄]格长度是\[\d+(?:,\d+)*\]$/u,
  /^除了黑格外的格子是\[(?:-?\d+|[a-zA-Z])(?:,(?:-?\d+|[a-zA-Z]))*\]的一个排列$/u,
  /^可以形成\d+条回路$/u,
  /^连出的线段总数为\d+[,且]上下左右线段数量不超过\[\d+,\d+,\d+,\d+\]$/u,
];

function checkClause(line) {
  const area = line.match(origin);
  if (!area) throw Error('请写明规则适用的行、列或格号。');
  const expression = line.slice(area[0].length).replace(modifier, '');
  if (expressions.some((pattern) => pattern.test(expression))) return;
  const count = expression.match(/^的(?:-?\d+|[黑白红蓝黄]格)的数量(.+)$/u);
  const comparison = count?.[1] ?? expression;
  if (count && /^(?:大于|小于)(?:等于)?-?\d+$/u.test(comparison)) return;
  const assignment = comparison.match(/^(?:强制)?是(.+)$/u);
  if (assignment) {
    for (const item of assignment[1].split('或')) {
      if (/^-?\d+$/u.test(item)) continue;
      const range = item.match(/^从(-?\d+)到(-?\d+)(?:的数字)?$/u);
      if (range) {
        const size = Number(range[2]) - Number(range[1]) + 1;
        if (size < 1 || size > 4096) throw Error('取值范围须递增且最多 4,096 个值。');
        continue;
      }
      if (!count && /^(?:[a-zA-Z]|[黑白红蓝黄]格)$/u.test(item)) continue;
      const letters = !count && item.match(/^从([a-zA-Z])到([a-zA-Z])(?:的字母)?$/u);
      if (letters) {
        if (/[A-Z]/u.test(letters[1]) !== /[A-Z]/u.test(letters[2]))
          throw Error('字母范围两端的大小写须一致。');
        if (letters[1] > letters[2]) throw Error('请按递增顺序填写字母范围。');
        continue;
      }
      throw Error('取值不完整或含有无法识别的内容，请用“或”分隔各个取值。');
    }
    return;
  }
  if (/(?:大于|小于|等于|是|为|数量)$/u.test(expression)) throw Error('缺少取值或整数参数。');
  throw Error('规则不完整或含有无法识别的内容，请核对整行。');
}

function checkLine(line) {
  if (line === '线段之间互不相交') return;
  if (/[;；]/u.test(line)) throw Error('不能用分号连接规则，请将每条规则单独写在一行。');
  if (/\d[.．]|[.．]\d/u.test(line)) throw Error('数字参数必须是整数，不支持小数。');
  let balance = 0;
  for (const char of line) {
    if (char === '[') balance++;
    if (char === ']' && --balance < 0) break;
  }
  if (balance !== 0) throw Error('方括号未配对。');
  for (const [number] of line.matchAll(/-?\d+/gu)) {
    if (!Number.isSafeInteger(Number(number))) throw Error('整数超出可精确表示的范围。');
  }
  // Check the template even when no blank cells remain to expand it into.
  if (line.startsWith('没')) {
    const template = line.match(/^没填的格子默认是"([^"]+)"$/u)?.[1];
    if (!template?.includes('<格子序号>'))
      throw Error('默认规则需要用双引号包住含有 <格子序号> 的规则。');
    line = template.replace('<格子序号>', '1');
  }
  if (line.startsWith('如果')) {
    const parts = line.slice(2).split(',那么');
    if (parts.length !== 2) throw Error('条件规则请写成“如果条件,那么结论”。');
    parts.forEach(checkClause);
  } else {
    checkClause(line);
  }
}

class GridParser extends SolverParser {
  lines = new WeakMap();

  getOriginAreas(line, start) {
    if (line.startsWith('每')) return super.getOriginAreas(line, start);
    const [prefix, number, unit, list] = line.match(origin);
    const index = Number(number) - 1;
    let cells;
    if (unit === '行')
      cells = Array.from({ length: this.m }, (_, column) => index * this.m + column);
    else if (unit === '列')
      cells = Array.from({ length: this.n }, (_, row) => row * this.m + index);
    else cells = list ? list.split(',').map((value) => Number(value) - 1) : [index];
    if (cells.some((cell) => cell < 0 || cell >= this.n * this.m))
      throw Error('规则引用了题面之外的格子、行或列。');
    // Only selected cell indices are occupied. A row/column number is not a cell number.
    if (!line.startsWith('空白的格子', prefix.length))
      for (const cell of cells) this.filledArea[cell] = true;
    return { stopPos: prefix.length, restrictArea: [cells] };
  }

  getRules(line, start) {
    const rule = super.getRules(line, start);
    if (!rule) throw Error('无法识别该规则。');
    this.lines.set(rule, this.lineNumber);
    return rule;
  }

  getSet(line, start) {
    // A range suffix such as “的字母” must not terminate the following alternatives.
    const values = [];
    for (const item of line.slice(start).split('或')) {
      const part = item === '黄格' ? ['yellow'] : super.getSet(item, 0);
      if (!part.length) throw Error('请按递增顺序填写取值范围。');
      if (values.length + part.length > 4096) throw Error('格子取值集合不能超过 4,096 项。');
      // The imported parser lowercases ranges but preserves single letters.
      values.push(...(/^从[A-Z]/u.test(item) ? part.map((letter) => letter.toUpperCase()) : part));
    }
    return values;
  }
}

export function parseGridRules(source, rows, columns) {
  const parser = new GridParser([], rows, columns, [], []);
  const rules = [],
    immediate = [],
    deferred = [];
  for (const [index, raw] of source.split(/\r\n?|\n/u).entries()) {
    const text = raw.trim();
    if (!text) continue;
    rules.push(text);
    const line = text
      .replace(/\s/gu, '')
      .replaceAll('，', ',')
      .replaceAll('字母按顺序组成单词', '按顺序组成单词');
    const queue = line.startsWith('没') || line.includes('空白的格子') ? deferred : immediate;
    queue.push({ line, number: index + 1 });
  }
  if (!rules.length || rules.length > 10000) throw Error('请填写 1–10,000 行中文规则。');
  for (const { line, number } of [...immediate, ...deferred]) {
    try {
      checkLine(line);
      parser.lineNumber = number;
      parser.parseLine(line);
    } catch (error) {
      throw Error('中文规则解析失败：第 ' + number + ' 行，' + error.message);
    }
  }
  if (parser.hashiRules.length) parser.handleHashi(parser.globalRules);
  return { rules, parser };
}
