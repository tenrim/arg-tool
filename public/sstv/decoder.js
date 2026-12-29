import { demodulate, mean, hasCarrier } from './signal.js';
import { lockSignal } from './sync.js';

function channel(signal, start, span, width, base, range) {
  const { f, perMs } = signal;
  const a = start * perMs,
    dx = (span * perMs) / width;
  const out = new Float32Array(width);
  for (let x = 0; x < width; x++) {
    // Keep the demodulator window inside this component at both edges.
    const margin = 0.42 * perMs;
    const centre = a + Math.min(span * perMs - margin, Math.max(margin, (x + 0.5) * dx));
    const i0 = Math.round(centre - dx * 0.39),
      i1 = Math.max(i0 + 1, Math.round(centre + dx * 0.39));
    let total = 0;
    for (let j = i0; j < i1; j++)
      total += Math.max(-0.1, Math.min(1.1, ((f[j] || base) - base) / range));
    out[x] = Math.max(0, Math.min(255, (255 * total) / (i1 - i0)));
  }
  return out;
}
function yuv(out, i, y, v, u) {
  const cr = v - 128,
    cb = u - 128;
  out[i] = y + 1.402 * cr;
  out[i + 1] = y - 0.714136 * cr - 0.344136 * cb;
  out[i + 2] = y + 1.772 * cb;
  out[i + 3] = 255;
}

export function decodeSstv(
  { samples, sampleRate, mode: selected = 'auto', start = 0 },
  progress = () => {},
) {
  if (!Number.isFinite(start) || start < 0 || start * sampleRate >= samples.length)
    throw Error('起点必须在录音内。');
  const signal = demodulate(samples.subarray(Math.round(start * sampleRate)), sampleRate);
  progress(15);
  const { mode, period, anchors, via, shift, estimated = false } = lockSignal(signal, selected);
  const { width, height, rows, order, sync, porch, gap, times, narrow } = mode;
  const base = (narrow ? 2044 : mode.avtNarrow ? 1700 : 1500) + shift,
    range = narrow ? 256 : mode.avtNarrow ? 400 : 800;
  const lines = [];
  // PySSTV inserts black after *and* before each Scottie colour.
  // In the original timing the blue scan runs right up to sync.
  const doubleGap =
    mode.scottie &&
    anchors.slice(0, 24).filter((t) => Math.abs(mean(signal, t - 0.8, 0.55) - shift - 1500) < 35)
      .length >=
      Math.min(24, anchors.length) * 0.9;
  for (const [i, t] of anchors.entries()) {
    const scale = period / mode.period;
    const origin = t + (mode.scottie ? -2 * times[0] - gap : sync + porch) * scale;
    const line = {};
    let at = origin;
    for (const [j, key] of [...order].entries()) {
      if (mode.scottie && j === 2) at = t + sync * scale + porch * scale;
      const span = (times[j] - (doubleGap ? gap : 0)) * scale;
      if (at < -1 || at + span > signal.duration + 1.5 || !hasCarrier(signal, at + span - 2.5))
        break;
      line[key] = channel(signal, at, span, width, base, range);
      at += (times[j] + gap) * scale;
    }
    if (!line[order.at(-1)]) break;
    lines.push(line);
    if (i % 8 === 0) progress(15 + (80 * (i + 1)) / anchors.length);
  }
  if (mode.fields) {
    const fields = mode.fields;
    const fieldSize = height / fields.length;
    const index = (i) => (i % fieldSize) * fields.length + fields[Math.floor(i / fieldSize)];
    // Keep only received rows for interrupted transmissions.
    const ordered = [];
    lines.forEach((line, i) => {
      ordered[index(i)] = line;
    });
    lines.splice(0, lines.length, ...ordered.filter(Boolean));
  }
  const count = order === 'YC' ? lines.length - (lines.length % 2) : lines.length * rows;
  if (!count) throw Error('图像数据不完整，请保留更多扫描行。');
  const pixels = new Uint8ClampedArray(width * count * 4);
  for (let y = 0; y < count; y++) {
    const i = Math.floor(y / rows);
    const { Y, V, U, Z, R, G, B, D } = lines[i];
    for (let x = 0; x < width; x++) {
      const j = (y * width + x) * 4;
      if (R) {
        pixels[j] = R[x];
        pixels[j + 1] = G[x];
        pixels[j + 2] = B[x];
        pixels[j + 3] = 255;
      } else if (order === 'Y') {
        pixels[j] = pixels[j + 1] = pixels[j + 2] = Y[x];
        pixels[j + 3] = 255;
      } else if (order === 'YC') {
        yuv(pixels, j, Y[x], lines[y & ~1].C[x], lines[y | 1].C[x]);
      } else if (D) {
        const d = (D[x] - 128) / 127;
        const residual = 127 * Math.sign(d) * Math.abs(d) ** (1 / 0.6);
        const predict = ((lines[i - 1]?.Y[x] ?? Y[x]) - (lines[i + 1]?.Y[x] ?? Y[x])) / 8;
        yuv(pixels, j, Y[x] + (y % 2 ? -1 : 1) * (residual + predict), V[x], U[x]);
      } else yuv(pixels, j, Z && y % 2 ? Z[x] : Y[x], V[x], U[x]);
    }
  }
  return {
    imageData: pixels.buffer,
    width,
    height: count,
    expected: height,
    mode: mode.id,
    name: mode.name,
    estimated,
    via,
    period,
  };
}
