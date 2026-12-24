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
for (const rate of [44100, 48000]) {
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
