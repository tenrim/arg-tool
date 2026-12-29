// At 6 kHz the shortest mixer filter collapses to one tap. Interpolate
// intermediate samples with a normalized windowed sinc before mixing, keeping
// every original sample and its time. Never modify the source channel.
function interpolateLowRate(samples) {
  const radius = 16;
  const output = new Float32Array(samples.length * 3);
  const taps = Float64Array.from({ length: 2 * radius }, (_, i) => {
    const x = Math.PI * (i - radius + 1 - 1 / 3);
    const window = 0.42 + 0.5 * Math.cos(x / radius) + 0.08 * Math.cos((2 * x) / radius);
    return (window * Math.sin(x)) / x;
  });
  const gain = taps.reduce((sum, tap) => sum + tap, 0);
  for (let i = 0; i < samples.length; i++) {
    let a = 0,
      b = 0;
    const lo = i - radius + 1;
    // The two fractional phases (1/3 and 2/3) are mirror images.
    for (let k = Math.max(0, -lo); k < Math.min(taps.length, samples.length - lo); k++) {
      const sample = samples[lo + k];
      a += sample * taps[k];
      b += sample * taps[taps.length - 1 - k];
    }
    output[3 * i] = samples[i];
    output[3 * i + 1] = a / gain;
    output[3 * i + 2] = b / gain;
  }
  return output;
}

// Mix to complex baseband, then differentiate phase. Three sliding low-pass
// stages reject the negative frequency image without a per-pixel FFT.
export function demodulate(samples, rate) {
  if (!Number.isFinite(rate) || rate < 6000 || rate > 384000 || !samples?.length)
    throw Error('音频为空或采样率不适合 SSTV。');
  // Silence after the transmission is not scan time. Preserve the leading
  // delay and every sample in the original channel, including black tones.
  let end = samples.length;
  while (end && samples[end - 1] === 0) end--;
  samples = samples.subarray(0, end);
  if (rate < 8000) {
    samples = interpolateLowRate(samples);
    rate *= 3;
  }
  const step = Math.max(1, Math.floor(rate / 10000)),
    perMs = rate / step / 1000;
  const frequencies = new Float32Array(Math.ceil(samples.length / step));
  const angle = (2 * Math.PI * 1900) / rate,
    dc = Math.cos(angle),
    ds = Math.sin(angle);
  const a = Math.round(rate / 3000),
    b = Math.round(rate / 3700),
    c = Math.round(rate / 4300);
  const delay = (a + b + c - 3 + step) / 2;
  const taps = new Float64Array(2 * (a + b + c));
  let x = 1,
    y = 0,
    u = 0,
    v = 0,
    o = 0,
    p = 0,
    r = 0,
    s = 0,
    lastR = 0,
    lastS = 0,
    k = 0;
  let ai = 0,
    bi = 2 * a,
    ci = 2 * (a + b);
  for (let j = 0; j < samples.length; j++) {
    const value = samples[j],
      real = value * x,
      imaginary = value * y;
    const z = x * dc + y * ds;
    y = y * dc - x * ds;
    x = z;
    u += real - taps[ai];
    v += imaginary - taps[ai + 1];
    taps[ai++] = real;
    taps[ai++] = imaginary;
    if (ai === 2 * a) ai = 0;
    o += u - taps[bi];
    p += v - taps[bi + 1];
    taps[bi++] = u;
    taps[bi++] = v;
    if (bi === 2 * (a + b)) bi = 2 * a;
    r += o - taps[ci];
    s += p - taps[ci + 1];
    taps[ci++] = o;
    taps[ci++] = p;
    if (ci === taps.length) ci = 2 * (a + b);
    if (j % step) continue;
    const at = Math.round((j - delay) / step);
    if (at >= 0) {
      const hz =
        1900 +
        (Math.atan2(lastR * s - lastS * r, lastR * r + lastS * s) * rate) / (2 * Math.PI * step);
      frequencies[at] = r * r + s * s < 1e-12 ? 0 : hz;
      k = at + 1;
    }
    lastR = r;
    lastS = s;
  }
  // A short average suppresses residual ripple and stabilizes pulse edges.
  const half = Math.max(1, Math.round(perMs * 0.16));
  const f = new Float32Array(k);
  let sum = 0;
  for (let i = 0; i < k; i++) {
    sum += frequencies[i];
    if (i > 2 * half) sum -= frequencies[i - 2 * half - 1];
    if (i >= 2 * half) f[i - half] = sum / (2 * half + 1);
  }
  return { f, perMs, duration: k / perMs };
}

// Require sustained carrier in a short window. A click after a silent tail
// cannot complete a scan, whereas a continuous 1500 Hz black scan is valid.
export function hasCarrier({ f, perMs }, ms) {
  const first = Math.max(0, Math.round((ms - 2) * perMs));
  const last = Math.min(f.length, Math.round((ms + 2) * perMs));
  let active = 0;
  for (let i = first; i < last; i++) {
    if (f[i] > 900 && f[i] < 2700) active++;
  }
  return active > (last - first) / 2 && last > first;
}

export function mean(signal, ms, window) {
  const { f, perMs } = signal;
  const lo = Math.round((ms - window / 2) * perMs),
    hi = Math.round((ms + window / 2) * perMs);
  if (lo < 0 || hi > f.length || hi <= lo) return 0;
  let sum = 0;
  for (let i = lo; i < hi; i++) sum += f[i];
  return sum / (hi - lo);
}

function bits(signal, t, n, width, one, zero, shift) {
  let code = 0;
  for (let i = 0; i < n; i++) {
    const tone = mean(signal, t + (i + 0.5) * width, width * 0.65) - shift;
    if (Math.min(Math.abs(tone - one), Math.abs(tone - zero)) > 85) return null;
    if (tone < (one + zero) / 2) code += 2 ** i;
  }
  return code;
}

// Anchor on the end of the second leader. Its first few milliseconds
// and the preceding break may be missing in real recordings.
export function findHeader(signal) {
  const { f, perMs } = signal;
  const hop = Math.max(1, Math.round(perMs * 0.5));
  for (let i = Math.round(perMs * 45); i < f.length - 290 * perMs; i += hop) {
    const ms = i / perMs;
    if (Math.abs(f[i - 4 * hop] - 1900) > 130) continue;
    const narrow = f[i] > 2020;
    if (!narrow && (f[i] > 1480 || f[i] < 950)) continue;
    const shift = mean(signal, ms - 24, 36) - 1900;
    if (Math.abs(shift) > 115 || Math.abs(mean(signal, ms - 5, 6) - 1900 - shift) > 65) continue;
    if (narrow) {
      if (
        Math.abs(mean(signal, ms + 50, 78) - 2100 - shift) > 55 ||
        Math.abs(mean(signal, ms + 111, 12) - 1900 - shift) > 60
      )
        continue;
      const code = bits(signal, ms + 122, 24, 22, 1900, 2100, shift);
      if (code !== null && (code & 255) === 109) return { code, start: ms + 650, shift };
      continue;
    }
    if (Math.abs(mean(signal, ms + 15, 20) - 1200 - shift) > 55) continue;
    const low = bits(signal, ms + 30, 8, 30, 1100, 1300, shift);
    if (low === null) continue;
    const extended = low === 35,
      end = ms + (extended ? 540 : 300);
    if (Math.abs(mean(signal, end - 15, 18) - 1200 - shift) > 65) continue;
    if (extended) {
      const high = bits(signal, ms + 270, 8, 30, 1100, 1300, shift);
      if (high !== null) return { code: low + 256 * high, start: end, shift };
    } else {
      const badParity = low.toString(2).replaceAll('0', '').length % 2 === 1;
      return { code: low & 127, start: end, shift, badParity };
    }
  }
  return null;
}

export function syncPulses(signal, narrow, shift) {
  const { f, perMs } = signal;
  const tone = (narrow ? 1900 : 1200) + shift,
    tolerance = narrow ? 90 : 145;
  const marks = [];
  let start = 0,
    last = -1;
  for (let i = 0; i <= f.length; i++) {
    if (i < f.length && Math.abs(f[i] - tone) > tolerance) continue;
    if (i === f.length || i - last > 0.38 * perMs) {
      const duration = (last - start + 1) / perMs;
      if (duration > 2.8 && duration < 105)
        marks.push({ start: start / perMs - 0.12, end: (last + 1) / perMs + 0.12, duration });
      start = i;
    }
    last = i;
  }
  return marks;
}

// AVT has no line sync. Each frame count is followed by its bitwise
// complement. Use two successive words so repeated VIS headers are harmless.
export function avtStart(signal, header, mode) {
  const bit = 9.7646,
    flag = mode.avt;
  const swing = mode.avtNarrow ? 200 : 300;
  const first = header?.start ?? 0,
    shift = header?.shift ?? 0;
  function word(t) {
    let code = 0;
    if (Math.abs(mean(signal, t + bit / 2, 5) - shift - 1900) > 100) return -1;
    for (let j = 1; j <= 16; j++) {
      const hz = mean(signal, t + bit * (j + 0.5), 5) - shift;
      if (Math.abs(Math.abs(hz - 1900) - swing) > swing * 0.45) return -1;
      code = code * 2 + Number(hz > 1900);
    }
    return ((code >> 8) ^ (code & 255)) === 255 && code >> 13 === flag ? (code >> 8) & 31 : -1;
  }
  for (let t = first; t < Math.min(first + 8000, signal.duration - 33 * bit); t += 0.5) {
    const index = word(t);
    if (index < 0 || word(t + 17 * bit) !== index + 1) continue;
    // Locate both edges of the word marker.
    let a = t + bit / 2,
      b = a;
    const marker = (x) => Math.abs(mean(signal, x, 0.45) - shift - 1900) < 120;
    while (a > t - bit && marker(a)) a -= 0.1;
    while (b < t + 2 * bit && marker(b)) b += 0.1;
    return (a + b - bit) / 2 + (32 - index) * 17 * bit + 0.3;
  }
  return null;
}
