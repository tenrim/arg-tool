import { TYPES } from './catalog.js';
export { TYPES } from './catalog.js';
export function blankBoard(type = 'sudoku', rows = TYPES[type]?.rows, cols = TYPES[type]?.cols) {
  if (
    !Number.isInteger(rows) ||
    !Number.isInteger(cols) ||
    rows < 2 ||
    cols < 2 ||
    rows > 15 ||
    cols > 15
  )
    throw Error('宽高需为 2–15 的整数。');
  return validateBoard({
    version: 1,
    type,
    rows,
    cols,
    cells: Array.from({ length: rows || 0 }, () => Array(cols || 0).fill(null)),
  });
}
export function validateBoard(input) {
  if (
    !input ||
    input.version !== 1 ||
    typeof input.type !== 'string' ||
    !Object.hasOwn(TYPES, input.type)
  )
    throw Error('题面格式不正确或题型暂不支持。');
  const { type, rows, cols } = input;
  if (
    !Number.isInteger(rows) ||
    !Number.isInteger(cols) ||
    rows < 2 ||
    cols < 2 ||
    rows > 15 ||
    cols > 15
  )
    throw Error('宽高需为 2–15 的整数。');
  if (type === 'sudoku' && (rows !== cols || ![4, 6, 9].includes(rows)))
    throw Error('标准数独仅支持 4×4、6×6 或 9×9。');
  if (
    !Array.isArray(input.cells) ||
    input.cells.length !== rows ||
    input.cells.some((r) => !Array.isArray(r) || r.length !== cols)
  )
    throw Error('题面行列数与网格不一致。');
  const max = type === 'sudoku' ? rows : type === 'nurikabe' ? rows * cols : TYPES[type].max;
  for (const row of input.cells)
    for (const v of row)
      if (
        v !== null &&
        !(type === 'akari' && v === -1) &&
        (!Number.isInteger(v) || v < TYPES[type].min || v > max)
      )
        throw Error('题面包含超出范围的数字或不支持的符号。');
  return { version: 1, type, rows, cols, cells: input.cells.map((r) => r.slice()) };
}
export function textOf(board) {
  return board.cells
    .map((row) => row.map((n) => (n === null ? '.' : n === -1 ? '#' : String(n))).join(' '))
    .join('\n');
}
export function parseText(text, board) {
  text = text.trim();
  if (!text) throw Error('请先粘贴题面。');
  if (text.length > 10000) throw Error('题面文本过长。');
  let lines = text
    .split(/\r?\n/)
    .filter((x) => x.trim())
    .map((x) => x.trim().split(/[\s,，]+/));
  if (
    board.type === 'sudoku' &&
    /^[0-9.\s]+$/.test(text) &&
    text.replace(/\s/g, '').length === board.rows * board.cols
  ) {
    const all = [...text.replace(/\s/g, '')];
    lines = Array.from({ length: board.rows }, (_, i) =>
      all.slice(i * board.cols, (i + 1) * board.cols),
    );
  }
  if (lines.length !== board.rows || lines.some((r) => r.length !== board.cols))
    throw Error(`需要 ${board.rows} 行、每行 ${board.cols} 格；多位数字用空格分隔，空格写 .。`);
  const cells = lines.map((r) =>
    r.map((t) => {
      if (t === '.' || t === '_' || (board.type === 'sudoku' && t === '0')) return null;
      if (t === '#') return -1;
      if (!/^\d{1,3}$/.test(t)) throw Error('只接受数字、. 空格标记和照明的 # 黑格。');
      return Number(t);
    }),
  );
  return validateBoard({ ...board, cells });
}
export function encodedBoard(board) {
  const b = validateBoard(board);
  return Int32Array.from([
    TYPES[b.type].code,
    b.rows,
    b.cols,
    ...b.cells.flat().map((v) => (v === null ? -2 : v)),
  ]);
}
export function resultText(board, result) {
  if (!result || result.status === 'unsatisfiable') throw Error('暂无可导出的求解结果。');
  if (board.type === 'slitherlink')
    return (
      '横边（1 连线 / 0 不连 / ? 未定）\n' +
      result.horizontal
        .map((r) => r.map((v) => (v === null ? '?' : v ? 1 : 0)).join(' '))
        .join('\n') +
      '\n\n竖边\n' +
      result.vertical.map((r) => r.map((v) => (v === null ? '?' : v ? 1 : 0)).join(' ')).join('\n')
    );
  return result.cells
    .map((r, y) =>
      r
        .map((v, x) =>
          board.type === 'sudoku'
            ? (v ?? '?')
            : board.type === 'akari' && board.cells[y][x] !== null
              ? board.cells[y][x] === -1
                ? '#'
                : String(board.cells[y][x])
              : v === null
                ? '?'
                : board.type === 'nurikabe'
                  ? v
                    ? '#'
                    : '.'
                  : v
                    ? '●'
                    : '·',
        )
        .join(' '),
    )
    .join('\n');
}
