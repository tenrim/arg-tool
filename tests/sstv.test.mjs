import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeSstv } from '../public/sstv/decoder.js';
import { SSTV_MODES } from '../public/sstv/modes.js';
import { robot36, waveform } from './fixtures/sstv.mjs';

function pixel(frame, x, y, expected, tolerance = 12) {
  const actual = new Uint8Array(frame.imageData, 4 * (frame.width * y + x), 4);
  assert.ok(
    expected.every((v, i) => Math.abs(actual[i] - v) <= tolerance) && actual[3] === 255,
    frame.mode + ' (' + x + ',' + y + '): ' + actual + ' vs ' + expected,
  );
}
for (const rate of [6000, 6100, 7200, 7999, 8000, 44100, 48000]) {
  test('Robot 36 auto locks at ' + rate + ' Hz and follows clock drift', () => {
    const result = decodeSstv(robot36(rate, rate === 44100 ? 32 : 0));
    assert.deepEqual(
      [result.mode, result.via, result.width, result.height],
      ['R36', 'VIS 8', 320, 240],
    );
    for (const y of [0, 1, 120, 238, 239]) {
      pixel(result, 80, y, [255, 0, 0]);
      pixel(result, 240, y, [0, 0, 255]);
    }
  });
}
test('6 kHz Robot 36 色条保持平稳，手动与自动均不改动原始录音', () => {
  const recording = robot36(6000);
  const original = recording.samples.slice();
  for (const mode of ['auto', 'R36']) {
    const result = decodeSstv({ ...recording, mode });
    assert.equal(result.height, 240);
    for (let y = 0; y < 240; y++) {
      for (const x of [16, 54, 86, 127]) pixel(result, x, y, [255, 0, 0], 3);
      for (const x of [180, 218, 245, 291]) pixel(result, x, y, [0, 0, 255], 3);
    }
    assert.deepEqual(recording.samples, original);
  }
});
test('clipped Robot 36 can recover without VIS, correct odd line phase and report partial height', () => {
  const pcm = robot36(12000);
  for (const mode of ['auto', 'R36']) {
    const result = decodeSstv({ ...pcm, mode, start: 1.05 });
    assert.equal(result.mode, 'R36');
    assert.equal(result.height, 238);
    pixel(result, 80, 0, [255, 0, 0]);
    pixel(result, 240, 237, [0, 0, 255]);
  }
  const samples = new Float32Array(7 * 12000);
  samples.set(pcm.samples.subarray(0, Math.round(3.943 * 12000)));
  const partial = decodeSstv({ samples, sampleRate: 12000 });
  assert.deepEqual([partial.height, partial.expected], [20, 240]);
});
test('forced selection ignores contradictory VIS and never changes to the detected mode', () => {
  const pcm = robot36(12000);
  const wrong = waveform(12000, 1);
  wrong.tone(0, 33);
  wrong.header(44);
  pcm.samples.set(wrong.pcm().samples);
  const frame = decodeSstv({ ...pcm, mode: 'R36' });
  assert.equal(frame.mode, 'R36');
  assert.equal(frame.estimated, false);
  pixel(frame, 80, 239, [255, 0, 0]);
  const forced = decodeSstv({ ...pcm, mode: 'PD120' });
  assert.equal(forced.mode, 'PD120');
  assert.equal(forced.estimated, true);
  assert.throws(() => decodeSstv({ ...pcm, mode: 'unknown' }), /未知/);
});
test('manual fixed rate can draw missing syncs while automatic detection remains strict', () => {
  const w = waveform(12000, 2);
  for (let i = 0; i < 10; i++) {
    w.tone(1500, 12);
    w.tone(1738, 88);
    w.tone(1900, 6);
    w.tone(i % 2 ? 1767 : 2300, 44);
  }
  assert.throws(() => decodeSstv(w.pcm()), /未检测/);
  const frame = decodeSstv({ ...w.pcm(), mode: 'R36' });
  assert.equal(frame.estimated, true);
  assert.equal(frame.height, 10);
  pixel(frame, 80, 9, [255, 0, 0]);
});
test('silence, a lone tone, bad start and unsupported VIS do not return an image', () => {
  const w = waveform(12000, 6);
  w.tone(0, 1000);
  assert.throws(() => decodeSstv(w.pcm()), /未检测/);
  w.tone(1900, 1000);
  assert.throws(() => decodeSstv({ ...w.pcm(), mode: 'R36' }), /行同步/);
  assert.throws(() => decodeSstv({ ...w.pcm(), start: 3 }), /起点/);
  w.header(118);
  w.tone(1500, 500);
  assert.throws(() => decodeSstv(w.pcm()), /VIS 118/);
});

// Short signals exercise each table entry, including the RGB/GBR order,
// paired lines and extended and narrow VIS. They check table consistency,
// not independent interoperability of the historical modes.
function probe(m, lines = 10) {
  const { tone, header, pcm } = waveform(12000, 10 + (lines * m.period) / 1000);
  if (m.vis !== null) header(m.vis);
  if (m.avt) {
    const flag = m.id.startsWith('AVT24') ? 2 : m.id.startsWith('AVT90') ? 5 : 3;
    const swing = m.avtNarrow ? 200 : 300;
    for (let n = 0; n < 32; n++) {
      const byte = flag * 32 + n;
      const word = byte * 256 + (255 - byte);
      tone(1900, 9.7646);
      for (let i = 15; i >= 0; i--) tone(1900 + ((word >> i) & 1 ? swing : -swing), 9.7646);
    }
    tone(1500, 0.305);
  }
  for (let y = 0; y < lines; y++) {
    const data = { R: 255, G: 0, B: 0, Y: 76, V: 255, U: 85, Z: 110, C: y % 2 ? 85 : 255, D: 128 };
    if (lines > 10) data.R = Math.floor(y / 60) * 200;
    const sync = () => {
      tone(m.narrow ? 1900 : 1200, m.sync);
      tone(m.narrow ? 2044 : 1500, m.porch);
    };
    if (!m.scottie) sync();
    for (const [j, ms] of m.times.entries()) {
      if (m.scottie && j === 2) sync();
      else if (m.scottie || j > 0)
        tone(m.subsync ? 1200 : m.order === 'YC' && y % 2 ? 2300 : 1500, m.gap);
      const v = data[m.order[j]];
      tone(m.narrow ? 2044 + v : m.avtNarrow ? 1700 + (400 * v) / 255 : 1500 + (800 * v) / 255, ms);
    }
    if ((m.order === 'GBR' && !m.scottie && !m.subsync) || /^P[357]$/.test(m.id)) tone(1500, m.gap);
  }
  return pcm();
}
test('analog mode catalogue includes all receive families and decodes short scans', () => {
  assert.equal(new Set(SSTV_MODES.map((m) => m.id)).size, 87);
  for (const m of SSTV_MODES) {
    const frame = decodeSstv({ ...probe(m), mode: m.vis === null ? m.id : 'auto' });
    assert.deepEqual([frame.mode, frame.width, frame.height], [m.id, m.width, 10 * m.rows], m.id);
    pixel(frame, m.width / 2, 2, m.order === 'Y' ? [76, 76, 76] : [255, 0, 0], 20);
    if (m.order === 'YVUZ') pixel(frame, m.width / 2, 3, [255, 34, 34], 20);
  }
});
test('AVT 24 narrow QRM reconstructs alternating fields in display order', () => {
  const mode = SSTV_MODES.find((m) => m.id === 'AVT24-N-QRM');
  const frame = decodeSstv(probe(mode, 120));
  assert.equal(frame.height, 120);
  for (const y of [0, 1, 118, 119]) pixel(frame, 64, y, [y % 2 ? 200 : 0, 0, 0]);
});
test('静音不补成扫描行，真实黑色音调和完整的行组仍能保留', () => {
  for (const [id, expected] of [
    ['AVT24', 10],
    ['AVT24-N-QRM', 10],
    ['R36', 8],
    ['R72', 9],
    ['M1', 9],
    ['PD50', 18],
    ['BW24', 9],
  ]) {
    const m = SSTV_MODES.find((v) => v.id === id);
    const { samples, sampleRate } = probe(m);
    // Preserve the last sync pulse, but remove the image that follows it.
    const cut = m.avt
      ? samples
      : samples.slice(0, Math.round((910 + 9 * m.period + m.sync + 1) * 12));
    const padded = new Float32Array(cut.length + sampleRate * 24);
    padded.set(cut);
    const short = decodeSstv({ samples: cut, sampleRate });
    const tail = decodeSstv({ samples: padded, sampleRate });
    assert.equal(short.height, expected, id);
    assert.equal(tail.height, expected, id);
    assert.deepEqual(tail.imageData, short.imageData, id);
    padded[padded.length - 1] = 0.01;
    assert.equal(decodeSstv({ samples: padded, sampleRate }).height, expected, id);
    if (m.avt) pixel(tail, 60, 9, [255, 0, 0]);
  }
});
test('无 VIS 的 Scottie 手动锁定跳过起始同步，保留首行和末行', () => {
  for (const [mode, rate, delay, scan] of [
    ['S1', 12000, 47, 138.24],
    ['S2', 44100, 0, 88.064],
  ]) {
    const { tone, pcm } = waveform(rate, 112);
    tone(0, delay);
    tone(1200, 9);
    for (let y = 0; y < 256; y++) {
      for (const key of 'GBR') {
        if (key === 'R') tone(1200, 9);
        tone(1500, 1.5);
        tone(key === (y === 0 ? 'G' : y === 255 ? 'B' : 'R') ? 2300 : 1500, scan);
      }
    }
    const manual = decodeSstv({ ...pcm(), mode });
    assert.equal(manual.mode, mode);
    assert.equal(manual.estimated, false);
    assert.equal(manual.height, 256);
    assert.deepEqual(manual.imageData, decodeSstv(pcm()).imageData);
    pixel(manual, 100, 0, [0, 255, 0]);
    pixel(manual, 100, 110, [255, 0, 0]);
    pixel(manual, 100, 255, [0, 0, 255]);
  }
});
test('无信号头缺一处同步不会丢掉前段或把 Martin 1 判为 Martin 3', () => {
  const { samples, sampleRate } = robot36(12000);
  const body = samples.slice(Math.round(943 * 12));
  const missing = Math.round(108 * 149.98 * 12);
  body.fill(0, missing, missing + 9 * 12);
  const robot = decodeSstv({ samples: body, sampleRate });
  assert.deepEqual([robot.mode, robot.height], ['R36', 240]);
  pixel(robot, 80, 108, [255, 0, 0]);
  pixel(robot, 240, 109, [0, 0, 255]);
  const { tone, pcm } = waveform(12000, 116);
  for (let y = 0; y < 256; y++) {
    tone(y === 108 ? 1500 : 1200, 4.862);
    tone(1500, 0.572);
    for (const key of 'GBR') {
      tone(key === (y < 109 ? 'G' : 'B') ? 2300 : 1500, 146.432);
      tone(1500, 0.572);
    }
  }
  const martin = decodeSstv(pcm());
  assert.deepEqual([martin.mode, martin.height], ['M1', 256]);
  for (const y of [0, 108]) pixel(martin, 160, y, [0, 255, 0]);
  for (const y of [109, 255]) pixel(martin, 160, y, [0, 0, 255]);
  // An entire silent row separates two recordings and must not be bridged.
  const start = Math.round(160 * 446.446 * 12);
  pcm().samples.fill(0, start, Math.round(161 * 446.446 * 12));
  assert.equal(decodeSstv({ ...pcm(), mode: 'M1' }).height, 160);
});
test('VIS 8 的最高位翻转不阻断行同步推测；有效 AVT 仍须有倒计时', () => {
  const recording = robot36(12000);
  const bit = waveform(12000, 0.03);
  bit.tone(1100, 30);
  // Seventh data bit only. Retain the original parity and merged stop/sync.
  recording.samples.set(bit.pcm().samples, (33 + 610 + 30 + 6 * 30) * 12);
  const result = decodeSstv(recording);
  assert.deepEqual([result.mode, result.height, result.via], ['R36', 240, '行同步推测']);
  assert.deepEqual(result.imageData, decodeSstv({ ...recording, mode: 'R36' }).imageData);
  const w = waveform(12000, 5);
  w.header(72);
  w.tone(1500, 2000);
  assert.throws(() => decodeSstv(w.pcm()), /AVT 倒计时/);
});
test('FAX480 skips the optional 244 Hz preamble and twenty white phasing rows', () => {
  const { tone, header, pcm } = waveform(12000, 16);
  header(85);
  for (let i = 0; i < 1220; i++) {
    tone(1500, 2.048);
    tone(2300, 2.048);
  }
  for (let i = 0; i < 30; i++) {
    tone(1200, 5.12);
    tone(i < 20 ? 2300 : 1900, 262.144);
  }
  const frame = decodeSstv(pcm());
  assert.equal(frame.height, 10);
  pixel(frame, 256, 0, [128, 128, 128]);
});
