import FFT from './vendor/fft.js';
import { entropy, bytesToHex, morseEncode } from './engine.js';

export function transformPixels(original, mode = 'original', bit = 0, contrast = 0) {
  if (!Number.isInteger(bit) || bit < 0 || bit > 7) throw new Error('位平面必须为 0–7。');
  const output = new Uint8ClampedArray(original);
  const factor = (259 * (contrast + 255)) / (255 * (259 - contrast));
  for (let i = 0; i < output.length; i += 4) {
    const r = original[i],
      g = original[i + 1],
      b = original[i + 2];
    if (mode === 'red' || mode === 'green' || mode === 'blue' || mode === 'alpha') {
      const channel = { red: 0, green: 1, blue: 2, alpha: 3 }[mode];
      output[i] = output[i + 1] = output[i + 2] = original[i + channel];
      output[i + 3] = 255;
    } else if (mode === 'gray') {
      output[i] = output[i + 1] = output[i + 2] = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
    } else if (mode === 'invert') {
      output[i] = 255 - r;
      output[i + 1] = 255 - g;
      output[i + 2] = 255 - b;
    } else if (mode.startsWith('bit-')) {
      const channel = { 'bit-r': 0, 'bit-g': 1, 'bit-b': 2, 'bit-a': 3 }[mode];
      output[i] = output[i + 1] = output[i + 2] = ((original[i + channel] >>> bit) & 1) * 255;
      output[i + 3] = 255;
    } else if (mode === 'contrast') {
      output[i] = factor * (r - 128) + 128;
      output[i + 1] = factor * (g - 128) + 128;
      output[i + 2] = factor * (b - 128) + 128;
    } else if (mode !== 'original') throw new Error('未知图片处理方式。');
  }
  return output;
}
export function extractLSB(rgba, channels = 'rgb', bit = 0, byteOffset = 0, maximum = 65536) {
  if (!/^[rgba]+$/.test(channels) || new Set(channels).size !== channels.length)
    throw new Error('通道只能由 r、g、b、a 组成，且不能重复。');
  if (
    !Number.isInteger(bit) ||
    bit < 0 ||
    bit > 7 ||
    !Number.isInteger(byteOffset) ||
    byteOffset < 0
  )
    throw new Error('位平面或起始字节无效。');
  const indices = Array.from(channels, (ch) => 'rgba'.indexOf(ch));
  const length = Math.min(
    maximum,
    Math.max(0, Math.floor(((rgba.length / 4) * indices.length) / 8) - byteOffset),
  );
  const result = new Uint8Array(length);
  for (let byte = 0; byte < length; byte++) {
    let value = 0;
    for (let b = 0; b < 8; b++) {
      const position = (byteOffset + byte) * 8 + b;
      const pixel = Math.floor(position / indices.length),
        channel = indices[position % indices.length];
      value = (value << 1) | ((rgba[pixel * 4 + channel] >>> bit) & 1);
    }
    result[byte] = value;
  }
  return result;
}
export function pngChunks(bytes) {
  if (bytes.length < 8 || bytesToHex(bytes.subarray(0, 8)) !== '89 50 4e 47 0d 0a 1a 0a') return [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    chunks = [];
  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const length = view.getUint32(offset),
      type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    if (offset + 12 + length > bytes.length) throw new Error('PNG 数据块声明的长度超过文件边界。');
    const entry = { type, offset, bytes: length };
    if (type === 'tEXt') {
      // PNG tEXt is ISO-8859-1. TextDecoder('latin1') maps some bytes to
      // Windows-1252 instead. Keep the separator and every original byte.
      const parts = [];
      const end = offset + 8 + length;
      for (let p = offset + 8; p < end; p += 8192)
        parts.push(String.fromCharCode(...bytes.subarray(p, Math.min(end, p + 8192))));
      entry.text = parts.join('');
    }
    chunks.push(entry);
    offset += 12 + length;
    if (type === 'IEND') {
      if (offset < bytes.length)
        chunks.push({ type: 'IEND 后附加数据', offset, bytes: bytes.length - offset });
      break;
    }
    if (chunks.length > 10000) throw new Error('PNG 数据块数量过多。');
  }
  return chunks;
}
export function identifyFile(bytes) {
  const starts = (values) => values.every((value, i) => bytes[i] === value);
  const ascii = (start, length) => String.fromCharCode(...bytes.subarray(start, start + length));
  if (starts([137, 80, 78, 71, 13, 10, 26, 10])) return 'PNG 图片';
  if (starts([255, 216, 255])) return 'JPEG 图片';
  if (/^GIF8[79]a/.test(ascii(0, 6))) return 'GIF 图片';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WAVE') return 'WAV 音频';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return 'WebP 图片';
  if (ascii(0, 4) === 'OggS') return 'Ogg 音频 / 容器';
  if (ascii(0, 4) === 'fLaC') return 'FLAC 音频';
  if (starts([255, 254, 0, 0])) return 'UTF-32LE 文本（BOM）';
  if (starts([0, 0, 254, 255])) return 'UTF-32BE 文本（BOM）';
  if (starts([254, 255])) return 'UTF-16BE 文本（BOM）';
  if (starts([239, 187, 191])) return 'UTF-8 文本（BOM）';
  // Check version, layer, bitrate, sampling rate and emphasis as well as
  // frame sync. FF FE can be a UTF-16LE BOM or a Layer I frame with CRC.
  const mpegFrame =
    bytes.length >= 4 &&
    bytes[0] === 255 &&
    (bytes[1] & 224) === 224 &&
    (bytes[1] & 24) !== 8 &&
    (bytes[1] & 6) !== 0 &&
    bytes[2] >> 4 !== 15 &&
    (bytes[2] & 12) !== 12 &&
    (bytes[3] & 3) !== 2;
  if (starts([255, 254])) {
    // MPEG-1 Layer I (FF FE) frame sizes are in four-byte slots. Don't
    // classify the first code unit of a text as an audio header on its own.
    const sampleRate = [44100, 48000, 32000][(bytes[2] >> 2) & 3];
    const kbps = (bytes[2] >> 4) * 32;
    const next = 4 * (Math.floor((12000 * kbps) / sampleRate) + ((bytes[2] >> 1) & 1));
    const repeated =
      mpegFrame &&
      kbps &&
      bytes[next] === 255 &&
      (bytes[next + 1] & 254) === 254 &&
      (bytes[next + 2] & 12) === (bytes[2] & 12);
    return repeated ? 'UTF-16LE 文本（BOM）或 MPEG 音频帧，请核对后续数据' : 'UTF-16LE 文本（BOM）';
  }
  if (ascii(0, 3) === 'ID3' || mpegFrame) return 'MP3 / MPEG 音频';
  if (ascii(4, 4) === 'ftyp') return 'ISO 媒体容器（如 MP4 / AVIF / HEIC）';
  if (ascii(0, 5) === '%PDF-') return 'PDF 文档';
  if (starts([80, 75, 3, 4]) || starts([80, 75, 5, 6]) || starts([80, 75, 7, 8]))
    return 'ZIP 或基于 ZIP 的文件';
  if (starts([31, 139])) return 'GZIP 压缩文件';
  if (starts([55, 122, 188, 175, 39, 28])) return '7z 压缩文件';
  if (ascii(0, 4) === 'Rar!') return 'RAR 压缩文件';
  if (ascii(0, 4) === 'MThd') return 'MIDI 文件';
  if (starts([127, 69, 76, 70])) return 'ELF 可执行文件';
  if (ascii(0, 2) === 'MZ') return 'DOS / Windows 可执行文件';
  return '未识别；请结合十六进制和字符串判断';
}
const hexByte = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));
export function hexDump(bytes, maximum = 8192, start = 0) {
  const lines = [],
    end = Math.min(bytes.length, start + maximum);
  for (let offset = start; offset < end; offset += 16) {
    let hex = '',
      ascii = '';
    for (let i = offset; i < Math.min(offset + 16, end); i++) {
      const n = bytes[i];
      if (i > offset) hex += ' ';
      hex += hexByte[n];
      ascii += n >= 32 && n <= 126 ? String.fromCharCode(n) : '.';
    }
    lines.push(
      offset.toString(16).padStart(8, '0') + '  ' + hex.padEnd(47, ' ') + '  |' + ascii + '|',
    );
  }
  return lines.join('\n');
}
function* printableRanges(bytes, minimum) {
  let start = -1;
  for (let i = 0; i <= bytes.length; i++) {
    const valid = i < bytes.length && bytes[i] >= 32 && bytes[i] <= 126;
    if (valid && start < 0) start = i;
    if (!valid && start >= 0) {
      if (i - start >= minimum) yield [start, i];
      start = -1;
    }
  }
}
export function asciiStrings(bytes, minimum = 4, maximum = 1000) {
  const results = [],
    decoder = new TextDecoder();
  for (const [offset, end] of printableRanges(bytes, minimum)) {
    results.push({ offset, text: decoder.decode(bytes.subarray(offset, end)) });
    if (results.length >= maximum) break;
  }
  return results;
}

// Large reports stay lazy until the user explicitly copies, saves or records.
// The preview limits never limit a save. Split even a single long string.
export function byteReport(bytes, start = 0, prefix = '') {
  const shown = 8192,
    chunk = 65536;
  return {
    preview: prefix + hexDump(bytes, shown, start),
    truncated: bytes.length - start > shown,
    *parts() {
      if (prefix) yield prefix;
      for (let at = start; at < bytes.length; at += chunk)
        yield (at === start ? '' : '\n') + hexDump(bytes, chunk, at);
    },
  };
}

export function printableReport(bytes) {
  const none = '未找到至少 4 个连续字符的可打印 ASCII 字符串。';
  const decoder = new TextDecoder();
  const line = (at, end) =>
    '0x' + at.toString(16).padStart(8, '0') + '  ' + decoder.decode(bytes.subarray(at, end));
  let preview = '',
    count = 0,
    truncated = false;
  for (const [at, end] of printableRanges(bytes, 4)) {
    if (count === 1000 || preview.length >= 200000) {
      truncated = true;
      break;
    }
    const stop = Math.min(end, at + 200000 - preview.length);
    preview += (count ? '\n' : '') + line(at, stop);
    count++;
    if (stop < end || preview.length > 200000) {
      preview = preview.slice(0, 200000);
      truncated = true;
      break;
    }
  }
  return {
    preview: preview || none,
    count,
    truncated,
    *parts() {
      let first = true,
        chunk = '';
      for (const [at, end] of printableRanges(bytes, 4)) {
        const size = 262144;
        chunk += (first ? '' : '\n') + line(at, Math.min(end, at + size));
        first = false;
        if (chunk.length >= size) {
          yield chunk;
          chunk = '';
        }
        for (let pos = at + size; pos < end; pos += size)
          yield decoder.decode(bytes.subarray(pos, Math.min(end, pos + size)));
      }
      if (first) yield none;
      if (chunk) yield chunk;
    },
  };
}
export function fileAnalysis(bytes) {
  return {
    type: identifyFile(bytes),
    bytes: bytes.length,
    entropy: +entropy(bytes).toFixed(4),
    header: bytesToHex(bytes.subarray(0, 32)),
    get strings() {
      return asciiStrings(bytes);
    },
  };
}

export function wavEncode(channels, sampleRate) {
  if (!channels.length || channels.some((channel) => channel.length !== channels[0].length))
    throw new Error('声道长度不一致。');
  const count = channels.length,
    frames = channels[0].length,
    size = frames * count * 2;
  const result = new ArrayBuffer(44 + size),
    view = new DataView(result);
  const word = (offset, text) =>
    Array.from(text).forEach((ch, i) => view.setUint8(offset + i, ch.charCodeAt(0)));
  word(0, 'RIFF');
  view.setUint32(4, 36 + size, true);
  word(8, 'WAVE');
  word(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, count, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * count * 2, true);
  view.setUint16(32, count * 2, true);
  view.setUint16(34, 16, true);
  word(36, 'data');
  view.setUint32(40, size, true);
  for (let i = 0; i < frames; i++)
    for (let c = 0; c < count; c++) {
      const value = Math.max(-1, Math.min(1, channels[c][i]));
      view.setInt16(
        44 + (i * count + c) * 2,
        Math.round(value * (value < 0 ? 32768 : 32767)),
        true,
      );
    }
  return new Uint8Array(result);
}
export function reverseChannels(channels) {
  return channels.map((channel) => Float32Array.from(channel).reverse());
}
export function morseAudio(text, wpm = 18, frequency = 600, sampleRate = 22050) {
  if (!Number.isFinite(wpm) || wpm < 5 || wpm > 50 || !text.trim() || text.length > 200)
    throw new Error('请输入 1–200 个字符，速度为 5–50 WPM。');
  const code = morseEncode(text),
    dot = 1.2 / wpm,
    segments = [];
  code.split(' / ').forEach((word, wi, words) => {
    word.split(' ').forEach((letter, li, letters) => {
      Array.from(letter).forEach((symbol, si) => {
        segments.push([true, symbol === '.' ? 1 : 3]);
        if (si < letter.length - 1) segments.push([false, 1]);
      });
      if (li < letters.length - 1) segments.push([false, 3]);
    });
    if (wi < words.length - 1) segments.push([false, 7]);
  });
  const length = segments.reduce((sum, [, units]) => sum + Math.round(units * dot * sampleRate), 0);
  const samples = new Float32Array(length);
  let offset = 0;
  for (const [sound, units] of segments) {
    const count = Math.round(units * dot * sampleRate);
    if (sound)
      for (let i = 0; i < count; i++) {
        const ramp = Math.min(1, i / 80, (count - 1 - i) / 80);
        samples[offset + i] = 0.5 * ramp * Math.sin((2 * Math.PI * frequency * i) / sampleRate);
      }
    offset += count;
  }
  return wavEncode([samples], sampleRate);
}
export function spectrogram(
  samples,
  sampleRate,
  {
    fftSize = 2048,
    width = 900,
    height = 256,
    minHz = 0,
    maxHz = sampleRate / 2,
    floor = -85,
  } = {},
) {
  if (![512, 1024, 2048, 4096, 8192].includes(fftSize)) throw new Error('FFT 大小无效。');
  if (
    !Number.isFinite(minHz) ||
    !Number.isFinite(maxHz) ||
    minHz < 0 ||
    minHz >= maxHz ||
    maxHz > sampleRate / 2
  )
    throw new Error('频率范围需要满足 0 ≤ 下限 < 上限 ≤ 采样率的一半。');
  const fft = new FFT(fftSize),
    input = new Float64Array(fftSize),
    output = fft.createComplexArray();
  // A pixel represents an interval, not a single sample or frequency. Centre
  // overlapping Hann windows inside each column, with zero padding at the ends.
  const pixels = new Uint8ClampedArray(width * height * 4),
    hann = Float64Array.from(
      input,
      (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (fftSize - 1)),
    ),
    half = fftSize / 2,
    perColumn = samples.length / width,
    windows = Math.max(1, Math.ceil(perColumn / half)),
    scale = (fftSize / 4) ** 2,
    peaks = new Float64Array(half + 1),
    maxBin = (maxHz * fftSize) / sampleRate,
    minBin = (minHz * fftSize) / sampleRate,
    step = (maxBin - minBin) / Math.max(1, height - 1);
  // At high zoom several rows share a bin. At low zoom pool every bin
  // into its closest row, including DC and Nyquist at the two boundaries.
  const rows = Array.from({ length: height }, (_, y) => {
    const center = Math.round(maxBin - y * step);
    return [center, center];
  });
  for (let bin = Math.ceil(minBin); bin <= maxBin; bin++) {
    const row = rows[Math.min(height - 1, Math.round((maxBin - bin) / step))];
    row[0] = Math.min(row[0], bin);
    row[1] = Math.max(row[1], bin);
  }
  for (let x = 0; x < width; x++) {
    peaks.fill(0);
    for (let w = 0; w < windows; w++) {
      const offset = Math.floor((x + (w + 0.5) / windows) * perColumn) - half;
      for (let i = 0; i < fftSize; i++) input[i] = (samples[offset + i] || 0) * hann[i];
      fft.realTransform(output, input);
      for (let bin = Math.floor(minBin); bin <= Math.ceil(maxBin); bin++) {
        const real = output[2 * bin],
          imaginary = output[2 * bin + 1];
        peaks[bin] = Math.max(peaks[bin], real * real + imaginary * imaginary);
      }
    }
    for (let y = 0; y < height; y++) {
      const [first, last] = rows[y];
      let peak = 0;
      for (let bin = first; bin <= last; bin++) peak = Math.max(peak, peaks[bin]);
      const db = 10 * Math.log10(Math.max(peak / scale, 1e-18)),
        value = Math.max(0, Math.min(1, (db - floor) / -floor));
      const index = (y * width + x) * 4;
      pixels[index] = 9 + 245 * Math.pow(value, 1.9);
      pixels[index + 1] = 16 + 204 * Math.pow(value, 1.2);
      pixels[index + 2] = 22 + 96 * value;
      pixels[index + 3] = 255;
    }
  }
  return { pixels, width, height };
}
export function detectDTMF(samples, sampleRate) {
  const frequencies = [697, 770, 852, 941, 1209, 1336, 1477, 1633],
    keys = ['123A', '456B', '789C', '*0#D'];
  const window = Math.round(sampleRate * 0.03),
    hop = Math.max(1, Math.round(sampleRate * 0.005)),
    minimumTone = Math.round(sampleRate * 0.04),
    release = Math.round(sampleRate * 0.015),
    coefficients = frequencies.map(
      (frequency) => 2 * Math.cos((2 * Math.PI * frequency) / sampleRate),
    ),
    events = [];
  let current = null,
    onset = 0,
    lastMatch = 0,
    last = null;
  for (let offset = 0; offset + window <= samples.length; offset += hop) {
    let energy = 0,
      first = 0,
      final = 0;
    for (let i = 0; i < window; i++) {
      const power = samples[offset + i] ** 2;
      energy += power;
      if (i < hop) first += power;
      if (i >= window - hop) final += power;
    }
    let digit = null;
    // Overlapping windows must not inflate a short burst with silent edges.
    if (energy / window > 0.0001 && Math.min(first, final) / hop > 0.0001) {
      const powers = coefficients.map((coefficient) => {
        let s1 = 0,
          s2 = 0;
        for (let i = 0; i < window; i++) {
          const s = samples[offset + i] + coefficient * s1 - s2;
          s2 = s1;
          s1 = s;
        }
        return s1 * s1 + s2 * s2 - coefficient * s1 * s2;
      });
      const ranked = (start) =>
        powers
          .slice(start, start + 4)
          .map((p, i) => [p, i])
          .sort((a, b) => b[0] - a[0]);
      const row = ranked(0),
        col = ranked(4),
        twist = row[0][0] / Math.max(col[0][0], 1e-12);
      if (
        row[0][0] > row[1][0] * 4 &&
        col[0][0] > col[1][0] * 4 &&
        twist > 0.15 &&
        twist < 6 &&
        (row[0][0] + col[0][0]) / (energy * window) > 0.2
      )
        digit = keys[row[0][1]][col[0][1]];
    }
    if (digit !== current) {
      current = digit;
      onset = offset;
    }
    if (digit === last && digit) lastMatch = offset + window;
    if (!digit && offset - lastMatch >= release) last = null;
    if (digit && offset + window - onset >= minimumTone && digit !== last) {
      events.push({ digit, time: onset / sampleRate });
      lastMatch = offset + window;
      last = digit;
    }
  }
  return events;
}
