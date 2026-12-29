import { proj4, mgrs, geohash } from '../vendor/round2/geo.js';
import { coordinate, dms, distanceBearing, timeValue, formatTime } from './coordinate-values.js';
export { coordinate, dms, distanceBearing, timeValue, formatTime };
function projection(zone, south) {
  if (!Number.isInteger(zone) || zone < 1 || zone > 60) throw Error('UTM 带号需为 1–60。');
  return `+proj=utm +zone=${zone} ${south ? '+south ' : ''}+datum=WGS84 +units=m +no_defs`;
}
// Adding the origin in mgrs 2.2.0 can round a double just below a boundary
// up to the next zone (even 61) or band. Keep the original side of that edge.
function gridAngle(value, origin, step) {
  const boundary = Math.floor((value + origin) / step) * step - origin;
  return value < boundary ? boundary - 1e-12 : value;
}
// Our UTM coverage includes the northern boundary. mgrs 2.2.0 excludes that
// exact latitude from the Svalbard zone exceptions, though it still uses band X.
function gridCode(lat, lon, digits) {
  return mgrs.forward(
    [gridAngle(lon, 180, 6), Math.min(gridAngle(lat, 80, 8), 84 - 1e-12)],
    digits,
  );
}
function gridBounds(zone, band) {
  const south = 'CDEFGHJKLMNPQRSTUVWX'.indexOf(band) * 8 - 80;
  const north = band === 'X' ? 84 : south + 8;
  let west = (zone - 1) * 6 - 180;
  let east = west + 6;
  if (band === 'V' && zone === 31) east = 3;
  if (band === 'V' && zone === 32) west = 3;
  if (band === 'X' && zone >= 31 && zone <= 37) {
    if (zone % 2 === 0) throw Error('MGRS X 纬带没有这个分区。');
    west = Math.max(0, west - 3);
    east = Math.min(42, east + 3);
  }
  return { south, north, west, east };
}
function decodeGrid(text) {
  const normalized = text.toUpperCase().replace(/\s/g, '');
  const parts = /^(\d{1,2})([C-HJ-NP-X])([A-HJ-NP-Z])([A-HJ-NP-V])((?:\d{2}){0,5})$/.exec(
    normalized,
  );
  if (!parts) throw Error('MGRS 写法如 15SWC8081751205，数字需成对。');
  const zone = +parts[1],
    band = parts[2],
    precision = parts[5].length / 2;
  if (zone < 1 || zone > 60) throw Error('MGRS 带号需为 1–60。');
  if (!['ABCDEFGH', 'JKLMNPQR', 'STUVWXYZ'][(zone - 1) % 3].includes(parts[3]))
    throw Error('MGRS 方格列字母与带号不匹配。');

  const { south, north, west, east } = gridBounds(zone, band);
  const wanted = normalized.replace(/^0/, '');
  // A grid reference identifies a cell. Its centre can fall outside its
  // latitude band, zone or the date line. Use only points inside BOTH the
  // specified zone and cell, and verify by encoding at the input precision.
  const within = (value, low, high, last) =>
    Math.min(high === last ? high : high - 1e-10, Math.max(low, value));
  const candidate = ([x, y]) => {
    const lon = within(x, west, east, 180),
      lat = within(y, south, north, 84);
    if (Number.isFinite(lon) && Number.isFinite(lat) && gridCode(lat, lon, precision) === wanted)
      return convertPoint(lat, lon);
  };
  // Recover the projected cell boundaries from the decoded SW corner. The
  // centre is an easting/northing midpoint, not an average of two longitudes.
  const [x, y] = mgrs.inverse(normalized);
  const size = 10 ** (5 - precision);
  const crs = projection(zone, south < 0);
  const [e, n] = proj4('EPSG:4326', crs, [x, y]).map((v) => Math.round(v / size) * size);
  const inside = (dx, dy) => {
    const [lon, lat] = proj4(crs, 'EPSG:4326', [e + dx, n + dy]);
    const unwrapped = lon + 360 * Math.round(((west + east) / 2 - lon) / 360);
    return candidate([unwrapped, lat]);
  };
  const center = inside(size / 2, size / 2);
  if (center) return center;
  // Near an oblique edge a thin slice of the square may belong to the
  // specified zone. Stay just inside its edges to avoid crossing a cell
  // boundary due to the millimetre difference between the two projections.
  for (const dx of [0.002, size - 0.002])
    for (const dy of [0.002, size - 0.002]) {
      const point = inside(dx, dy);
      if (point) return point;
    }
  throw Error('MGRS 方格与指定分区或纬带不一致，请核对编码。');
}
export function convertPoint(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180)
    throw Error('坐标超出有效范围。');
  let zone = Math.min(60, Math.floor(lon / 6) + 31);
  if (lat >= 56 && lat < 64 && lon >= 3 && lon < 12) zone = 32;
  if (lat >= 72 && lat <= 84 && lon >= 0 && lon < 42)
    zone = lon < 9 ? 31 : lon < 21 ? 33 : lon < 33 ? 35 : 37;
  // UTM accepts the equator in either hemisphere. MGRS uses band N at 0°.
  const south = lat < 0 || Object.is(lat, -0);
  const utm =
    lat >= -80 && lat <= 84 ? proj4('EPSG:4326', projection(zone, south), [lon, lat]) : null;
  const grid = utm ? gridCode(lat, lon, 5) : null;
  return {
    lat,
    lon,
    zone,
    hemisphere: south ? 'S' : 'N',
    utm,
    mgrs: grid,
    geohash: geohash.encode(lat, lon, 10),
  };
}
// Round the displayed angles only as far as a second conversion can reproduce
// the DMS and all grids. In particular, clipping an MGRS cell may put a point
// less than 1e-8° from a zone boundary, or exactly on a finer grid line.
export function decimalFields(point) {
  const decimal = (v, digits) => (Object.is(v, -0) ? '-' : '') + v.toFixed(digits);
  for (const digits of [8, 10, 12]) {
    const lat = decimal(point.lat, digits),
      lon = decimal(point.lon, digits),
      next = convertPoint(+lat, +lon);
    if (
      next.geohash === point.geohash &&
      next.mgrs === point.mgrs &&
      dms(next.lat, true) === dms(point.lat, true) &&
      dms(next.lon, false) === dms(point.lon, false) &&
      (!point.utm || point.utm.every((v, i) => v.toFixed(3) === next.utm[i].toFixed(3)))
    )
      return [lat, lon];
  }
  return [point.lat, point.lon].map((v) => (Object.is(v, -0) ? '-0' : String(v)));
}

// Split a small convex cell at an angular boundary. Use its vertices only to
// propose interior points; the forward projection decides whether they fit.
function splitCell(vertices, axis, boundary) {
  const sides = [[], []];
  let previous = vertices.at(-1);
  for (const point of vertices) {
    const side = Number(point[axis] >= boundary);
    if (side !== Number(previous[axis] >= boundary)) {
      const t = (boundary - previous[axis]) / (point[axis] - previous[axis]);
      const cross = point.map((v, i) => previous[i] + t * (v - previous[i]));
      cross[axis] = boundary;
      for (const part of sides) part.push(cross);
    }
    sides[side].push(point);
    previous = point;
  }
  return sides.filter((part) => part.length);
}

function decodeUtm(zone, south, east, north) {
  const target = [+east, +north];
  if (target[0] < 100000 || target[0] > 900000 || target[1] < 0 || target[1] > 10000000)
    throw Error('UTM 东距或北距超出通常范围。');
  const project = proj4('EPSG:4326', projection(zone, south));
  const [lon, latitude] = project.inverse(target);
  const lat = latitude === 0 && south ? -0 : latitude;
  // A millimetre cell is at most 1e-8° in latitude and 1e-7° in longitude
  // from its centre. All zone edges and central meridians are multiples of 3°.
  const x = lon + 360 * Math.round((zone * 6 - 183 - lon) / 360),
    meridian = Math.round(x / 3) * 3 || 0,
    parallel = lat > 82 ? 84 : Math.round(lat / 8) * 8,
    nearX = Math.abs(x - meridian) <= 1e-7,
    nearY = Math.abs(lat - parallel) <= 1e-8;
  if (nearX || nearY) {
    // Never widen a more precise input, or assume a coarse integer is a
    // metre-wide area. A candidate must reproduce BOTH original metre values
    // through the normal WGS84 zone selection, including Norway and Svalbard.
    const digits = [east, north].map((s) =>
      Math.min(100, Math.max(3, s.split('.')[1]?.length || 0)),
    );
    function candidate([a, b]) {
      if (Math.abs(a) > 180 || b < -80 || b > 84) return;
      const p = convertPoint(b, a);
      if (
        p.zone === zone &&
        p.hemisphere === (south ? 'S' : 'N') &&
        p.utm.every((v, i) => +v.toFixed(digits[i]) === target[i])
      )
        return p;
    }
    // A projected edge is oblique. If the perpendicular foot misses the
    // rounding rectangle, intersect its local tangent with both metre ranges
    // and verify the midpoint using the actual (nonlinear) projection.
    function edge(point, freeAxis) {
      const direct = candidate(point);
      if (direct) return direct;
      // Remove inverse-projection noise only if the full input still matches.
      const rounded = point.slice();
      rounded[freeAxis] = +rounded[freeAxis].toFixed(12);
      const precise = candidate(rounded);
      if (precise) return precise;
      const start = project.forward(point),
        nearby = point.slice();
      nearby[freeAxis] += 1e-6;
      const end = project.forward(nearby);
      let low = -1,
        high = 1;
      for (const i of [0, 1]) {
        const step = end[i] - start[i];
        if (!step) continue;
        const centre = (target[i] - start[i]) / step,
          half = (0.5 * 10 ** -digits[i]) / Math.abs(step);
        low = Math.max(low, centre - half);
        high = Math.min(high, centre + half);
      }
      if (low > high) return;
      point[freeAxis] += ((low + high) / 2) * 1e-6;
      return candidate(point);
    }
    const boundary =
      (nearX && nearY && candidate([meridian, parallel])) ||
      (nearY && edge([x, parallel], 0)) ||
      (nearX && edge([meridian, lat], 1)) ||
      candidate([x, lat]);
    if (boundary) return boundary;

    // The exact line belongs to only one of its two zones. On the open side,
    // intersect the rounded metre cell with the possible zones, including
    // both directions at a Norway or Svalbard corner. Never nudge by a fixed
    // angle: a finer input may exclude that side of the line entirely.
    const [de, dn] = digits.map((d) => 0.5 * 10 ** -d);
    const corners = [
      [-de, -dn],
      [de, -dn],
      [de, dn],
      [-de, dn],
    ].map(([u, v]) => {
      const [a, b] = project.inverse([target[0] + u, target[1] + v]);
      return [a + 360 * Math.round((x - a) / 360), b];
    });
    let cells = nearX ? splitCell(corners, 0, meridian) : [corners];
    if (nearY) cells = cells.flatMap((cell) => splitCell(cell, 1, parallel));
    for (const cell of cells) {
      const [a, b] = cell[0].map((origin, i) => {
        const center = origin + cell.reduce((s, p) => s + (p[i] - origin), 0) / cell.length;
        // The cell may contain only one representable double on its open side.
        if (center === (i ? parallel : meridian))
          return cell.find((p) => p[i] !== center)?.[i] ?? center;
        return center;
      });
      const point =
        (nearY && candidate([a, parallel])) ||
        (nearX && candidate([meridian, b])) ||
        candidate([a, b]);
      if (point) return point;
    }
  }
  if (lat < -80 || lat > 84) throw Error('此坐标超出 UTM 适用纬度。');
  return convertPoint(lat, lon);
}
export function reversePoint(format, text) {
  if (format === 'mgrs') return decodeGrid(text);
  if (format === 'geohash') {
    if (!/^[0-9bcdefghjkmnpqrstuvwxyz]{1,12}$/i.test(text))
      throw Error('Geohash 需为 1–12 位有效字符。');
    const result = geohash.decode(text.toLowerCase());
    return convertPoint(result.latitude, result.longitude);
  }
  const m = text
    .trim()
    .toUpperCase()
    .match(/^(\d{1,2})\s*([NS])\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)(?:\s*(?:米|M))?$/);
  if (!m) throw Error('UTM 写法为：带号 半球 东距 北距，例如 50 N 448000 4417000。');
  return decodeUtm(+m[1], m[2] === 'S', m[3], m[4]);
}
