import { proj4, mgrs, geohash } from '../vendor/round2/geo.js';
export { coordinate, dms, distanceBearing, timeValue, formatTime } from './coordinate-values.js';
function projection(zone, south) {
  if (!Number.isInteger(zone) || zone < 1 || zone > 60) throw Error('UTM 带号需为 1–60。');
  return `+proj=utm +zone=${zone} ${south ? '+south ' : ''}+datum=WGS84 +units=m +no_defs`;
}
export function convertPoint(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180)
    throw Error('坐标超出有效范围。');
  let zone = Math.min(60, Math.floor((lon + 180) / 6) + 1);
  if (lat >= 56 && lat < 64 && lon >= 3 && lon < 12) zone = 32;
  if (lat >= 72 && lat < 84 && lon >= 0 && lon < 42)
    zone = lon < 9 ? 31 : lon < 21 ? 33 : lon < 33 ? 35 : 37;
  const utm =
    lat >= -80 && lat <= 84 ? proj4('EPSG:4326', projection(zone, lat < 0), [lon, lat]) : null;
  const grid = utm ? mgrs.forward([lon, lat], 5) : null;
  return {
    lat,
    lon,
    zone,
    hemisphere: lat < 0 ? 'S' : 'N',
    utm,
    mgrs: grid,
    geohash: geohash.encode(lat, lon, 10),
  };
}
export function reversePoint(format, text) {
  if (format === 'mgrs') {
    const normalized = text.toUpperCase().replace(/\s/g, '');
    if (!/^\d{1,2}[C-HJ-NP-X][A-HJ-NP-Z]{2}(?:\d{2}){0,5}$/.test(normalized))
      throw Error('MGRS 写法如 50SMK1234567890，数字需成对。');
    const [lon, lat] = mgrs.toPoint(normalized);
    return convertPoint(lat, lon);
  }
  if (format === 'geohash') {
    if (!/^[0-9bcdefghjkmnpqrstuvwxyz]{1,12}$/i.test(text))
      throw Error('Geohash 需为 1–12 位有效字符。');
    const result = geohash.decode(text.toLowerCase());
    return convertPoint(result.latitude, result.longitude);
  }
  const m = text
    .trim()
    .toUpperCase()
    .match(/^(\d{1,2})\s*([NS])\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)$/);
  if (!m) throw Error('UTM 写法为：带号 半球 东距 北距，例如 50 N 448000 4417000。');
  const e = +m[3],
    n = +m[4];
  if (e < 100000 || e > 900000 || n < 0 || n > 10000000)
    throw Error('UTM 东距或北距超出通常范围。');
  const [lon, lat] = proj4(projection(+m[1], m[2] === 'S'), 'EPSG:4326', [e, n]);
  if (lat < -80 || lat > 84) throw Error('此坐标超出 UTM 适用纬度。');
  return convertPoint(lat, lon);
}
