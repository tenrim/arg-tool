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
  const decimal = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:E[+-]?\d+)?)\s*°?$/.exec(body);
  const parts =
    decimal ||
    body.match(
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
    s = (ticks % 60000) / 1000,
    negative = value < 0 || Object.is(value, -0);
  return `${d}°${m}′${s.toFixed(3)}″${latitude ? (negative ? 'S' : 'N') : negative ? 'W' : 'E'}`;
}
export function distanceBearing(lat1, lon1, lat2, lon2, radius = 6371.0088) {
  for (const [lat, lon] of [
    [lat1, lon1],
    [lat2, lon2],
  ])
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180)
      throw Error('经纬度超出范围。');
  const rad = Math.PI / 180,
    a = lat1 * rad,
    b = lat2 * rad,
    delta = lon2 - lon1,
    longitude = Math.abs(delta) > 180 ? delta - Math.sign(delta) * 360 : delta;
  const undefinedDirection =
    (lat1 === lat2 && longitude === 0) ||
    (lat1 === -lat2 && Math.abs(longitude) === 180) ||
    Math.abs(lat1) === 90 ||
    Math.abs(lat2) === 90;

  // Project the destination onto the start's local east/north axes. Measure
  // from the nearer meridian (0° or 180°) to retain very small separations
  // at either end of the great circle without subtracting nearly equal cosines.
  const opposite = Math.abs(longitude) > 90,
    residual = (opposite ? 180 - Math.abs(longitude) : Math.abs(longitude)) * rad,
    sinLon = Math.sign(longitude) * Math.sin(residual),
    correction = (opposite ? -2 : 2) * Math.sin(residual / 2) ** 2,
    east = sinLon * Math.cos(b),
    north =
      Math.sin((opposite ? lat2 + lat1 : lat2 - lat1) * rad) +
      Math.sin(a) * Math.cos(b) * correction,
    reverseNorth =
      Math.sin((opposite ? lat1 + lat2 : lat1 - lat2) * rad) +
      Math.sin(b) * Math.cos(a) * correction,
    dot = Math.sin(a) * Math.sin(b) + Math.cos(a) * Math.cos(b) * Math.cos(longitude * rad),
    distance = radius * Math.atan2(Math.hypot(east, north), dot),
    bearing = (Math.atan2(east, north) / rad + 360) % 360,
    reverseBearing = (Math.atan2(-sinLon * Math.cos(a), reverseNorth) / rad + 360) % 360;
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
    const fields =
      /^(\d{4}|[+-]\d{6})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/i.exec(
        text,
      );
    if (!fields || fields[1] === '-000000')
      throw Error('ISO 时间必须带时区，例如 2026-10-08T12:00:00+08:00。');
    const [, year, month, day, hour, minute, second] = fields.map(Number);
    // Reduce the proleptic Gregorian year into one complete leap-year
    // cycle, including years at the two limits of Date's supported range.
    const end = new Date(Date.UTC(2000 + (year % 400), month, 0));
    if (
      month < 1 ||
      month > 12 ||
      day < 1 ||
      day > end.getUTCDate() ||
      hour > 23 ||
      minute > 59 ||
      second > 59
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
      era: 'short',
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
