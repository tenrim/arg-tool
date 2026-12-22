import { requireCodec } from './bits.js';
import { offsets } from './drawing.js';

// The central diamond has 13 samples. Five are pupil pixels in the game;
// for the round marks in this tool the centre of mass distinguishes them.
function sampleCell(sample, x, y, sx, sy, game) {
  const points = [];
  for (let i = -2; i <= 2; i++) {
    for (let j = -2; j <= 2; j++) {
      if (Math.abs(i) + Math.abs(j) > 2) continue;
      const value = sample(x + i * sx, y + j * sy);
      points.push({ i, j, value });
    }
  }
  const min = Math.min(...points.map((p) => p.value));
  const max = Math.max(...points.map((p) => p.value));
  if (max - min < 24) return '?';
  const pixels = points.map((p) => ({ ...p, ink: (p.value - min) / (max - min) }));
  const scores = offsets
    .map(([a, b], index) => {
      let cost = 0;
      for (const p of pixels) {
        const on = game
          ? Math.abs(p.i - a) + Math.abs(p.j - b) <= 1
          : Math.hypot(p.i - 1.8 * a, p.j - 1.25 * b) <= 1.13;
        cost += (p.ink - Number(on)) ** 2;
      }
      return { index, cost };
    })
    .sort((a, b) => a.cost - b.cost);
  return scores[0].cost > 3.5 || scores[1].cost - scores[0].cost < 0.35
    ? '?'
    : String(scores[0].index);
}
// Find pixel-art eyes by their outline only. No reference message or expected
// pupil is used. A top edge is three pixels wide, with the corners five units
// to either side of the centre. The rows in common captures have pitch 7 or 6.
function pixelArrays(sample, x0, y0, w, h, strip) {
  const end = x0 + w,
    bottom = y0 + h,
    arrays = [];
  const ink = (x, y) => sample(x, y) > 127;
  function fits(x, y, s) {
    if (x < x0 || y < y0 || x + 11 * s > end || y + 7 * s > bottom) return false;
    const at = (i, j) => ink(x + (i + 0.5) * s, y + (j + 0.5) * s);
    return (
      at(5, 0) &&
      at(5, 6) &&
      at(0, 3) &&
      at(10, 3) &&
      at(2, 1) &&
      at(8, 5) &&
      !at(0, 1) &&
      !at(10, 5) &&
      !at(2, 3) &&
      !at(8, 3)
    );
  }
  for (let y = y0; y + 7 <= bottom; y++) {
    let x = x0;
    while (x < end) {
      if (!ink(x, y)) {
        x++;
        continue;
      }
      const start = x++;
      while (x < end && ink(x, y)) x++;
      const s = (x - start) / 3,
        origin = start - 4 * s;
      if (!Number.isInteger(s) || !fits(origin, y, s) || !fits(origin + 12 * s, y, s)) continue;
      const pitch = [7, 6].find((n) => fits(origin + 6 * s, y + n * s, s));
      if (!pitch) continue;
      const rows = [];
      let unsure = 0;
      for (let line = 0; ; line++) {
        const offset = origin + (line % 2) * 6 * s,
          top = y + line * pitch * s;
        if (!fits(offset, top, s)) break;
        requireCodec(line < 128, '图中阵列超过 128 行，请先裁切。');
        let row = '';
        for (let p = offset; p + 11 * s <= end; p += 12 * s) {
          const found = fits(p, top, s);
          if (!found && !fits(p + 12 * s, top, s)) break;
          requireCodec(row.length < 120, '单行超过 120 只眼睛，请先裁切。');
          const c = found ? sampleCell(sample, p + 5.5 * s, top + 3.5 * s, s, s, true) : '?';
          if (c === '?') unsure++;
          row += c;
        }
        rows.push(row);
      }
      arrays.push({ rows, unsure });
      y += ((rows.length - 1) * pitch + 7) * s - 1;
      break;
    }
  }
  requireCodec(arrays.length, '未定位到连续两行的像素眼睛。请检查明暗、裁边，或改用手动网格。');
  requireCodec(arrays[strip - 1], '图中识别出 ' + arrays.length + ' 组阵列，请检查阵列序号。');
  return { ...arrays[strip - 1], count: arrays.length, strip };
}

export function readEyeGrid(
  image,
  { lengths, layout = 'print', strip = 1, light = false, left = 0, top = 0, right = 0, bottom = 0 },
) {
  const { data, width, height } = image;
  const x0 = Number(left),
    y0 = Number(top),
    w = width - x0 - Number(right),
    h = height - y0 - Number(bottom);
  requireCodec(
    [x0, y0, +right, +bottom].every((v) => Number.isInteger(v) && v >= 0),
    '裁切边距需要填写非负整数。',
  );
  requireCodec(w > 0 && h > 0, '裁切范围超出原图。');
  const sample = (x, y) => {
    const p = (Math.floor(y) * width + Math.floor(x)) * 4;
    const level = data[p] * 0.2126 + data[p + 1] * 0.7152 + data[p + 2] * 0.0722;
    return (light ? level : 255 - level) * (data[p + 3] / 255);
  };
  if (layout === 'auto') return pixelArrays(sample, x0, y0, w, h, strip);
  requireCodec(
    lengths?.length &&
      lengths.length <= 128 &&
      lengths.every((n) => Number.isInteger(n) && n >= 1 && n <= 120),
    '请填写每行的眼睛个数，最多 128 行，每行 1～120 只。',
  );
  const game = layout === 'game' || layout === 'game7';
  const pitch = layout === 'game7' ? 7 : 6;
  const total = Math.max(...lengths.map((n, i) => n * 12 + (i % 2) * 6));
  const sx = w / (total - (game ? 1 : 0)),
    sy = h / (game ? (lengths.length - 1) * pitch + 7 : lengths.length * 8);
  requireCodec(sx >= 1 && sy >= 1, '截图尺寸不足，请核对行数、列数和四边裁切。');
  let unsure = 0;
  const rows = lengths.map((n, i) => {
    let line = '';
    for (let j = 0; j < n; j++) {
      const x = x0 + (j * 12 + (game ? 5.5 : 6) + 6 * (i % 2)) * sx;
      const y = y0 + (game ? 3.5 + i * pitch : 4 + i * 8) * sy;
      const c = sampleCell(sample, x, y, sx, sy, game);
      if (c === '?') unsure++;
      line += c;
    }
    return line;
  });
  return { rows, unsure };
}
export async function readEyeImage(file, options) {
  requireCodec(file && file.size <= 16 * 1024 * 1024, '请选择 16 MiB 以内的眼睛图案。');
  const bitmap = await createImageBitmap(file);
  try {
    const { width, height } = bitmap;
    requireCodec(width * height <= 16000000, '图片超过 1600 万像素，请先裁切到阵列区域。');
    const canvas = new OffscreenCanvas(width, height),
      ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    return readEyeGrid(ctx.getImageData(0, 0, width, height), options);
  } finally {
    bitmap.close();
  }
}
