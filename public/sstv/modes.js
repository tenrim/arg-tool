// Times in milliseconds. See docs/SSTV.md for the timing references and variants.
import { M1, M2, S1, S2, SDX, R36, R72 } from '../vendor/hunt/sstv/spec.js';

const modes = [];
function mode(id, name, vis, width, height, sync, porch, order, scan, gap = 0, extra = {}) {
  const times = Array.isArray(scan) ? scan : Array(order.length).fill(scan);
  const period = sync + porch + times.reduce((a, b) => a + b, 0) + (times.length - 1) * gap;
  modes.push(
    Object.freeze({
      id,
      name,
      vis,
      width,
      height,
      sync,
      porch,
      order,
      times: Object.freeze(times),
      gap,
      period,
      rows: 1,
      ...extra,
    }),
  );
}
mode('R36', 'Robot 36', 8, 320, 240, 9, 3, 'YC', [R36.SCAN_TIME * 1000, 44], 6);
mode('R72', 'Robot 72', 12, 320, 240, 9, 3, 'YVU', [R72.SCAN_TIME * 1000, 69, 69], 6);
mode('R24', 'Robot 24', 4, 160, 120, 6, 2, 'YVU', [92, 46, 46], 4);
mode('R12', 'Robot 12', 0, 160, 120, 7, 0, 'YC', [60, 30], 3);
for (const [vis, n, w, h, s, p, d] of [
  [2, 8, 160, 120, 6, 2, 66.9],
  [6, 12, 160, 120, 6, 2, 100],
  [10, 24, 320, 240, 7, 0, 100],
  [14, 36, 320, 240, 9, 3, 150],
]) {
  mode('BW' + n, 'Robot ' + n + ' 黑白', vis, w, h, s, p, 'Y', d - s - p);
}

for (const [i, ref] of [M1, M2, M1, M2].entries()) {
  mode(
    'M' + (i + 1),
    'Martin ' + (i + 1),
    44 - 4 * i,
    320,
    i < 2 ? 256 : 128,
    4.862,
    0.572,
    'GBR',
    ref.SCAN_TIME * 1000,
    0.572,
    { period: ref.LINE_TIME * 1000 },
  );
}
// Scottie sync is between B and R. The time origin for decoding is this sync.
for (const [i, ref] of [S1, S2, SDX, S1, S2].entries()) {
  const suffix = ['1', '2', 'DX', '3', '4'][i];
  mode(
    'S' + suffix,
    'Scottie ' + suffix,
    [60, 56, 76, 52, 48][i],
    320,
    i < 3 ? 256 : 128,
    9,
    1.5,
    'GBR',
    ref.SCAN_TIME * 1000,
    1.5,
    { scottie: true },
  );
}
// Scottie DX2 is distinguished from AVT 125 by its 112.905 lpm sync train.
mode('SDX2', 'Scottie DX2 · 实验', 80, 320, 256, 9, 1.5, 'GBR', (60000 / 112.905 - 13.5) / 3, 1.5, {
  scottie: true,
  experimental: true,
});
for (const [n, vis, w, h, scan] of [
  [50, 93, 320, 256, 91.52],
  [90, 99, 320, 256, 170.24],
  [120, 95, 640, 496, 121.6],
  ['120W', 101, 768, 432, 145.92],
  [160, 98, 512, 400, 195.584],
  [180, 96, 640, 496, 183.04],
  [240, 97, 640, 496, 244.48],
  [290, 94, 800, 616, 228.8],
]) {
  mode('PD' + n, 'PD' + n, vis, w, h, 20, 2.08, 'YVUZ', scan, 0, { rows: 2 });
}
for (const [n, vis, rate] of [
  [3, 113, 4800],
  [5, 114, 3200],
  [7, 115, 2400],
]) {
  const unit = 1000 / rate;
  mode('P' + n, 'Pasokon P' + n, vis, 640, 496, 25 * unit, 5 * unit, 'RGB', 640 * unit, 5 * unit, {
    period: 1965 * unit,
  });
}
for (const [n, vis, sync, scan] of [
  [30, 51, 5.5006, 78.128],
  [60, 59, 5.5006, 78.128],
  [120, 63, 5.52248, 156.5],
  [180, 55, 5.5225, 235],
]) {
  mode('SC2-' + n, 'Wraase SC2-' + n, vis, 320, n === 30 ? 128 : 256, sync, 0.5, 'RGB', scan);
}
for (const [n, code, scan] of [
  [73, 0x25, 140],
  [115, 0x29, 223],
  [140, 0x2a, 270],
  [175, 0x2c, 340],
]) {
  mode('MP' + n, 'MP' + n, code * 256 + 35, 320, 256, 9, 1, 'YVUZ', scan, 0, { rows: 2 });
}
for (const [n, code, total] of [
  [73, 0x45, 73.2928],
  [90, 0x46, 90.1888],
  [115, 0x49, 115.2768],
  [140, 0x4a, 140.3648],
  [175, 0x4c, 175.1808],
  [180, 0x85, 180.1968],
  [240, 0x86, 239.7168],
  [280, 0x89, 280.3888],
  [320, 0x8a, 320.0688],
]) {
  const large = n >= 180,
    h = large ? 496 : 256,
    id = (large ? 'ML' : 'MR') + n;
  const t = ((total * 1000) / h - 10) / 4;
  mode(id, id, code * 256 + 35, large ? 640 : 320, h, 9, 1, 'YVU', [2 * t, t, t]);
}
for (const [id, vis, scan] of [
  ['MP73-N', 0x5c256d, 140],
  ['MP110-N', 0x44456d, 212],
  ['MP140-N', 0x40556d, 270],
]) {
  mode(id, id + ' 窄带', vis, 320, 256, 9, 1, 'YVUZ', scan, 0, { rows: 2, narrow: true });
}
for (const [id, vis, scan] of [
  ['MC110-N', 0x05456d, 140],
  ['MC140-N', 0x01556d, 180],
  ['MC180-N', 0x0d656d, 232],
]) {
  mode(id, id + ' 窄带', vis, 320, 256, 8, 0.5, 'RGB', scan, 0, { narrow: true });
}
for (const [n, vis, w, h, scan] of [
  [24, 64, 128, 120, 62.5],
  [90, 68, 320, 240, 125],
  [94, 72, 320, 200, 156.25],
  [188, 76, 320, 400, 156.25],
  [125, 80, 320, 400, 312.5],
]) {
  for (const [variant, suffix] of ['', '-N', '-QRM', '-N-QRM'].entries()) {
    mode(
      'AVT' + n + suffix,
      'AVT ' + n + suffix + (n === 125 ? ' 黑白' : ''),
      vis + variant,
      w,
      h,
      0,
      0,
      n === 125 ? 'Y' : 'RGB',
      scan,
      0,
      {
        avt: n === 24 ? 2 : n === 90 ? 5 : 3,
        avtNarrow: !!(variant & 1),
        fields: variant & 2 ? [0, 1] : null,
      },
    );
  }
}
// MSCAN sends four successive quarter frames using SC2-180 or Martin 1 timing.
for (const [i, base] of ['SC2-180', 'M1'].entries()) {
  const ref = modes.find((m) => m.id === base);
  mode(
    'TV-' + (i + 1),
    'MSCAN TV-' + (i + 1) + ' · 实验',
    104 + i,
    320,
    256,
    ref.sync,
    ref.porch,
    ref.order,
    ref.times,
    ref.gap,
    { period: ref.period, fields: [0, 2, 1, 3], experimental: true },
  );
}
mode('FAX480', 'FAX480', 85, 512, 480, 5.12, 0, 'Y', 262.144);
mode(
  'JB60',
  'JB60',
  102,
  640,
  496,
  20,
  2.08,
  'YDVU',
  [640, 144, 224, 176].map((n) => n * 0.19),
  0,
  { rows: 2 },
);
for (const [i, n] of [24, 48, '48Q', 96].entries()) {
  const t = i % 2 ? 108 : 54;
  mode(
    'SC1-' + n,
    'Wraase SC1-' + n,
    16 + 4 * i,
    i % 2 ? 256 : 128,
    i < 2 ? 128 : 256,
    6,
    0,
    'GBR',
    t,
    6,
    { subsync: true },
  );
}
for (const [i, n] of [8, 16, '16Q', 32].entries()) {
  mode(
    'SC1-BW' + n,
    'Wraase SC1-' + n + ' 黑白',
    18 + 4 * i,
    i % 2 ? 256 : 128,
    i < 2 ? 128 : 256,
    5,
    0,
    'Y',
    i % 2 ? 115 : 55,
  );
}
mode('SP17', 'SP-17 黑白', 125, 128, 256, 5, 0, 'Y', 62);
mode('BW50', '经典黑白 7.2 秒 (50 Hz)', null, 120, 120, 5, 0, 'Y', 55);
mode('BW60', '经典黑白 8 秒 (60 Hz)', null, 120, 120, 5, 0, 'Y', 1000 / 15 - 5);
export const SSTV_MODES = Object.freeze(modes);
