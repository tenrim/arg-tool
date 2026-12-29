// The inspector and CyberChef's CSV operation share the same field boundaries.
// Like Utils.parseCSV in 11b86fec, delimiter arguments describe sets of
// characters. Ignore physically blank lines, but retain "" and every empty cell.
export function checkCsvDelimiters(cells, lines, writing = false) {
  if (
    !cells ||
    !lines ||
    Array.from(cells).some((c) => lines.includes(c)) ||
    (cells + lines).includes('"')
  )
    throw Error('CSV 分列与分行符不能为空、重叠或使用双引号。');
  // The reader accepts a set of alternatives, the writer emits a single
  // boundary. A CRLF pair is treated as one physical line break by both.
  if (
    writing &&
    (Array.from(cells).length !== 1 || (lines !== '\r\n' && Array.from(lines).length !== 1))
  )
    throw Error('导出 CSV 请使用单个分列符和单个分行符。分行也可使用 CRLF。');
}

export function csvRows(input, cells = ',', lines = '\r\n') {
  checkCsvDelimiters(cells, lines);
  const text = input.replace(/^\uFEFF/, '');
  const rows = [];
  let row = [],
    start = 0,
    quoted = false,
    closed = false,
    value = '';
  function finish(end, width = 1) {
    row.push(closed ? value : text.slice(start, end));
    start = end + width;
    closed = false;
    value = '';
  }
  for (let i = 0, width; i < text.length; i += width) {
    width = text.codePointAt(i) > 0xffff ? 2 : 1;
    const c = width === 1 ? text[i] : text.slice(i, i + width);
    if (quoted) {
      if (c !== '"') continue;
      value += text.slice(start, i);
      if (text[i + 1] === '"') {
        value += '"';
        start = ++i + 1;
        continue;
      }
      quoted = false;
      closed = true;
    } else if (cells.includes(c)) finish(i, width);
    else if (lines.includes(c)) {
      if (row.length || i !== start || closed) {
        finish(i);
        rows.push(row);
        row = [];
      }
      if (c === '\r' && lines.includes('\n') && text[i + 1] === '\n') i++;
      start = i + width;
    } else if (c === '"' && i === start && !closed) {
      start = i + 1;
      quoted = true;
    } else if (c === '"' || closed) {
      throw Error('CSV 第 ' + (rows.length + 1) + ' 条记录的双引号位置不正确。');
    }
  }
  if (quoted) throw Error('CSV 第 ' + (rows.length + 1) + ' 条记录的双引号未闭合。');
  if (row.length || start !== text.length || closed) {
    finish(text.length);
    rows.push(row);
  }
  return rows;
}

export function csvToJson(input, [cells, lines, format]) {
  const rows = csvRows(input, cells, lines);
  if (format !== 'Array of dictionaries' || !rows.length) return rows;
  const [columns, ...records] = rows;
  if (new Set(columns).size !== columns.length)
    throw Error('CSV 表头有重名列。请修改列名，或选择数组格式保留全部字段。');
  return records.map((row, index) => {
    if (row.length !== columns.length)
      throw Error(
        'CSV 第 ' +
          (index + 2) +
          ' 条记录有 ' +
          row.length +
          ' 列，表头有 ' +
          columns.length +
          ' 列。请核对分隔符，或选择数组格式。',
      );
    return Object.fromEntries(columns.map((key, i) => [key, row[i]]));
  });
}

// Express decimal cells on one common power-of-ten scale. Never coerce an
// identifier through a binary float, even when computing a mean near zero.
function decimal(units, scale) {
  const digits = (units < 0n ? -units : units).toString().padStart(scale + 1, '0');
  return (
    (units < 0n ? '-' : '') +
    (scale ? (digits.slice(0, -scale) + '.' + digits.slice(-scale)).replace(/\.?0+$/, '') : digits)
  );
}
function mean(total, count, scale) {
  let a = total < 0n ? -total : total,
    b = BigInt(count) * 10n ** BigInt(scale);
  const divisor = b;
  while (b) [a, b] = [b, a % b];
  let denominator = divisor / a,
    numerator = total / a;
  scale = 0;
  for (const prime of [2n, 5n]) {
    while (denominator % prime === 0n) {
      denominator /= prime;
      numerator *= 10n / prime;
      scale++;
    }
  }
  if (denominator === 1n) return decimal(numerator, scale);
  return total / a + '/' + divisor / a;
}

// Keep the original cell for export. Both the ordering and the statistics must
// interpret the same decimal syntax, including exponents and leading zeros.
function decimalCell(original) {
  const m = /^([+-]?)(\d+\.?\d*|\.\d+)(?:[eE]([+-]?\d+))?$/.exec(original.trim());
  if (!m) return null;
  const [whole, fraction = ''] = m[2].split('.');
  const exponent = Number(m[3] || 0) - fraction.length;
  if (Math.abs(exponent) > 2048 || m[2].length > 4096) return { overflow: true };
  const digits = (whole + fraction).replace(/^0+/, '');
  return { digits, sign: !digits ? 0 : m[1] === '-' ? -1 : 1, exponent };
}

function compareDecimal(a, b) {
  if (a.sign !== b.sign) return a.sign - b.sign;
  // At equal magnitude the digits compare lexically once trailing zeros
  // are stripped. Avoid a column-sized allocation of zero-padded numbers.
  return (
    a.sign * (a.magnitude - b.magnitude || (a.digits < b.digits ? -1 : a.digits > b.digits ? 1 : 0))
  );
}

export function sortCsvRows(rows, column, order) {
  const keys = new Map();
  let numeric = true;
  for (const row of rows) {
    const value = row[column] ?? '';
    if (!value.trim() || keys.has(value)) continue;
    const n = decimalCell(value);
    if (!n || n.overflow) {
      numeric = false;
      break;
    }
    keys.set(value, {
      sign: n.sign,
      magnitude: n.digits.length + n.exponent,
      digits: n.digits.replace(/0+$/, ''),
    });
  }
  const compare = numeric
    ? (a, b) => compareDecimal(keys.get(a), keys.get(b))
    : new Intl.Collator('zh', { numeric: true }).compare;
  const direction = order === 'asc' ? 1 : -1;
  rows.sort((a, b) => {
    const x = a[column] ?? '',
      y = b[column] ?? '';
    if (!x.trim() || !y.trim()) return Number(!x.trim()) - Number(!y.trim());
    return direction * compare(x, y);
  });
  return numeric ? '数值排序' : '文本自然排序';
}

export function csvStatistics(values) {
  let scale = 0,
    count = 0,
    total = 0n,
    min,
    max;
  for (const original of values) {
    const cell = decimalCell(original);
    if (!cell) continue;
    if (cell.overflow) return '，数值位数超出精确统计范围，未计算此列极值与均值';
    const { digits, sign, exponent } = cell;
    if (-exponent > scale) {
      const factor = 10n ** BigInt(-exponent - scale);
      total *= factor;
      if (count) {
        min *= factor;
        max *= factor;
      }
      scale = -exponent;
    }
    const n = BigInt(sign) * BigInt(digits || '0') * 10n ** BigInt(exponent + scale);
    total += n;
    if (!count || n < min) min = n;
    if (!count || n > max) max = n;
    count++;
  }
  if (!count) return '';
  return (
    '，数值 ' +
    count +
    '，最小 ' +
    decimal(min, scale) +
    '，最大 ' +
    decimal(max, scale) +
    '，均值 ' +
    mean(total, count, scale)
  );
}
