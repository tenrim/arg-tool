export function coordinate(value, latitude) {
  const max = latitude ? 90 : 180,
    s = String(value).trim().toUpperCase();
  if (!s) throw Error('请填写经纬度。');
  // Read the hemisphere before the DMS grammar: a trailing S is south, not
  // an optional seconds marker that can silently turn south into north.
  const hemisphere = s.match(/[NSEW]$/)?.[0],
    body = hemisphere ? s.slice(0, -1).trim() : s;
  if (hemisphere && !(latitude ? 'NS' : 'EW').includes(hemisphere))
    throw Error('纬度用 N / S，经度用 E / W。');
  const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(body);
  const parts = decimal
    ? [body, body]
    : body.match(
        /^([+-]?\d+(?:\.\d+)?)\s*(?:°|D|\s)\s*(?:(\d+(?:\.\d+)?)\s*["″S]|(\d+(?:\.\d+)?)(?:(?:\s*['′M]|\s)\s*(?:(\d+(?:\.\d+)?)\s*["″S]?)?)?)?$/,
      );
  if (!parts) throw Error('坐标写法如 39.9 或 39°54′0″N。');
  const negative = parts[1].startsWith('-'),
    degrees = Number(parts[1]),
    minutes = Number(parts[3] || 0),
    seconds = Number(parts[2] || parts[4] || 0);
  if (minutes >= 60 || seconds >= 60) throw Error('分和秒需在 0–60 之间。');
  if (hemisphere && negative) throw Error('请使用方向字母或负号之一，避免歧义。');
  const sign = hemisphere ? ('SW'.includes(hemisphere) ? -1 : 1) : negative ? -1 : 1;
  const number = (Math.abs(degrees) + minutes / 60 + seconds / 3600) * sign;
  if (!Number.isFinite(number) || Math.abs(number) > max)
    throw Error(latitude ? '纬度范围为 -90–90。' : '经度范围为 -180–180。');
  return number;
}
export function dms(value, latitude) {
  const ticks = Math.round(Math.abs(value) * 3600 * 1000),
    d = Math.floor(ticks / 3600000),
    m = Math.floor((ticks % 3600000) / 60000),
    s = (ticks % 60000) / 1000;
  return `${d}°${m}′${s.toFixed(3)}″${latitude ? (value < 0 ? 'S' : 'N') : value < 0 ? 'W' : 'E'}`;
}
export function distanceBearing(lat1, lon1, lat2, lon2) {
  for (const [lat, lon] of [
    [lat1, lon1],
    [lat2, lon2],
  ])
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180)
      throw Error('经纬度超出范围。');
  const rad = Math.PI / 180,
    a = lat1 * rad,
    b = lat2 * rad,
    dlat = (lat2 - lat1) * rad,
    dlon = (lon2 - lon1) * rad;
  const h = Math.min(
      1,
      Math.max(0, Math.sin(dlat / 2) ** 2 + Math.cos(a) * Math.cos(b) * Math.sin(dlon / 2) ** 2),
    ),
    distance = 6371.0088 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  const undefinedDirection =
    distance < 1e-8 || Math.abs(h - 1) < 1e-14 || Math.abs(lat1) === 90 || Math.abs(lat2) === 90;
  const bearing =
    (Math.atan2(
      Math.sin(dlon) * Math.cos(b),
      Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(dlon),
    ) /
      rad +
      360) %
    360;
  const reverseBearing =
    (Math.atan2(
      -Math.sin(dlon) * Math.cos(a),
      Math.cos(b) * Math.sin(a) - Math.sin(b) * Math.cos(a) * Math.cos(dlon),
    ) /
      rad +
      360) %
    360;
  return {
    distance,
    bearing: undefinedDirection ? null : bearing,
    reverseBearing: undefinedDirection ? null : reverseBearing,
    finalBearing: undefinedDirection ? null : (reverseBearing + 180) % 360,
  };
}
export function timeValue(kind, text) {
  text = text.trim();
  if (!text) throw Error('请填写时间。');
  let ms;
  if (kind === 'iso') {
    if (
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/i.test(text)
    )
      throw Error('ISO 时间必须带时区，例如 2026-10-08T12:00:00+08:00。');
    const [year, month, day] = text.slice(0, 10).split('-').map(Number),
      date = new Date(0);
    date.setUTCFullYear(year, month, 0);
    if (
      month < 1 ||
      month > 12 ||
      day < 1 ||
      day > date.getUTCDate() ||
      +text.slice(11, 13) > 23 ||
      +text.slice(14, 16) > 59 ||
      Number(text.slice(17, 19) || 0) > 59
    )
      throw Error('日期或时间不存在。');
    ms = Date.parse(text);
  } else {
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) throw Error('请输入有效数字。');
    const n = Number(text);
    ms =
      kind === 'seconds'
        ? n * 1000
        : kind === 'milliseconds'
          ? n
          : kind === 'jd'
            ? (n - 2440587.5) * 86400000
            : kind === 'mjd'
              ? (n - 40587) * 86400000
              : NaN;
  }
  if (!Number.isFinite(ms) || Math.abs(ms) > 8640000000000000)
    throw Error('时间超出浏览器支持范围。');
  return Math.round(ms);
}
export function formatTime(ms, timezone) {
  const d = new Date(ms),
    local = new Intl.DateTimeFormat('zh-CN', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      fractionalSecondDigits: 3,
      hourCycle: 'h23',
      timeZoneName: 'longOffset',
    }).format(d);
  return {
    iso: d.toISOString(),
    seconds: ms / 1000,
    milliseconds: ms,
    jd: ms / 86400000 + 2440587.5,
    mjd: ms / 86400000 + 40587,
    local,
  };
}
