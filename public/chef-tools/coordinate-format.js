import { coordinate, distanceBearing } from '../round2/coordinate-values.js';

const dd = 'Decimal Degrees';
const ddm = 'Degrees Decimal Minutes';
const dms = 'Degrees Minutes Seconds';
const formats = [dd, ddm, dms];
const delimiters = { Space: ' ', '\\n': '\n', Comma: ',', 'Semi-colon': ';', Colon: ':' };
const order = '请按纬度、经度的顺序输入。纬度范围为 -90° 至 90°，经度范围为 -180° 至 180°。';

// Locate the latitude/longitude boundary before looking at any signs.
// In particular, an E inside an exponent is not a hemisphere separator.
function splitFields(text, delimiter) {
  const separator = delimiter === 'Auto' ? /[,;:\n]/.exec(text)?.[0] : delimiters[delimiter];
  if (separator) {
    const fields = text.split(separator);
    // The pinned operation includes a trailing delimiter in its own output.
    if (fields.at(-1) === '') fields.pop();
    if (fields.length > 2 || fields.some((s) => !s.trim())) throw Error(order);
    return fields;
  }
  if (delimiter === 'Direction Following' || delimiter === 'Auto') {
    const end = text.search(/[NS]/i);
    if (end > 0 && end < text.length - 1) return [text.slice(0, end + 1), text.slice(end + 1)];
  }
  if (delimiter === 'Direction Preceding' || delimiter === 'Auto') {
    if (/^[NS]/i.test(text)) {
      const spaced = /\s[EW](?=\s*[+.-]?\d)/i.exec(text);
      const start = spaced ? spaced.index + 1 : text.search(/[EW](?=\s*[+.-]?\d)/i);
      if (start > 0) return [text.slice(0, start), text.slice(start)];
    }
  }
  return [text];
}

function angle(field, index, format, single = false) {
  const text = field.trim().toUpperCase().replaceAll('´', '′').replaceAll('˝', '″');
  const before = /^[NSEW]/.exec(text)?.[0];
  const after = /[NSEW]$/.exec(text)?.[0];
  if (before && after) throw Error('每个坐标只能写一次方位。');
  const direction = before || after || '';
  const body = text.slice(before ? 1 : 0, after ? -1 : undefined).trim();
  const latitude = index === 0 && !(single && /[EW]/.test(direction));
  const parts = body
    .replace(/[°′″'"]/g, ' ')
    .trim()
    .split(/\s+/);
  if (format !== 'Auto' && parts.length !== formats.indexOf(format) + 1)
    throw Error('坐标与所选输入格式不符，请核对度、分、秒。');
  let value;
  try {
    value = coordinate(body + direction, latitude);
  } catch (error) {
    throw Error('请按纬度、经度的顺序输入。' + error.message);
  }
  return { value, latitude };
}

export function haversine(input) {
  const fields = input.trim().split(/,|\r?\n|;/);
  if (fields.length !== 4) throw Error('请输入纬度1、经度1、纬度2、经度2，用逗号隔开。');
  const point = fields.map((field, i) => angle(field, i % 2, dd).value);
  // Reuse the stable spherical angle for nearby and antipodal points,
  // retaining CyberChef's radius in metres, not the native radius in km.
  const { distance } = distanceBearing(...point, 6371000);
  if (!Number.isFinite(distance)) throw Error(order);
  return distance;
}

function display({ value, latitude }, format, mode, precision) {
  const negative = value < 0 || Object.is(value, -0);
  const dir = latitude ? (negative ? 'S' : 'N') : negative ? 'W' : 'E';
  const perDegree = format === dd ? 1 : format === ddm ? 60 : 3600;
  // Round total seconds/minutes first. Split only the integer part, so
  // neither a 60th second nor a 60th minute survives a carry.
  const total = (Math.abs(value) * perDegree).toFixed(Math.min(100, precision));
  const [whole, fraction = ''] = total.split('.');
  const degrees = Math.floor(Number(whole) / perDegree);
  const last = Number((format === dd ? whole : Number(whole) % 60) + '.' + fraction);
  let text = last + '°';
  if (format === ddm) text = degrees + '° ' + last + "'";
  if (format === dms)
    text = degrees + '° ' + (Math.floor(Number(whole) / 60) % 60) + "' " + last + '"';
  if (mode === 'Before') return dir + ' ' + text;
  if (mode === 'After') return text + ' ' + dir;
  return (negative ? '-' : '') + text;
}

function gridInput(text, format) {
  if (format !== 'Auto') return !formats.includes(format);
  // Retain upstream detection and geodesy for Geohash, UTM, OSNG and MGRS.
  const raw = text.replace(/[,;:]$/, '').trim();
  if (/^[NS].*[EW]\s*[+.-]?\d|^\d+[NS]\s*\d+[EW]$/i.test(raw)) return false;
  if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?[NSEW]?$/i.test(raw)) return false;
  return /^(?:\d{1,2}\s?[C-HJ-NP-X]\s?(?:[A-Z]{2}\s?)?[\d.\s]+|[A-Z]{2}\s+[\d\s]+|[0-9BCDEFGHJKMNPQRSTUVWXYZ]+)$/i.test(
    raw,
  );
}

export function convertCoordinates(input, args, original) {
  const [format, separator, target, outputSeparator, mode, precision] = args;
  let text = input.trim();
  if (!text) return original(input, args);
  if (!Number.isInteger(precision)) throw Error('坐标精度必须是整数。');
  let fields;
  if (gridInput(text, format)) {
    const delimiter = separator === 'Auto' && !/[,;:\n]/.test(text) ? 'Comma' : separator;
    if (!formats.includes(target)) return original(input, [format, delimiter, ...args.slice(2)]);
    // Let the unmodified grid algorithms decode to signed decimal degrees.
    // Share the same range checks and carry handling as angular input.
    text = original(input, [format, delimiter, dd, 'Comma', 'None', 14]);
    fields = splitFields(text, 'Comma').map((field, i) => angle(field, i, dd));
  } else {
    const parts = splitFields(text, separator);
    fields = parts.map((field, i) => angle(field, i, format, parts.length === 1));
  }
  if (!formats.includes(target)) {
    // The original grid encoder expects plain decimals and would strip e/E.
    const pair = fields.map(({ value }) => value.toFixed(20)).join(',');
    return original(pair, [dd, 'Comma', ...args.slice(2)]);
  }
  const end = delimiters[outputSeparator];
  return fields.map((field) => display(field, target, mode, Math.max(0, precision)) + end).join('');
}
