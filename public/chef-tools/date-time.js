// Keep the pinned Moment parser, its timezone data and its custom formats.
// Probe with our own numeric output format so a user's literal output (even
// "[Invalid format.]") can never be mistaken for a failed parse.
const utc = 'UTC';
const milliseconds = 'Milliseconds (ms)';
const precision = new Map([
  ['Microseconds (μs)', 6],
  ['Nanoseconds (ns)', 9],
]);

function validTimestamp(output) {
  if (/^(?:NaN|Invalid date|[-+]?Infinity)\b/i.test(output))
    throw Error('日期或时间戳无效，请检查年月日、时间和所选单位。');
  return output;
}

export function toUnix(input, args, original) {
  const places = precision.get(args[0]);
  if (!places) return validTimestamp(original(input, args));
  // Moment stores milliseconds. Parse the whole second, including any
  // timezone offset, and retain the original decimal digits as integers.
  const fraction = /(?:^|[Tt ])\d\d:?\d\d:?\d\d[.,](\d+)(?=\s*(?:Z|[+-]\d\d(?::?\d\d)?)?\s*$)/i;
  const digits = fraction.exec(input)?.[1] || '';
  if (/[1-9]/.test(digits.slice(places)))
    throw Error('小数秒超过所选时间戳单位的精度，无法无损表示。');
  const whole = digits
    ? input.replace(fraction, (text) => text.slice(0, -digits.length) + '000')
    : input;
  const result = validTimestamp(original(whole, [milliseconds, ...args.slice(1)]));
  const [, value, suffix] = /^(-?\d+)(.*)$/.exec(result);
  const millis = BigInt(value) * 10n ** BigInt(places - 3);
  const part = BigInt(digits.slice(0, places).padEnd(places, '0'));
  return String(millis + part) + suffix;
}

// The encoder can append a human-readable UTC date. Accept that one
// annotation, never an arbitrary suffix or a second timestamp.
const unixInput =
  /^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)(?: \(((?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d{1,2} [a-zA-Z]+ -?\d{4,6} \d\d:\d\d:\d\d UTC)\))?$/;

// Locate the display interval in decimal before converting to Number. A
// floating-point conversion can round the last nanosecond into the next
// second, and truncating a negative fraction can advance it past the epoch.
function displayTicks(text, drop) {
  const [mantissa, exponent = '0'] = text.replace(/^[+-]/, '').split(/[eE]/);
  const [whole, fraction = ''] = mantissa.split('.');
  const digits = whole + fraction;
  const start = digits.search(/[1-9]/);
  if (start === -1) return '0';
  const end = whole.length + Number(exponent) - drop;
  const negative = text.startsWith('-');
  if (end <= start) return negative ? '-1' : '0';
  // Native dates fit within 16 decimal digits of milliseconds. Never
  // expand an unbounded exponent into a string or a large integer.
  if (end - start > 16) throw Error('日期或时间戳无效，请核对时间戳范围。');
  const count = BigInt(digits.slice(start, end).padEnd(end - start, '0'));
  if (!negative) return String(count);
  return String(-count - (/[1-9]/.test(digits.slice(end)) ? 1n : 0n));
}

export function fromUnix(input, args, original) {
  const match = unixInput.exec(input.trim());
  if (!match || !Number.isFinite(Number(match[1])))
    throw Error('日期或时间戳无效，请输入一个完整数字，不要加千位分隔符或其他文字。');
  const places = precision.get(args[0]);
  const value = displayTicks(match[1], places ? places - 3 : 0);
  const output = validTimestamp(original(value, places ? [milliseconds] : args));
  if (match[2] && output.replace(/\.\d{3} UTC$/, ' UTC') !== match[2])
    throw Error('时间戳与括号中的 UTC 日期不一致，请核对单位和日期。');
  return output;
}

function absoluteTime(parse) {
  // Ask the parser whether changing the assumed zone changes the instant.
  // Offsets (in any field) and epoch tokens override both fixed zones.
  return parse(utc, 'x') === parse('Etc/GMT+1', 'x');
}

export function dateTime(name, translate, input, args, original) {
  if (!input.trim()) return original(input, args);
  const delta = name === 'DateTime Delta';
  const format = args[1];
  const zone = delta ? utc : args[2];
  const parse = (tz, display) => translate(input, [args[0], format, tz, display, tz]);
  const stamp = parse(zone, 'x');
  if (!/^-?\d+$/.test(stamp)) throw Error('日期或时间无效，请核对年月日、时间和输入格式。');
  if (zone !== utc) {
    // Without an explicit offset, interpreting the same fields in UTC
    // preserves the intended wall clock. A gap shifts it in the local zone.
    const clock = 'YYYYYY-MM-DD HH:mm:ss.SSS';
    if (parse(utc, clock) !== parse(zone, clock) && !absoluteTime(parse))
      throw Error('该时区不存在这个当地时间，请核对夏令时切换或提供明确的 UTC 偏移。');
  }
  if (!delta) return original(input, args);
  const [days, hours, minutes, seconds] = args.slice(3).map(Number);
  // This operation always uses UTC. Accumulate one duration at the
  // parser's millisecond precision, avoiding rounded calendar days and
  // truncation of intermediate fractions (e.g. 0.29 days from the epoch).
  const change = days * 86400000 + hours * 3600000 + minutes * 60000 + seconds * 1000;
  const end = Number(stamp) + (args[2] === 'Add' ? 1 : -1) * Math.round(change);
  if (!Number.isFinite(end) || Math.abs(end) > 8640000000000000)
    throw Error('日期时间加减超出支持范围。');
  return translate(String(end), [args[0], 'x', utc, format, utc]);
}
