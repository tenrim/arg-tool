// Precision-sensitive conversions run before CyberChef asks DishJSON for a
// Number. Keep numeric lexemes through sorting, formatting and CSV projection.
import { checkCsvDelimiters, csvToJson } from './csv-table.js';

const precisionError = () =>
  Error('数字超出此格式能够精确转换的范围。请把长编号或高精度数值写成带引号的字符串后再转换。');
function validateNumber(n) {
  if (!Number.isFinite(n) || (Number.isInteger(n) && !Number.isSafeInteger(n)))
    throw precisionError();
}

function decimalKey(raw) {
  const [coefficient, power = '0'] = raw.toLowerCase().split('e');
  const [whole, fraction = ''] = coefficient.replace(/^[+-]/, '').split('.');
  const digits = (whole + fraction).replace(/^0+/, '');
  if (!digits) return '0';
  const compact = digits.replace(/0+$/, '');
  return (
    (raw.startsWith('-') ? '-' : '') +
    compact +
    'e' +
    (Number(power) - fraction.length + digits.length - compact.length)
  );
}

export function parseJson(input, exact = true, expectedKeys) {
  let keyCount = 0,
    missingSource = false;
  const parsed = JSON.parse(input, (_key, value, context) => {
    if (typeof value === 'number') {
      if (exact && context?.source && typeof JSON.rawJSON === 'function')
        return JSON.rawJSON(context.source);
      validateNumber(value);
      if (!context?.source) missingSource = true;
      if (context?.source && decimalKey(context.source) !== decimalKey(String(value)))
        throw precisionError();
    } else if (value && typeof value === 'object' && !Array.isArray(value))
      keyCount += Object.keys(value).length;
    return value;
  });
  // JSON.parse retains only the final occurrence of a duplicate member name.
  // Count actual quoted keys (not quotes inside strings) before accepting it.
  let keys = 0;
  const tokens = missingSource
    ? /"(?:[^"\\]|\\.)*"(\s*:)?|-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi
    : /"(?:[^"\\]|\\.)*"(\s*:)?/g;
  for (const m of input.matchAll(tokens)) {
    if (m[1]) keys++;
    // Older engines cannot supply the reviver with source text. Check the
    // validated numeric tokens outside strings before re-serializing.
    if (missingSource && m[0][0] !== '"' && decimalKey(m[0]) !== decimalKey(String(Number(m[0]))))
      throw precisionError();
  }
  if (keys !== keyCount || (expectedKeys !== undefined && keyCount !== expectedKeys))
    throw Error('JSON 对象中存在重复字段名，请先区分重名字段，以免覆盖。');
  return parsed;
}
const record = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value) && !JSON.isRawJSON?.(value);
function sortKeys(_key, value) {
  return record(value)
    ? Object.fromEntries(
        Object.keys(value)
          .sort()
          .map((key) => [key, value[key]]),
      )
    : value;
}

export function jsonLayout(input, args, original) {
  if (!input) return '';
  let parsed;
  try {
    parsed = parseJson(input);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    // Keep the engine's JSON5 support. Its parser does not expose the numeric
    // tokens, so refuse lossy conversions instead of returning rounded values.
    if (!args.length) throw error;
    // Every colon outside a string or comment is exactly one member in
    // valid JSON5. Compare with the keys retained by the actual parser,
    // including escaped identifiers, quoted aliases and nested objects.
    const extended = input.replace(
      /"(?:[^"\\]|\\[\s\S])*"|'(?:[^'\\]|\\[\s\S])*'|\/\/[^\r\n\u2028\u2029]*|\/\*[\s\S]*?\*\//g,
      ' ',
    );
    const values = extended.replace(
      /([,{])\s*(?:[$_\p{ID_Start}]|\\u[\da-f]{4})(?:[$\p{ID_Continue}]|\\u[\da-f]{4})*(?=\s*:)/giu,
      '$1',
    );
    if (/\b(?:NaN|Infinity)\b/.test(values)) throw precisionError();
    for (const m of values.matchAll(/0x[\da-f]+|(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi)) {
      validateNumber(Number(m[0]));
      if (!/^0x/i.test(m[0]) && decimalKey(m[0]) !== decimalKey(String(Number(m[0]))))
        throw precisionError();
    }
    // Avoid sorting the lossy intermediate object in the upstream formatter.
    const formatted = original(input, ['', false]);
    let members = 0;
    for (const c of extended) if (c === ':') members++;
    parsed = parseJson(formatted, true, members);
  }
  const [indent, sort] = args;
  return JSON.stringify(parsed, sort ? sortKeys : undefined, indent);
}

export function jsonTable(input, args, original) {
  checkCsvDelimiters(args[0], args[1], true);
  const parsed = parseJson(input);
  const rows = Array.isArray(parsed) ? parsed : [parsed];
  if (!rows.length) return '';
  const cell = (value) => (typeof value === 'string' ? value : JSON.stringify(value));
  let table;
  if (rows.every(record)) {
    const fields = new Set();
    for (const row of rows) for (const key of Object.keys(row)) fields.add(key);
    if (!fields.size) throw Error('空对象没有可导出的字段。');
    // Bound the Cartesian expansion of sparse records before allocating rows.
    if (fields.size * rows.length > 4000000)
      throw Error('展开后的表格超过 400 万个单元格，请分批导出。');
    const header = [...fields];
    table = [
      header,
      ...rows.map((row) => header.map((key) => (Object.hasOwn(row, key) ? cell(row[key]) : ''))),
    ];
  } else if (rows.every(Array.isArray)) {
    const empty = rows.findIndex((row) => !row.length);
    if (empty !== -1)
      throw Error(
        'JSON 第 ' + (empty + 1) + ' 行是零列记录，CSV 无法保留。若需要一个空单元格，请使用 [""]。',
      );
    table = rows.map((row) => row.map(cell));
  } else if (rows.every((value) => !record(value) && !Array.isArray(value))) {
    table = rows.map((v) => [cell(v)]);
  } else throw Error('JSON 记录类型不一致，请统一为对象数组或二维数组。');
  // Keep the upstream RFC 4180 escaping. A one-field empty record must be
  // quoted, otherwise the reader cannot distinguish it from a blank line.
  const csv = table.some((row) => row.length === 1 && row[0] === '')
    ? table
        .map((row) => (row.length === 1 && row[0] === '' ? '""' + args[1] : original([row], args)))
        .join('')
    : original(table, args);
  // A leading data U+FEFF must not become a file signature. Leave cells
  // already quoted by the upstream serializer (commas, quotes, CR/LF) alone.
  const first = table[0][0];
  return first?.startsWith('\uFEFF') && csv.startsWith('\uFEFF')
    ? '"' + first + '"' + csv.slice(first.length)
    : csv;
}
export function toYaml(input, args, original) {
  return original(parseJson(input, false), args);
}

// PHPSerialize.mjs and PHPDeserialize.mjs use String.length and read(n).
// Translate the length of each whole string, including array keys, at that
// boundary. Never search for the closing quote or a new tag inside its data.
function phpStrings(text, writing, json) {
  const tag = json ? /s:(\d+):"|i:(-\d+);|[{};]/gi : /s:(\d+):"/gi;
  const encoder = new TextEncoder();
  let cursor = 0,
    key = false;
  const parts = [];
  for (let m; (m = tag.exec(text));) {
    if (json) {
      // PHPDeserialize.mjs:112–113 quotes only unsigned integer keys. Pass
      // signed keys as strings, retaining all digits without parsing a Number.
      if (key && m[2]) {
        parts.push(text.slice(cursor, m.index), 's:', String(m[2].length), ':"', m[2], '";');
        cursor = tag.lastIndex;
      }
      // PHP array keys are scalars. Opening an array starts its first key,
      // closing a nested one completes a value. Each scalar toggles the role.
      key = m[0] === '{' || m[0] === '}' || !key;
      if (!m[1]) continue;
    }
    const start = tag.lastIndex;
    const length = Number(m[1]);
    let end = start + length;
    if (!writing) {
      let remaining = length;
      end = start;
      while (remaining > 0 && end < text.length) {
        const point = text.codePointAt(end);
        remaining -= point < 128 ? 1 : point < 2048 ? 2 : point < 65536 ? 3 : 4;
        end += point > 65535 ? 2 : 1;
      }
      // Older toolbox exports used UTF-16 lengths. Accept only a matching
      // closing boundary, preferring the standard byte count when both fit.
      if (remaining || !text.startsWith('";', end)) end = start + length;
    }
    if (!text.startsWith('";', end)) throw Error('PHP 字符串声明长度与内容不一致。');
    let value = text.slice(start, end);
    if (!writing && json)
      value = value.replace(/[\\\x00-\x1f]/g, (c) => JSON.stringify(c).slice(1, -1));
    const count = writing ? encoder.encode(value).length : value.length;
    parts.push(text.slice(cursor, m.index), 's:', String(count), ':"', value, '";');
    cursor = tag.lastIndex = end + 2;
  }
  return parts.join('') + text.slice(cursor);
}

export function phpSerialize(input, args, original) {
  return new TextEncoder().encode(phpStrings(original(input, args), true, false)).buffer;
}

export function phpDeserialize(input, args, original) {
  // At top level the original operation can return a boolean, even though
  // nested values and other primitives have already been rendered as text.
  const value = original(phpStrings(input, false, args[0]), args);
  return new TextEncoder().encode(String(value)).buffer;
}

export function fromYaml(input, args, original) {
  const result = original(input, args);
  const checked = new Set(),
    reserved = new Set(),
    markers = new Set();
  function verify(value, probing = false) {
    if (typeof value === 'number') validateNumber(value);
    if (value && typeof value === 'object' && !checked.has(value)) {
      checked.add(value);
      for (const key of Object.keys(value)) {
        if (probing && markers.has(key)) throw precisionError();
        if (!probing && /^\+?\d{16}$/.test(key)) reserved.add(key.replace(/^\+/, ''));
        verify(value[key], probing);
      }
    }
  }
  verify(result);
  // YAMLToJSON.mjs:38 calls load() without exposing the source token of a
  // resolved number. Ask the same parser whether a suspect token actually
  // becomes numeric. Each marker is distinct and unsafe as a number. In a
  // mapping key only a numeric conversion strips its leading '+'. A common
  // marker would collapse different quoted keys into a duplicate. Never
  // export the probe. Ordinary input needs no second load.
  let next = Number.MAX_SAFE_INTEGER + 1;
  const probe = input.replace(
    /(?<![\w.&*])[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?(?![\w.])/gi,
    (token) => {
      if (token.length < 16 && !/e/i.test(token)) return token;
      const n = Number(token);
      if (Number.isFinite(n) && decimalKey(token) === decimalKey(String(n))) return token;
      while (reserved.has(String(next))) next += 2;
      const marker = String(next);
      next += 2;
      markers.add(marker);
      return '+' + marker;
    },
  );
  if (markers.size) verify(original(probe, args), true);
  return result;
}
export { csvToJson };
