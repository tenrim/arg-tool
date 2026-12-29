import test from 'node:test';
import assert from 'node:assert/strict';
import {
  transformPixels,
  extractLSB,
  identifyFile,
  pngChunks,
  asciiStrings,
  byteReport,
  printableReport,
  wavEncode,
  reverseChannels,
  morseAudio,
  spectrogram,
  detectDTMF,
} from '../public/media.js';

test('字节报告从实际偏移逐字节导出到文件尾，跨 8 KiB 预览和分段仍连续', () => {
  for (const n of [8191, 8192, 8193, 16392, 131082]) {
    const input = Buffer.from(Array.from({ length: n }, (_, i) => i % 256));
    for (const at of [0, 1, 8192].filter((i) => i < n)) {
      const report = byteReport(input, at);
      assert.equal(report.truncated, n - at > 8192);
      const lines = [...report.parts()].join('').split('\n');
      const output = Buffer.from(
        lines
          .map((row, i) => {
            assert.equal(parseInt(row.slice(0, 8), 16), at + i * 16);
            return row.slice(10, 57).replaceAll(' ', '');
          })
          .join(''),
        'hex',
      );
      assert.deepEqual(output, input.subarray(at));
    }
  }
});

test('字符串预览与完整输出分开，跨 1000 项、长行与分段保存实际偏移', () => {
  const list = [...Array(1001).fill('test'), 'z'.repeat(580000), 'END'];
  const report = printableReport(Buffer.from(list.join('\0') + ' here'));
  assert.equal(report.truncated, true);
  assert.equal(report.count, 1000);
  assert.equal(report.preview.split('\n').length, 1000);
  const lines = [...report.parts()].join('').split('\n');
  assert.equal(lines.length, 1003);
  assert.equal(lines[1001], '0x0000138d  ' + list[1001]);
  assert.equal(lines[1002], '0x' + (5005 + 580001).toString(16).padStart(8, '0') + '  END here');
});

test('image channels and bit planes retain exact channel values', () => {
  const pixels = Uint8ClampedArray.of(129, 64, 32, 255);
  assert.deepEqual([...transformPixels(pixels, 'red')], [129, 129, 129, 255]);
  assert.deepEqual([...transformPixels(pixels, 'bit-r', 0)], [255, 255, 255, 255]);
  assert.deepEqual([...transformPixels(pixels, 'bit-g', 0)], [0, 0, 0, 255]);
  assert.deepEqual([...transformPixels(pixels, 'invert')], [126, 191, 223, 255]);
  assert.deepEqual([...pixels], [129, 64, 32, 255]);
});
test('LSB extraction decodes a known MSB-first A payload and checks offsets', () => {
  const bits = '01000001',
    pixels = new Uint8ClampedArray(32);
  for (let i = 0; i < bits.length; i++) pixels[i * 4] = Number(bits[i]);
  assert.deepEqual([...extractLSB(pixels, 'r')], [65]);
  assert.equal(extractLSB(pixels, 'r', 0, 1).length, 0);
  assert.throws(() => extractLSB(pixels, 'rr'));
  assert.throws(() => extractLSB(pixels, 'rgb', 9));
});
test('file signatures, appended PNG data, boundary errors and strings', () => {
  assert.equal(identifyFile(Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10)), 'PNG 图片');
  assert.equal(identifyFile(new TextEncoder().encode('%PDF-1.7')), 'PDF 文档');
  assert.equal(identifyFile(Uint8Array.of(80, 75, 3, 4)), 'ZIP 或基于 ZIP 的文件');
  const png = Uint8Array.of(
    137,
    80,
    78,
    71,
    13,
    10,
    26,
    10,
    0,
    0,
    0,
    0,
    73,
    69,
    78,
    68,
    174,
    66,
    96,
    130,
    65,
    66,
  );
  assert.equal(pngChunks(png)[1].bytes, 2);
  png[11] = 99;
  assert.throws(() => pngChunks(png), /边界/);
  assert.deepEqual(asciiStrings(Uint8Array.of(0, 65, 82, 71, 33, 0)), [
    { offset: 1, text: 'ARG!' },
  ]);
});
test('BOMs and incomplete frame headers are not mistaken for MPEG audio', () => {
  assert.match(
    identifyFile(Buffer.from('\ufeff您好测试Example', 'utf16le')),
    /^UTF-16LE 文本（BOM）$/,
  );
  assert.match(
    identifyFile(Buffer.from('\ufeff' + 'A'.repeat(1000), 'utf16le')),
    /^UTF-16LE 文本（BOM）$/,
  );
  assert.match(identifyFile(Uint8Array.of(255, 251, 144, 0)), /MP3/);
  assert.doesNotMatch(identifyFile(Uint8Array.of(255, 255, 255, 255)), /MP3/);
  assert.doesNotMatch(identifyFile(Uint8Array.of(255, 251)), /MP3/);
});
test('PNG tEXt payload and ASCII runs retain their final bytes independently of preview limits', () => {
  const text = Buffer.from('Comment\0' + 'A'.repeat(4096) + '\x80END_SIG', 'latin1');
  const png = Buffer.concat([
    Buffer.from('89504e470d0a1a0a0000000074455874', 'hex'),
    text,
    Buffer.alloc(4),
  ]);
  png.writeUInt32BE(text.length, 8);
  const [chunk] = pngChunks(png);
  assert.equal(chunk.text, text.toString('latin1'));
  assert.deepEqual(
    asciiStrings(text).map((s) => s.text),
    ['Comment', 'A'.repeat(4096), 'END_SIG'],
  );
});
test('WAV headers, clipping and channel interleaving', () => {
  const bytes = wavEncode([Float32Array.of(-1, 1), Float32Array.of(0.5, -0.5)], 8000),
    view = new DataView(bytes.buffer);
  assert.equal(new TextDecoder().decode(bytes.subarray(0, 4)), 'RIFF');
  assert.equal(view.getUint32(4, true), bytes.length - 8);
  assert.equal(view.getUint16(22, true), 2);
  assert.equal(view.getUint32(24, true), 8000);
  assert.equal(view.getInt16(44, true), -32768);
  assert.equal(view.getInt16(46, true), 16384);
  assert.equal(view.getInt16(48, true), 32767);
  const original = Float32Array.of(1, 2, 3);
  assert.deepEqual([...reverseChannels([original])[0]], [3, 2, 1]);
  assert.deepEqual([...original], [1, 2, 3]);
});
test('Morse WAV follows PARIS timing for SOS', () => {
  const bytes = morseAudio('SOS', 18);
  assert.equal((bytes.length - 44) / 2 / 22050, 1.8);
  assert.throws(() => morseAudio('SOS', 0));
});
test('spectrogram distinguishes a real sine wave from silence and bounds frequencies', () => {
  const rate = 8000,
    samples = Float32Array.from({ length: rate }, (_, i) =>
      Math.sin((2 * Math.PI * 1000 * i) / rate),
    );
  const result = spectrogram(samples, rate, { fftSize: 1024, width: 16, height: 65, maxHz: 4000 });
  const row = 48,
    offset = (row * 16 + 8) * 4;
  assert.ok(result.pixels[offset] > 200);
  assert.ok(result.pixels[(20 * 16 + 8) * 4] < 30);
  const silent = spectrogram(new Float32Array(rate), rate, { width: 8, height: 8 });
  assert.ok(silent.pixels[0] < 20);
  assert.throws(() => spectrogram(samples, rate, { minHz: 4000, maxHz: 5000 }));
});
test('长录音的短音与密集 FFT 频点均能出现在频谱中', () => {
  const rate = 48000;
  for (const [seconds, freq, fftSize, start, end] of [
    [90, 1000, 2048, 44.985, 45.015],
    [2, 966.796875, 8192, 0, 2],
  ]) {
    const samples = new Float32Array(seconds * rate);
    for (let i = Math.round(start * rate); i < Math.round(end * rate); i++)
      samples[i] = 0.8 * Math.sin((2 * Math.PI * freq * i) / rate);
    const { pixels, width, height } = spectrogram(samples, rate, { fftSize, maxHz: 12000 });
    const y = Math.round((1 - freq / 12000) * (height - 1));
    const red = (x) => pixels[(y * width + x) * 4];
    assert(red(449) > 95 && red(450) > 95);
    if (start) assert.equal(red(0), 9);
  }
});
test('PCM16 往返完整保留正负采样值和有效端点', () => {
  const pcm = Float32Array.from(
    { length: 65536 },
    (_, i) => (i - 32768) / (i < 32768 ? 32768 : 32767),
  );
  const view = new DataView(wavEncode([pcm], 44100).buffer);
  for (let i = 0; i < pcm.length; i++) assert.equal(view.getInt16(44 + i * 2, true), i - 32768);
});
test('DTMF recognises independently synthesised 1 and 5, and ignores silence', () => {
  const rate = 8000,
    samples = new Float32Array(rate);
  for (let i = 0; i < 1600; i++)
    samples[i] =
      0.3 * Math.sin((2 * Math.PI * 697 * i) / rate) +
      0.3 * Math.sin((2 * Math.PI * 1209 * i) / rate);
  for (let i = 3200; i < 4800; i++)
    samples[i] =
      0.3 * Math.sin((2 * Math.PI * 770 * i) / rate) +
      0.3 * Math.sin((2 * Math.PI * 1336 * i) / rate);
  assert.equal(
    detectDTMF(samples, rate)
      .map((x) => x.digit)
      .join(''),
    '15',
  );
  assert.deepEqual(detectDTMF(new Float32Array(rate), rate), []);
});
test('DTMF recognises repeated 50 ms keys independently of leading silence', () => {
  for (const rate of [8000, 44100, 48000]) {
    for (const lead of [0, 3, 5, 10, 15, 20, 25]) {
      const start = Math.round((rate * lead) / 1000),
        size = Math.round(0.05 * rate),
        samples = new Float32Array(start + 5 * size);
      for (const [k, high] of [1209, 1209, 1336].entries())
        for (let i = 0; i < size; i++) {
          const t = (2 * Math.PI * i) / rate;
          samples[start + k * 2 * size + i] = 0.3 * (Math.sin(770 * t) + Math.sin(high * t));
        }
      const events = detectDTMF(samples, rate);
      assert.equal(events.map((e) => e.digit).join(''), '445');
      assert.ok(Math.abs(events[0].time - lead / 1000) <= 0.006);
      samples.fill(0, start + Math.round(rate * 0.025));
      assert.deepEqual(detectDTMF(samples, rate), []);
    }
  }
});
