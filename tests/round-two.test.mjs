import test from 'node:test';
import assert from 'node:assert/strict';
import { detectPitch, theory, segmentsToMelody } from '../public/round2/music-engine.js';
import { compareImages, colorValues } from '../public/round2/image-engine.js';
import {
  listArchive,
  extractArchive,
  createArchive,
  validateArchivePaths,
  crc32,
} from '../public/round2/archive-engine.js';
import { gzipSync } from '../public/vendor/round2/fflate.js';
import {
  coordinate,
  convertPoint,
  decimalFields,
  reversePoint,
  distanceBearing,
  timeValue,
  formatTime,
  dms,
} from '../public/round2/coordinates-engine.js';
import { Midi } from '../public/vendor/round2/midi.js';
import { parseMelody } from '../public/round1/instruments.js';
import { melodyMidi, melodySegments, trackEnd } from '../public/round2/midi-timeline.js';
import { parseScore } from '../public/expansion/score-core.js';
import { crc32 as independentCRC } from 'node:zlib';
import { readSet } from '../public/file-workbench/model.js';

test('ZIP 文件名遵循 UTF-8、校验过的 Unicode 扩展及 CP437，旧中文编码显式选择', async () => {
  // Independent stored ZIP fixture, payload "abc" has the published CRC 352441c2.
  const fixture = (name, flags = 0, extra = Buffer.alloc(0)) => {
    const raw = Buffer.from(name),
      local = Buffer.alloc(30),
      central = Buffer.alloc(46),
      end = Buffer.alloc(22);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(flags, 6);
    local.writeUInt32LE(0x352441c2, 14);
    local.writeUInt32LE(3, 18);
    local.writeUInt32LE(3, 22);
    local.writeUInt16LE(raw.length, 26);
    central.writeUInt32LE(0x02014b50);
    central.writeUInt16LE(flags, 8);
    central.writeUInt32LE(0x352441c2, 16);
    central.writeUInt32LE(3, 20);
    central.writeUInt32LE(3, 24);
    central.writeUInt16LE(raw.length, 28);
    central.writeUInt16LE(extra.length, 30);
    const body = Buffer.concat([local, raw, Buffer.from('abc')]);
    const directory = Buffer.concat([central, raw, extra]);
    end.writeUInt32LE(0x06054b50);
    end.writeUInt16LE(1, 8);
    end.writeUInt16LE(1, 10);
    end.writeUInt32LE(directory.length, 12);
    end.writeUInt32LE(body.length, 16);
    return Buffer.concat([body, directory, end]);
  };
  const cp437 = fixture([0x82, 46, 116, 120, 116]);
  assert.equal(listArchive(cp437).entries[0].name, 'é.txt');
  assert.equal(extractArchive(cp437, 0).name, 'é.txt');
  assert.equal(Buffer.from(extractArchive(cp437, 0).bytes).toString(), 'abc');
  const oldChinese = fixture([0xd6, 0xd0, 46, 116, 120, 116]);
  assert.equal(listArchive(oldChinese).entries[0].legacy, true);
  assert.equal(listArchive(oldChinese, 'gb18030').entries[0].name, '中.txt');
  assert.equal(
    (await readSet([{ name: 'a.zip', bytes: oldChinese }], true, () => {}, 'gb18030'))[0].path,
    '中.txt',
  );
  const utf8 = fixture(Buffer.from('中.txt'), 2048);
  assert.equal(listArchive(utf8).entries[0].legacy, false);
  assert.equal(listArchive(utf8, 'shift_jis').entries[0].name, '中.txt');
  assert.throws(() => listArchive(fixture([255], 2048)));
  const name = Buffer.from('fallback.txt'),
    unicode = Buffer.from('线索.txt');
  const header = Buffer.alloc(9);
  header.writeUInt16LE(0x7075);
  header.writeUInt16LE(5 + unicode.length, 2);
  header[4] = 1;
  header.writeUInt32LE(independentCRC(name), 5);
  assert.equal(
    listArchive(fixture(name, 0, Buffer.concat([header, unicode]))).entries[0].name,
    '线索.txt',
  );
  header[5] ^= 1;
  assert.equal(
    listArchive(fixture(name, 0, Buffer.concat([header, unicode]))).entries[0].name,
    'fallback.txt',
  );
  assert.throws(() => listArchive(fixture(name, 0, Buffer.from([0x75, 0x70, 99, 0]))), /扩展字段/);
});
test('Pitchy finds A4, silence remains rest, Tonal gives actual notes', () => {
  const rate = 44100,
    samples = Float32Array.from(
      { length: rate },
      (_, i) => 0.4 * Math.sin((2 * Math.PI * 440 * i) / rate),
    );
  const segments = detectPitch(samples, rate);
  assert.ok(
    segments.some(
      (s) => s.note === 'A4' && Math.abs(s.frequency - 440) < 1 && s.end - s.start > 0.8,
    ),
  );
  assert.ok(detectPitch(new Float32Array(rate), rate).every((s) => s.note === 'R'));
  assert.deepEqual(theory('chord', 'Am').notes, ['A', 'C', 'E']);
  assert.deepEqual(theory('scale', 'C', 'major').notes, ['C', 'D', 'E', 'F', 'G', 'A', 'B']);
  assert.match(theory('notes', 'C4 E4 G4').text, /261.626/);
  assert.equal(
    segmentsToMelody(
      [
        { start: 0, end: 0.5, note: 'A4' },
        { start: 0.5, end: 1, note: 'R' },
      ],
      120,
    ),
    'A4:1 R:1',
  );
});
test('Pitchy covers low tones at high sample rates without gaps or trailing padding', () => {
  for (const rate of [44100, 48000, 96000, 192000]) {
    for (const hz of [50, 60, 65, 82, 110, 440]) {
      const samples = Float32Array.from(
        { length: rate },
        (_, i) => 0.45 * Math.sin((2 * Math.PI * hz * i) / rate + 0.8),
      );
      const segments = detectPitch(samples, rate);
      assert.equal(segments.length, 1, `${hz} Hz at ${rate}`);
      assert.equal(segments[0].start, 0);
      assert.equal(segments[0].end, 1);
      assert.notEqual(segments[0].midi, null);
      assert.ok(Math.abs(segments[0].frequency - hz) < 0.2);
    }
  }
});
test('MIDI serializes real note times and tempo', () => {
  const midi = new Midi();
  midi.header.setTempo(120);
  midi.addTrack().addNote({ name: 'C4', time: 0.5, duration: 1, velocity: 0.8 });
  const parsed = new Midi(midi.toArray());
  assert.equal(parsed.tracks[0].notes[0].name, 'C4');
  assert.equal(parsed.tracks[0].notes[0].time, 0.5);
  assert.equal(parsed.tracks[0].notes[0].duration, 1);
});
test('MIDI keeps trailing rests, empty measures and total beat positions in both editors', () => {
  for (const sequence of ['A4:1 R:2', 'R:2 A4:1', 'R:3', 'R:1 A4:1 R:1']) {
    for (const notes of [parseMelody(sequence), parseScore(sequence).events]) {
      const bytes = melodyMidi(notes, 120),
        parsed = new Midi(bytes),
        track = parsed.tracks[0];
      assert.equal(track.name, 'ARG Melody');
      assert.equal(track.endOfTrackTicks, 1440);
      assert.equal(parsed.header.ticksToSeconds(trackEnd(track)), 1.5);
      assert.equal(segmentsToMelody(melodySegments(track, parsed.header), 120), sequence);
      if (sequence === 'A4:1 R:2') {
        assert.equal(track.durationTicks, 480);
        assert.deepEqual([...bytes.slice(-5)], [0x87, 0x40, 0xff, 0x2f, 0]);
      }
    }
  }
  const long = new Midi(melodyMidi(parseScore('R:32 R:32').events, 100));
  assert.equal(long.tracks[0].endOfTrackTicks, 64 * 480);
});
test('MIDI uses integer ticks before quantization and accepts the full note range', () => {
  const file = new Midi();
  file.header.setTempo(120);
  for (let pitch = 0; pitch <= 127; pitch++) {
    const track = file.addTrack().addNote({ midi: pitch, ticks: 0, durationTicks: 960 });
    const text = segmentsToMelody(melodySegments(track, file.header), 120);
    const roundTrip = new Midi(melodyMidi(parseMelody(text), 120));
    assert.equal(roundTrip.tracks[0].notes[0].midi, pitch);
  }
  for (const note of ['Cb-1', 'G#9', 'B9']) assert.throws(() => parseMelody(note), /MIDI/);
  for (const start of [240, 470, 479, 480]) {
    const track = file
      .addTrack()
      .addNote({ midi: 69, ticks: 0, durationTicks: 480 })
      .addNote({ midi: 69, ticks: start, durationTicks: 480 });
    if (start < 480) assert.throws(() => melodySegments(track, file.header), /重叠/);
    else assert.equal(melodySegments(track, file.header).length, 2);
  }
});
test('Image comparison and color conversions use exact pixel values', () => {
  const a = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255]),
    b = new Uint8ClampedArray([0, 0, 0, 255, 0, 255, 0, 255]);
  assert.deepEqual(
    [...compareImages(a, b, 2, 1, 'difference').pixels],
    [255, 0, 0, 255, 0, 0, 0, 255],
  );
  assert.equal(compareImages(a, b, 2, 1, 'perceptual', 0.5, 0.1).changed, 1);
  assert.equal(compareImages(a, a, 2, 1, 'perceptual').changed, 0);
  assert.throws(() => compareImages(a, b, 1, 1, 'xor'), /尺寸/);
  assert.match(colorValues([255, 0, 0, 128]), /HEX #ff0000/);
  assert.match(colorValues([255, 0, 0, 128]), /Alpha 0.502/);
  for (const alpha of [0, 128, 255]) {
    const report = colorValues([128, 16, 32, alpha]);
    assert.ok(report.includes('Alpha ' + (alpha / 255).toFixed(3)));
    assert.equal(
      report
        .split('\n')
        .find((row) => row.startsWith('HSL '))
        .split(', ').length,
      3,
    );
  }
});
test('ZIP 输出同时核对文件名和每级父目录，保留合法的公共目录', () => {
  for (const names of [
    ['root', 'root/f.txt'],
    ['x/y/z.txt', 'X'],
    ['a\\b', 'A/b'],
    ['out.txt.sha256.txt/leaf.txt.sha256.txt', 'out.txt.sha256.txt'],
  ]) {
    assert.throws(() => validateArchivePaths(names), /冲突/);
    assert.throws(() => validateArchivePaths(names.reverse()), /冲突/);
  }
  validateArchivePaths(['a', 'ab/b', 'ab/c', 'd/a']);
  assert.throws(
    () => createArchive(['A.md', 'a.md'].map((name) => ({ name, bytes: new Uint8Array() }))),
    /冲突/,
  );
});
test('flattened ZIP downloads distinguish equal names by original directory index', () => {
  const zip = createArchive([
    { name: 'one.txt', bytes: Buffer.from('ONE') },
    { name: 'two.txt', bytes: Buffer.from('TWO') },
  ]);
  for (
    let offset = Buffer.from(zip).indexOf('two.txt');
    offset >= 0;
    offset = Buffer.from(zip).indexOf('two.txt')
  )
    zip.set(Buffer.from('one.txt'), offset);
  assert.deepEqual(
    listArchive(zip).entries.map((e) => e.name),
    ['one.txt', 'one.txt'],
  );
  const first = extractArchive(zip, 0),
    second = extractArchive(zip, 1);
  assert.equal(first.name, '条目1-one.txt');
  assert.equal(second.name, '条目2-one.txt');
  assert.equal(Buffer.from(first.bytes).toString(), 'ONE');
  assert.equal(Buffer.from(second.bytes).toString(), 'TWO');
});
test('ZIP and GZIP round trips, corruption and bounds fail explicitly', () => {
  const text = new TextEncoder().encode('ARG 第二轮'),
    zip = createArchive([{ name: '线索.txt', bytes: text }]);
  const list = listArchive(zip);
  assert.equal(list.entries[0].name, '线索.txt');
  assert.deepEqual(extractArchive(zip, 0).bytes, text);
  assert.deepEqual(extractArchive(gzipSync(text), 0).bytes, text);
  const broken = zip.slice();
  broken[30 + new DataView(zip.buffer).getUint16(26, true)] ^= 255;
  assert.throws(() => extractArchive(broken, 0));
  assert.throws(() => listArchive(new Uint8Array(2)), /目录/);
  assert.throws(
    () =>
      createArchive([
        { name: 'a', bytes: text },
        { name: 'a', bytes: text },
      ]),
    /同名/,
  );
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  const huge = zip.slice(),
    v = new DataView(huge.buffer);
  for (let i = 0; i < huge.length - 46; i++)
    if (v.getUint32(i, true) === 0x02014b50) {
      v.setUint32(i + 24, 33 * 1024 * 1024, true);
      break;
    }
  assert.throws(() => extractArchive(huge, 0), /32 MB/);
});
test('Coordinates round-trip UTM/MGRS/geohash and hemisphere notation', () => {
  const seconds = coordinate('10°0′30″N', true);
  for (const input of ['10°30″N', '10°30"N', '10D30SN', '10 0 30 N'])
    assert.equal(coordinate(input, true), seconds);
  assert.equal(coordinate('10°30′N', true), 10.5);
  assert.equal(coordinate('10°30″W', false), -seconds);
  assert.equal(distanceBearing(10, 0, seconds, 0).distance.toFixed(3), '0.927');
  assert.throws(() => coordinate('10°60″N', true));
  assert.equal(coordinate('39°54′0″N', true), 39.9);
  assert.equal(coordinate('0°30′0″S', true), -0.5);
  assert.equal(coordinate('116.4E', false), 116.4);
  assert.throws(() => coordinate('39N', false), /纬度/);
  assert.throws(() => coordinate('91', true));
  const point = convertPoint(39.9, 116.4);
  assert.equal(point.zone, 50);
  const utm = reversePoint('utm', `50 N ${point.utm[0]} ${point.utm[1]}`);
  assert.ok(Math.abs(utm.lat - 39.9) < 1e-6);
  for (const type of ['mgrs', 'geohash'])
    assert.ok(Math.abs(reversePoint(type, point[type]).lat - 39.9) < 1e-4);
  assert.equal(convertPoint(-33.86, 151.2).hemisphere, 'S');
  assert.equal(convertPoint(89, 10).utm, null);
  assert.match(dms(12.999999999, false), /^13°0′0.000″E$/);
  const distance = distanceBearing(0, 0, 0, 1);
  assert.ok(Math.abs(distance.distance - 111.195) < 0.001);
  assert.equal(distance.bearing, 90);
});
test('UTM 毫米值反解保留分界线，精度足以区分邻带时不强行移回', () => {
  for (const [lat, lon, code] of [
    [0, 0, '31 N 166021.443 0.000'],
    [0, 3, '31 N 500000.000 0.000'],
    [-40, -180, '1 S 243900.352 5567930.943'],
    [40, 180, '60 N 756099.648 4432069.057'],
    [-67.7, -180, '1 S 373004.910 2487505.443'],
    [60, 3, '32 N 165640.332 6666593.572'],
    [72, 9, '33 N 293363.504 7999233.637'],
    [72, 21, '35 N 293363.504 7999233.637'],
    [72, 33, '37 N 293363.504 7999233.637'],
    [84, 21, '35 N 430104.523 9331736.903'],
  ]) {
    const p = reversePoint('utm', code);
    assert.equal(p.lon, lon, code);
    assert.ok(Math.abs(p.lat - lat) < 1e-8, code);
    assert.equal([p.zone, p.hemisphere, ...p.utm.map((v) => v.toFixed(3))].join(' '), code);
    assert.equal(p.mgrs, convertPoint(lat, lon).mgrs, code);
  }
  assert.equal(reversePoint('utm', '31 N 166021.4430 0.0000').zone, 30);
  assert.equal(reversePoint('utm', '31 N 166021.442 0.000').zone, 30);
  assert.ok(reversePoint('utm', '31 N 166021.444 0.000').lon > 0);
  assert.match(convertPoint(0, 179.99999999999997).mgrs, /^60N/);
  assert.match(convertPoint(-1e-15, -1e-15).mgrs, /^30M/);
});
test('UTM 舍入范围跨越分带线时，回填保持在原带的有效一侧', () => {
  for (const [code, inside] of [
    ['30 N 833978.557 0.000', (p) => p.lon < 0 && p.lat === 0],
    ['20 S 817706.114 8007242.527', (p) => p.lon < -60],
    ['31 N 569895.477 9331736.903', (p) => p.lon < 9 && p.lat <= 84],
    ['31 N 687071.439 6210141.327', (p) => p.lat < 56 && p.lon < 6],
    ['32 N 216608.082 7109921.518', (p) => p.lat < 64],
    ['34 N 431030.463 7990077.472', (p) => p.lat < 72],
    ['6 N 726647.4744 5246535.2151', (p) => p.lon < -144],
    ['6 N 833978.55691946 0.00000000', (p) => p.lon < -144],
  ]) {
    const p = reversePoint('utm', code);
    assert.ok(inside(p), code);
    const digits = code.split(' ')[2].split('.')[1].length;
    assert.equal([p.zone, p.hemisphere, ...p.utm.map((v) => v.toFixed(digits))].join(' '), code);
    const [lat, lon] = decimalFields(p);
    const next = convertPoint(coordinate(lat, true), coordinate(lon, false));
    assert.equal(next.zone, p.zone, code);
    assert.equal(next.mgrs, p.mgrs, code);
    assert.equal(next.geohash, p.geohash, code);
  }
  assert.equal(reversePoint('utm', '30 N 833978.5570 0.0000').zone, 31);
});
test('坐标回填保留显式零度方向与边缘格，普通零度仍取北纬东经', () => {
  const zero = convertPoint(coordinate('0S', true), coordinate('0W', false));
  assert.deepEqual(decimalFields(zero), ['-0.00000000', '-0.00000000']);
  assert.equal(dms(zero.lat, true), '0°0′0.000″S');
  assert.equal(dms(zero.lon, false), '0°0′0.000″W');
  assert.equal(zero.utm[1], 10000000);
  assert.equal(reversePoint('utm', '31 S 500000 10000000').lat, -0);
  assert.equal(reversePoint('utm', '31 N 500000 0').lat, 0);
  assert.deepEqual(decimalFields(convertPoint(0, 0)), ['0.00000000', '0.00000000']);
  assert.equal(dms(0, true), '0°0′0.000″N');
  assert.equal(dms(0, false), '0°0′0.000″E');
  const hash = reversePoint('geohash', 'xuxgpyxbpc');
  assert.equal(dms(+decimalFields(hash)[0], true), '25°52′32.007″N');
  const center = reversePoint('mgrs', '31NEA0000000000');
  assert.deepEqual(
    center.utm.map((v) => v.toFixed(3)),
    ['500000.500', '0.500'],
  );
  for (const code of ['30CWS5813216915', '31CDM', '31DEA0011', '60XXE0343391508']) {
    const p = reversePoint('mgrs', code);
    const [lat, lon] = decimalFields(p);
    const next = convertPoint(coordinate(lat, true), coordinate(lon, false));
    assert.equal(next.mgrs, p.mgrs, code);
    assert.equal(next.geohash, p.geohash, code);
    assert.deepEqual(
      next.utm.map((v) => v.toFixed(3)),
      p.utm.map((v) => v.toFixed(3)),
      code,
    );
  }
});
test('MGRS checks the actual grid, including neighbouring bands and clipped boundary cells', () => {
  for (const code of [
    '00SMA0000000000',
    '61SMA0000000000',
    '32XNU2333528498',
    '31NZA0000000000',
    '50SMK1234567890',
    '38VMS',
    '33JYX',
  ])
    assert.throws(() => reversePoint('mgrs', code), /MGRS/, code);
  for (const code of ['15SWC8081751205', '01TBK6355387329', '38VLS', '38WLS', '31NAA']) {
    const point = reversePoint('mgrs', code);
    assert.ok(point.mgrs.startsWith(code.replace(/^0/, '')), code);
  }
  for (const lat of [-80, -72, 0, 45, 56, 62, 64, 72, 80, 84]) {
    for (const lon of [-180, -179.99999, 0, 3, 9, 21, 33, 42, 179.99999, 180]) {
      const p = convertPoint(lat, lon);
      const utm = [p.zone, p.hemisphere, ...p.utm.map((n) => n.toFixed(3)), '米'].join(' ');
      for (const [format, code] of [
        ['utm', utm],
        ['mgrs', p.mgrs],
      ]) {
        const r = reversePoint(format, code);
        assert.ok(distanceBearing(lat, lon, r.lat, r.lon).distance < 0.001, code);
        if (format === 'mgrs') assert.equal(r.mgrs, code);
      }
    }
  }
  assert.throws(() => reversePoint('utm', '31 N 500000 9328094'), /纬度/);
});
test('Time offsets, epoch units, leap years, Julian day and DST', () => {
  assert.equal(timeValue('iso', '1970-01-01T08:00:00+08:00'), 0);
  assert.equal(timeValue('jd', '2440587.5'), 0);
  assert.equal(timeValue('mjd', '40587'), 0);
  assert.equal(timeValue('milliseconds', '1234'), 1234);
  assert.equal(timeValue('seconds', '1.234'), 1234);
  const ancient = formatTime(timeValue('jd', '1000000'), 'UTC');
  assert.match(ancient.iso, /^-001975-/);
  assert.match(ancient.local, /公元前1976/);
  assert.equal(timeValue('iso', ancient.iso), ancient.milliseconds);
  assert.match(formatTime(timeValue('iso', '0000-01-01T00:00Z'), 'UTC').local, /公元前1/);
  assert.match(formatTime(timeValue('iso', '0001-01-01T00:00Z'), 'UTC').local, /公元1/);
  assert.throws(() => timeValue('iso', '-000001-02-29T00:00Z'), /不存在/);
  assert.throws(() => timeValue('iso', '2026-10-08T24:00:00Z'), /不存在/);
  assert.throws(() => timeValue('iso', '2026-02-29T12:00:00Z'), /不存在/);
  assert.throws(() => timeValue('iso', '2026-10-08T12:00:00'), /时区/);
  assert.match(
    formatTime(timeValue('iso', '2026-07-01T12:00:00Z'), 'America/New_York').local,
    /GMT-04:00/,
  );
  assert.match(
    formatTime(timeValue('iso', '2026-01-01T12:00:00Z'), 'America/New_York').local,
    /GMT-05:00/,
  );
});

test('Streaming decompression stops a small archive at the actual output cap', () => {
  const packed = gzipSync(new Uint8Array(33 * 1024 * 1024));
  assert.ok(packed.length < 40000);
  assert.throws(() => extractArchive(packed, 0), /解压内容超过 32 MB/);
});
