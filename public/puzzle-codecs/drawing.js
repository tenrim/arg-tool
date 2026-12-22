import { arrows } from './music.js';
import { requireCodec } from './bits.js';

// SVG contains only these primitives and bounded numeric coordinates. Game
// text, filenames, IPA and attributes supplied by the player never enter it.
function pixels(mask, width) {
  let path = '';
  for (let i = 0; i < mask.length; i++)
    if (mask[i] === '1') {
      path += 'M' + (i % width) + ' ' + Math.floor(i / width) + 'h1v1h-1z';
    }
  return '<path shape-rendering="crispEdges" d="' + path + '"/>';
}
function path(d, width) {
  return (
    '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="' +
    width +
    '" d="' +
    d +
    '"/>'
  );
}
const symbols = ['', 'M20 4V36', 'M4 4Q16 20 4 36', 'M20 4L4 20 20 36', 'M20 36V12H36'];
function dni(value) {
  const frame = path('M1 4H39M1 36H39M4 4V36M36 4V36', 2.6);
  if (value === 'X') return frame + path('M4 4L36 36M4 36L36 4', 1.6);
  if (!value) return frame + '<circle cx="20" cy="20" r="1.8"/>';
  const a = symbols[value % 5],
    b = symbols[Math.floor(value / 5)];
  return (
    frame +
    (a ? path(a, 1.6) : '') +
    (b ? '<g transform="rotate(-90 20 20)">' + path(b, 1.6) + '</g>' : '')
  );
}
const points = [
  [5, 15],
  [5, 40],
  [5, 57],
  [25, 5],
  [25, 25],
  [25, 47],
  [25, 67],
  [45, 15],
  [45, 40],
  [45, 57],
  [25, 40],
];
const outside = [
  [3, 7],
  [0, 3],
  [0, 2],
  [2, 6],
  [6, 9],
];
const inside = [
  [4, 7],
  [3, 10],
  [4, 0],
  [2, 5],
  [4, 6],
  [5, 9],
];
function strokes(lines, mask) {
  return lines
    .map(([a, b], i) =>
      mask & (1 << i) ? 'M' + points[a].join(' ') + 'L' + points[b].join(' ') : '',
    )
    .join('');
}
function trunic(code) {
  if (code === ' ') return '';
  const c = Number.parseInt(code.slice(1, 7), 2),
    v = Number.parseInt(code.slice(8, 13), 2);
  const outsidePath = strokes(outside, v),
    insidePath = strokes(inside, c);
  const circle = code.includes('°')
    ? '<circle cx="25" cy="72" r="4" fill="none" stroke="currentColor" stroke-width="3"/>'
    : '';
  return (
    path(
      'M1 40H49' + outsidePath + insidePath.replace('M25 25L25 67', 'M25 25L25 40M25 48V67'),
      4,
    ) + circle
  );
}
function arrow(c) {
  const n = arrows.indexOf(c);
  return n < 0
    ? path('M10 20H30', 3)
    : '<g transform="rotate(' +
        n * 45 +
        ' 20 20)">' +
        path('M5 20H35L22 7M35 20L22 33', 3) +
        '</g>';
}
export const offsets = [
  [0, 0],
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];
function eye(code) {
  const outline = path('M1 4Q6 -2 11 4Q6 10 1 4Z', 0.7);
  if (code === '?') return outline + path('M5 3Q6 1 7 3L6 4V4.4M6 5.3v.1', 0.6);
  const [x, y] = offsets[code];
  return outline + '<circle cx="' + (6 + 1.8 * x) + '" cy="' + (4 + 1.25 * y) + '" r="1.13"/>';
}
function settings(d) {
  switch (d.kind) {
    case 'matrix':
      return [d.w + 2, d.h + 2, 6, (key) => pixels(d.patterns[key] || '', d.w)];
    case 'trunic':
      return [50, 82, 1, trunic];
    case 'dni':
      return [46, 42, 1, dni];
    case 'arrows':
      return [44, 44, 1, arrow];
    case 'eyes':
      return [12, 8, 4, eye];
    default:
      throw new Error('未知的图形格式。');
  }
}
export function drawing(d) {
  const [dx, dy, scale, render] = settings(d);
  const eyes = d.kind === 'eyes';
  const margin = eyes ? 0 : 2;
  const w =
    Math.max(...d.rows.map((r, i) => r.length + (eyes && i % 2 ? 0.5 : 0))) * dx + 2 * margin;
  const h = d.rows.length * dy + 2 * margin;
  requireCodec(w > 0 && h > 0 && w * h < 16000000, '请分段导出过长的图形。');
  const fg = '#111927';
  const header =
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    w * scale +
    '" height="' +
    h * scale +
    '" viewBox="0 0 ' +
    w +
    ' ' +
    h +
    '" color="' +
    fg +
    '" fill="' +
    fg +
    '">';
  let src = '';
  d.rows.forEach((row, i) => {
    const left = margin + (eyes && i % 2 ? dx / 2 : 0);
    let j = 0;
    for (const s of row) {
      src +=
        '<g transform="translate(' +
        (left + j * dx) +
        ' ' +
        (margin + i * dy) +
        ')">' +
        render(s) +
        '</g>';
      j++;
    }
  });
  const body = src + '</svg>';
  return {
    width: w * scale,
    height: h * scale,
    preview: header + body,
    svg: header + '<rect width="100%" height="100%" fill="#ffffff"/>' + body,
  };
}
