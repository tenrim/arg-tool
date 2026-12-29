import assert from 'node:assert/strict';
import { readFile, writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from '../test-tools/node_modules/playwright/index.mjs';
import { startBrowserTestSite } from './browser-test-site.mjs';
import { chooseNativeTask } from './browser-navigation.mjs';
const dir = await mkdtemp(join(tmpdir(), 'ffmpeg-editing-'));
console.log('FFmpeg editing', dir);
const ff = (args) =>
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], {
    maxBuffer: 16 * 1024 * 1024,
  });
ff([
  '-f',
  'lavfi',
  '-i',
  'testsrc2=s=64x48:r=10:d=4',
  '-f',
  'lavfi',
  '-i',
  'aevalsrc=0.2*sin(2*PI*440*t)|0.2*sin(2*PI*880*t):s=8000:d=4',
  '-map',
  '0:v',
  '-map',
  '1:a',
  '-c:v',
  'libx264',
  '-preset',
  'ultrafast',
  '-c:a',
  'pcm_s16le',
  `${dir}/first.mkv`,
]);
ff(['-f', 'lavfi', '-i', 'color=red:s=32x32:r=10:d=2', '-c:v', 'libx264', `${dir}/second.mkv`]);
ff(['-f', 'lavfi', '-i', 'sine=frequency=220:sample_rate=8000:duration=1', `${dir}/tone.wav`]);
ff([
  '-f',
  'lavfi',
  '-i',
  'color=black:s=64x48:r=10:d=2',
  '-f',
  'lavfi',
  '-i',
  'testsrc2=s=64x48:r=10:d=2',
  '-f',
  'lavfi',
  '-i',
  'color=red:s=64x48:r=10:d=2',
  '-f',
  'lavfi',
  '-i',
  String.raw`aevalsrc=if(between(t\,2\,4)\,0.2*sin(2*PI*440*t)\,0):s=8000:d=6`,
  '-filter_complex',
  '[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]',
  '-map',
  '[v]',
  '-map',
  '3:a',
  '-c:v',
  'libx264',
  '-preset',
  'ultrafast',
  '-c:a',
  'pcm_s16le',
  `${dir}/anomalies.mkv`,
]);
const input = await Promise.all(
  ['first.mkv', 'second.mkv', 'tone.wav', 'anomalies.mkv'].map(async (name) => ({
    name,
    data: (await readFile(`${dir}/${name}`)).toString('base64'),
  })),
);
const site = await startBrowserTestSite();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const page = await browser.newPage();
const errors = [],
  outside = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.route('**/*', (route) => {
  if (route.request().url() === site.base + '/__editing')
    return route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><title>Media editing</title>',
    });
  if (
    !route
      .request()
      .url()
      .startsWith(site.base + '/')
  ) {
    outside.push(route.request().url());
    return route.abort();
  }
  return route.continue();
});
async function run(options, files = [input[0]]) {
  const r = await page.evaluate(
    async ({ options, files }) => {
      const { mediaJob } = await import('/video/runtime.js');
      const task = mediaJob();
      try {
        const r = await task.run(
          files.map(
            (f) => new File([Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0))], f.name),
          ),
          options,
        );
        return {
          report: r.report,
          times: r.times,
          files: await Promise.all(
            r.files.map(async (f) => {
              const b = new Uint8Array(await f.arrayBuffer());
              let s = '';
              for (let i = 0; i < b.length; i += 32768)
                s += String.fromCharCode(...b.subarray(i, i + 32768));
              return { name: f.name, data: btoa(s) };
            }),
          ),
        };
      } catch (e) {
        return { error: e.message, logs: e.logs };
      } finally {
        task.cancel();
      }
    },
    { options, files },
  );
  return r;
}
let serial = 0;
async function saved(result) {
  assert(!result.error, result.error + '\n' + result.logs?.slice(-5000));
  return Promise.all(
    result.files.map(async (f) => {
      const path = `${dir}/${++serial}-${f.name}`;
      await writeFile(path, Buffer.from(f.data, 'base64'));
      return path;
    }),
  );
}
const probe = (path) =>
  JSON.parse(
    execFileSync('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', path], {
      encoding: 'utf8',
    }),
  );
const seconds = (path) => Number(probe(path).format.duration);
const pcm = (path, extra = []) => {
  const b = ff([
    '-i',
    path,
    ...extra,
    '-f',
    'f32le',
    '-c:a',
    'pcm_f32le',
    '-ar',
    '8000',
    '-ac',
    '1',
    'pipe:1',
  ]);
  return Array.from({ length: b.length / 4 }, (_, i) => b.readFloatLE(i * 4));
};
const energy = (a) => a.reduce((s, x) => s + x * x, 0) / a.length;
const amplitude = (a, hz) =>
  Math.hypot(
    ...['sin', 'cos'].map(
      (fn) => a.reduce((s, x, i) => s + x * Math[fn]((2 * Math.PI * hz * i) / 8000), 0) / a.length,
    ),
  );
async function verifyClipEnds() {
  const file = async (name) => ({
    name,
    data: (await readFile(join(dir, name))).toString('base64'),
  });
  const short = join(dir, 'short.wav');
  ff(['-i', join(dir, 'tone.wav'), '-af', 'atrim=end_sample=1600', short]);
  const source = [await file('short.wav')];
  const samples = pcm(short);
  assert.equal(samples.length, 1600);
  const cut = (start, duration) => ({
    mode: 'audio',
    audioFormat: 'wav',
    track: '1',
    range: 'clip',
    start,
    duration,
  });
  for (const [start, duration] of [
    [0, 0.2],
    [0.1, 0.1],
  ]) {
    const [result] = await saved(await run(cut(start, duration), source));
    assert.deepEqual(pcm(result), samples.slice(start * 8000));
  }
  for (const [start, duration] of [
    [0.1, 0.100125],
    [0.1, 0.19],
    [0, 0.3],
  ]) {
    const result = await run(cut(start, duration), source);
    assert.match(result.error, /片段终点超出媒体时长/);
    assert.equal(result.files, undefined);
  }
  // A 0.2 s track starts at 0.05 s in a 0.3 s movie. Selecting [0.1, 0.3)
  // preserves the final 0.15 s of sound and the movie's 0.05 s silent tail.
  ff([
    '-f',
    'lavfi',
    '-i',
    'color=black:s=64x48:r=10:d=0.3',
    '-itsoffset',
    '0.05',
    '-i',
    short,
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-c:a',
    'copy',
    join(dir, 'short-track.mov'),
  ]);
  const movie = [await file('short-track.mov')];
  const conversion = { ...cut(0.1, 0.2), mode: 'native', format: 'wav' };
  const [tail] = await saved(await run(conversion, movie));
  assert.deepEqual(pcm(tail), samples.slice(400).concat(Array(400).fill(0)));
  console.log('PASS exact WAV clip boundaries and shorter delayed track within container');
}
async function verifyDelayedAudio() {
  // MOV stores the stream length separately from its start on the playback clock.
  ff([
    '-i',
    dir + '/first.mkv',
    '-itsoffset',
    '1',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=600:sample_rate=8000:duration=3',
    '-map',
    '0:v',
    '-map',
    '1:a',
    '-c:v',
    'copy',
    '-c:a',
    'pcm_s16le',
    dir + '/late.mov',
  ]);
  const late = { name: 'late.mov', data: (await readFile(dir + '/late.mov')).toString('base64') };
  const at = (samples, t) => energy(samples.slice(t * 8000, t * 8000 + 800));
  for (const [options, files, silent, tone] of [
    [{ mode: 'reverse', keepAudio: true }, [late], 3.5, 0.25],
    [{ mode: 'speed', speed: 2 }, [late], 0.2, 0.8],
    [{ mode: 'concat' }, [late, input[1]], 0.5, 1.25],
    [{ mode: 'concat' }, [input[1], late], 2.5, 3.25],
  ]) {
    const [file] = await saved(await run(options, files));
    const samples = pcm(file);
    assert(at(samples, silent) < 1e-6, file + ' should be silent at ' + silent);
    assert(at(samples, tone) > 0.001, file + ' should have audio at ' + tone);
  }
  const cuts = [
    (start, end) => ({
      mode: 'audio',
      track: '1',
      audioFormat: 'wav',
      range: 'clip',
      start,
      duration: end - start,
    }),
    (start, end) => ({
      mode: 'native',
      format: 'wav',
      range: 'clip',
      start,
      duration: end - start,
    }),
    (start, end) => ({ mode: 'segments', 'segment-kind': 'audio', segments: start + ',' + end }),
  ];
  for (const cut of cuts) {
    assert.match((await run(cut(0.1, 0.6), [late])).error, /没有重叠/);
    const [file] = await saved(await run(cut(0.7, 1.7), [late]));
    const samples = pcm(file);
    assert.equal(samples.length, 8000);
    assert(at(samples, 0.1) < 1e-6);
    assert(at(samples, 0.4) > 0.001);
    const [tail] = await saved(await run(cut(3.2, 3.9), [late]));
    const tailSamples = pcm(tail);
    assert.equal(tailSamples.length, 5600);
    assert(at(tailSamples, 0.5) > 0.001);
  }
  const invalid = await run({ ...cuts[2](1, 2), segments: '1,2\n0.1,0.6' }, [late]);
  assert.match(invalid.error, /第 2 行.*没有重叠/);
  assert.equal(invalid.files, undefined);
  console.log('PASS delayed audio: reverse, speed, both concat positions, three clipping paths');
}
async function verifyPresentationTimes() {
  const fixture = async (name, args) => {
    const path = join(dir, name);
    ff([...args, path]);
    return { name, data: (await readFile(path)).toString('base64') };
  };
  const frames = (file) =>
    JSON.parse(
      execFileSync('ffprobe', [
        '-v',
        'error',
        '-select_streams',
        'v:0',
        '-show_entries',
        'frame=best_effort_timestamp_time',
        '-of',
        'json',
        file,
      ]),
    ).frames.map((frame) => Number(frame.best_effort_timestamp_time));
  const levels = (file) => [
    ...ff([
      '-i',
      file,
      '-map',
      '0:v:0',
      '-vf',
      'scale=1:1:flags=area,format=gray',
      '-fps_mode',
      'passthrough',
      '-f',
      'rawvideo',
      'pipe:1',
    ]),
  ];
  const late = await fixture('late-video.mov', [
    '-itsoffset',
    '1',
    '-i',
    join(dir, 'first.mkv'),
    '-i',
    join(dir, 'tone.wav'),
    '-map',
    '0:v',
    '-map',
    '1:a',
    '-c',
    'copy',
  ]);
  for (const [options, files] of [
    [{ mode: 'sync', offset: 250 }, [late]],
    [{ mode: 'replace-audio', 'audio-length': 'loop' }, [late, input[2]]],
  ]) {
    const [file] = await saved(await run(options, files));
    assert.equal(seconds(file), 5);
    assert.deepEqual(frames(file), frames(join(dir, late.name)));
    assert.equal(pcm(file).length, 5 * 8000);
  }
  const empty = await run({ mode: 'clip', range: 'clip', start: 0, duration: 0.5 }, [late]);
  assert.match(empty.error, /没有视频画面/);
  assert.equal(empty.files, undefined);
  const beforeFirst = await run({ mode: 'frame', start: 0 }, [late]);
  assert.match(beforeFirst.error, /没有视频画面/);
  assert.equal(beforeFirst.files, undefined);
  const portrait = await fixture('portrait.mp4', [
    '-display_rotation',
    '90',
    '-i',
    join(dir, 'first.mkv'),
    '-map',
    '0:v',
    '-c:v',
    'copy',
  ]);
  const [joined] = await saved(await run({ mode: 'concat' }, [portrait, portrait]));
  assert.equal(probe(joined).streams[0].width, 48);
  assert.equal(probe(joined).streams[0].height, 64);

  const srt = join(dir, 'words.srt');
  await writeFile(
    srt,
    [
      '1\n00:00:00,350 --> 00:00:01,250\none',
      '2\n00:00:01,500 --> 00:00:02,550\ntwo',
      '3\n00:00:02,750 --> 00:00:03,950\nthree',
    ].join('\n\n') + '\n\n',
  );
  const sparse = await fixture('sparse.mov', [
    '-f',
    'lavfi',
    '-i',
    'color=s=64x48:r=10:d=4,geq=lum=20+5*N:cb=128:cr=128',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:sample_rate=16000:duration=4',
    '-i',
    srt,
    '-map',
    '0:v',
    '-map',
    '1:a',
    '-map',
    '2:s',
    '-vf',
    "select='eq(n,0)+eq(n,20)+gte(n,36)'",
    '-fps_mode',
    'vfr',
    '-c:v',
    'libx264',
    '-bf',
    '0',
    '-qp',
    '0',
    '-c:a',
    'pcm_s16le',
    '-c:s',
    'mov_text',
  ]);
  const times = [0, 2, 3.6, 3.7, 3.8, 3.9],
    original = levels(join(dir, sparse.name)),
    cut = { range: 'clip', start: 0.5, duration: 1 };
  assert.deepEqual(frames(join(dir, sparse.name)), times);
  assert.equal(new Set(original).size, 6);
  const processVideo = async (options) => (await saved(await run(options, [sparse])))[0];
  const assertLevels = (file, expected) => {
    const actual = levels(file);
    assert.equal(actual.length, expected.length);
    expected.forEach((level, i) => assert(Math.abs(actual[i] - level) <= 2, file + ' frame ' + i));
  };
  for (const speed of [0.5, 1, 2]) {
    const file = await processVideo({ mode: 'speed', speed });
    assert.deepEqual(
      frames(file),
      times.map((time) => time / speed),
    );
    assertLevels(file, original);
    for (const stream of probe(file).streams) assert.equal(Number(stream.duration), 4 / speed);
  }
  const reversed = await processVideo({ mode: 'reverse', keepAudio: true });
  assert.deepEqual(frames(reversed), [0, 0.1, 0.2, 0.3, 0.4, 2]);
  assertLevels(reversed, original.toReversed());
  assert.equal(seconds(reversed), 4);
  for (const options of [
    { mode: 'clip', ...cut },
    { mode: 'mute', ...cut },
    { mode: 'native', format: 'mkv', ...cut },
    { mode: 'native', format: 'mp4', ...cut },
    { mode: 'native', format: 'webm', ...cut },
    { mode: 'segments', segments: '0.5,1.5' },
  ]) {
    const file = await processVideo(options);
    assert.deepEqual(frames(file), [0]);
    assertLevels(file, [original[0]]);
    assert.equal(seconds(file), 1);
  }
  const crossing = await processVideo({ mode: 'clip', range: 'clip', start: 1.9, duration: 0.25 });
  assert.deepEqual(frames(crossing), [0, 0.1]);
  assert.equal(seconds(crossing), 0.25);
  assertLevels(crossing, original.slice(0, 2));
  for (const [start, index] of [
    [0.5, 0],
    [2, 1],
    [3.95, 5],
  ])
    assertLevels(await processVideo({ mode: 'frame', start }), [original[index]]);
  const subtitle = { mode: 'subtitle', range: 'clip', subtitleTrack: 1 };
  for (const [start, expected] of [
    [1.4, '1\n00:00:00,100 --> 00:00:01,150\ntwo'],
    [0.8, '1\n00:00:00,000 --> 00:00:00,450\none\n\n2\n00:00:00,700 --> 00:00:01,200\ntwo'],
  ]) {
    const file = await processVideo({ ...subtitle, start, duration: 1.2 });
    assert.equal((await readFile(file, 'utf8')).replaceAll('\r', '').trim(), expected);
  }
  assert.match(
    (await run({ ...subtitle, start: 1.25, duration: 0.25 }, [sparse])).error,
    /没有文字字幕/,
  );
  console.log(
    'PASS delayed video, rotation, sparse frame timing, clipping, speed, reverse and subtitles',
  );
}
async function verifyReplacementCuts() {
  const video = join(dir, 'reordered.mov'),
    sound = join(dir, 'fractional.wav');
  ff([
    '-i',
    join(dir, 'first.mkv'),
    '-an',
    '-c:v',
    'libx264',
    '-bf',
    '3',
    '-x264-params',
    'b-adapt=0:scenecut=0',
    video,
  ]);
  ff(['-i', join(dir, 'tone.wav'), '-t', '0.935', sound]);
  assert(probe(video).streams[0].has_b_frames > 0);
  const media = async (path) => ({
    name: basename(path),
    data: (await readFile(path)).toString('base64'),
  });
  const pixels = (path) =>
    ff(['-i', path, '-map', '0:v:0', '-fps_mode', 'passthrough', '-f', 'rawvideo', 'pipe:1']);
  const options = { mode: 'replace-audio', 'audio-length': 'shortest' };
  for (const [picture, voice, end] of [
    [video, sound, 0.935],
    [join(dir, 'first.mkv'), sound, 0.935],
    [join(dir, 'first.mkv'), join(dir, 'tone.wav'), 1],
  ]) {
    const [file] = await saved(await run(options, [await media(picture), await media(voice)]));
    const frames = JSON.parse(
      execFileSync('ffprobe', [
        '-v',
        'error',
        '-select_streams',
        'v:0',
        '-show_entries',
        'frame=pts_time,duration_time',
        '-of',
        'json',
        file,
      ]),
    ).frames;
    assert.equal(seconds(file), end);
    assert.deepEqual(
      frames.map((frame) => Number(frame.pts_time)),
      Array.from({ length: 10 }, (_, i) => i / 10),
    );
    assert.equal(Number(frames.at(-1).duration_time), end === 1 ? 0.1 : 0.035);
    assert.deepEqual(pixels(file), pixels(picture).subarray(0, (10 * 64 * 48 * 3) / 2));
    assert.deepEqual(pcm(file), pcm(voice));
  }
  console.log('PASS replacement audio: B frames, partial last frame, complete frame boundary');
}
async function verifyFrameBoundaries() {
  async function source(name, filter) {
    ff(['-f', 'lavfi', '-i', filter, '-c:v', 'libx264', '-preset', 'ultrafast', join(dir, name)]);
    return [{ name, data: (await readFile(join(dir, name))).toString('base64') }];
  }
  const fast = await source('fast.mkv', 'testsrc2=s=64x48:r=50:d=1');
  const frames = (start, duration, fps = 50, maxFrames = 7) => ({
    mode: 'frames',
    range: 'clip',
    width: 0,
    fps,
    maxFrames,
    start,
    duration,
  });
  const exact = await run(frames(0, 0.14), fast);
  assert.equal(exact.files?.length, 7, exact.error);
  assert.deepEqual(exact.times, [0, 0.02, 0.04, 0.06, 0.08, 0.1, 0.12]);
  assert.match((await run(frames(0, 0.14001), fast)).error, /预计 8 帧/);
  assert.deepEqual((await run(frames(0.02001, 0.03), fast)).times, [0.04]);
  assert.deepEqual((await run(frames(0.04, 0.02003), fast)).times, [0.04, 0.06]);
  const regular = await source('regular.mp4', 'testsrc2=s=64x48:r=30:d=1');
  assert.deepEqual(
    (await run(frames(0, 1, 30, 30), regular)).times,
    Array.from({ length: 30 }, (_, i) => Math.round((i * 1e6) / 30) / 1e6),
  );
  assert.deepEqual((await run(frames(0.066667, 0.4, 1, 1), regular)).times, [0.066667]);
  assert.deepEqual(
    (await run(frames(0.066667, 0.1, 30, 3), regular)).times,
    [0.066667, 0.1, 0.133333],
  );
  const black = 'color=black:s=64x48:r=2:d=1';
  const full = await source('black.mp4', black);
  const detect = (duration) => ({ mode: 'detect', 'detect-duration': duration });
  const result = await run(detect(1), full);
  assert.deepEqual(
    result.report?.events.map((e) => [e.type, e.start, e.end, e.duration, e.endAtFile]),
    [
      ['black', 0, 1, 1, true],
      ['freeze', 0, 1, 1, true],
    ],
    result.error,
  );
  assert.deepEqual((await run(detect(1.01), full)).report.events, []);
  for (const n of [0, 1]) {
    const changing = await source(
      `transition-${n}.mp4`,
      `${black},drawbox=c=white:t=fill:enable='eq(n,${n})'`,
    );
    const r = await run({ ...detect(0.5), 'detect-kind': 'black' }, changing);
    assert.deepEqual(
      r.report?.events.map((e) => [e.start, e.end, e.endAtFile]),
      [n === 0 ? [0.5, 1, true] : [0, 0.5, false]],
      r.error,
    );
  }
  // A one-second pause crosses 10 seconds. Rounded FFmpeg log times
  // (9.98762 and 10.9876) cannot be subtracted to reapply the threshold.
  const pause = join(dir, 'pause.wav');
  ff([
    '-f',
    'lavfi',
    '-i',
    String.raw`aevalsrc=if(between(n\,79901\,87900)\,0\,0.25):s=8000:d=11`,
    pause,
  ]);
  const sound = [{ name: 'pause.wav', data: (await readFile(pause)).toString('base64') }];
  assert.deepEqual(
    (await run(detect(1), sound)).report.events.map((e) => [e.type, e.duration, e.endAtFile]),
    [['silence', 1, false]],
  );
  assert.deepEqual((await run(detect(1.001), sound)).report.events, []);
  console.log(
    'PASS exact frame caps, sub-tick sampling, black/frozen intervals and silence thresholds',
  );
}
async function runSuite() {
  await page.goto(site.base + '/__editing');
  if (
    !process.argv.some((v) => v.startsWith('--case=')) ||
    process.argv.includes('--case=boundaries')
  ) {
    await verifyFrameBoundaries();
    if (process.argv.includes('--case=boundaries')) {
      assert.deepEqual(errors, []);
      assert.deepEqual(outside, []);
      return;
    }
  }
  const onlyPresentation = process.argv.includes('--case=presentation');
  const onlyReplacement = process.argv.includes('--case=replace-shortest');
  if (!process.argv.includes('--case=timeline')) {
    if (!onlyReplacement) await verifyPresentationTimes();
    if (!onlyPresentation) await verifyReplacementCuts();
  }
  if (onlyPresentation || onlyReplacement) {
    assert.deepEqual(errors, []);
    assert.deepEqual(outside, []);
    return;
  }
  await verifyClipEnds();
  await verifyDelayedAudio();
  if (process.argv.includes('--case=timeline')) {
    assert.deepEqual(errors, []);
    assert.deepEqual(outside, []);
    return;
  }
  let [path] = await saved(await run({ mode: 'concat' }, [input[0], input[1]]));
  assert(Math.abs(seconds(path) - 6) < 0.15);
  assert.equal(probe(path).streams[0].width, 64);
  const rgb = ff([
    '-ss',
    '5',
    '-i',
    path,
    '-frames:v',
    '1',
    '-vf',
    'scale=1:1',
    '-f',
    'rawvideo',
    '-pix_fmt',
    'rgb24',
    'pipe:1',
  ]);
  assert(rgb[0] > rgb[1] * 3, 'last concatenated section must be red');
  assert(
    energy(pcm(path, ['-ss', '4.5', '-t', '0.5'])) < 0.00001,
    'silent video must receive silence',
  );
  [path] = await saved(await run({ mode: 'concat', 'concat-kind': 'audio' }, [input[2], input[0]]));
  assert(Math.abs(seconds(path) - 5) < 0.02);
  assert.equal(probe(path).streams[0].sample_rate, '48000');
  console.log('PASS concat: order, differing sizes, missing sound, audio concat');
  for (const policy of ['video', 'loop', 'shortest']) {
    [path] = await saved(
      await run({ mode: 'replace-audio', 'audio-length': policy }, [input[0], input[2]]),
    );
    assert(Math.abs(seconds(path) - (policy === 'shortest' ? 1 : 4)) < 0.15, policy);
    if (policy !== 'shortest') {
      const e = energy(pcm(path, ['-ss', '2', '-t', '0.5']));
      assert(policy === 'loop' ? e > 0.001 : e < 0.000001, policy + ' duration policy');
    }
  }
  console.log('PASS replace audio: padding, looping, shortest');
  [path] = await saved(
    await run({ mode: 'crop', 'crop-x': 8, 'crop-y': 6, 'crop-width': 32, 'crop-height': 24 }),
  );
  assert.equal(probe(path).streams[0].width, 32);
  assert.equal(probe(path).streams[0].height, 24);
  const expected = ff([
    '-i',
    `${dir}/first.mkv`,
    '-frames:v',
    '1',
    '-vf',
    'crop=32:24:8:6:exact=1',
    '-f',
    'rawvideo',
    '-pix_fmt',
    'rgb24',
    'pipe:1',
  ]);
  const actual = ff([
    '-i',
    path,
    '-frames:v',
    '1',
    '-f',
    'rawvideo',
    '-pix_fmt',
    'rgb24',
    'pipe:1',
  ]);
  assert.equal(actual.length, expected.length);
  assert(
    actual.reduce((s, x, i) => s + Math.abs(x - expected[i]), 0) / actual.length < 12,
    'crop coordinates',
  );
  assert((await run({ mode: 'crop', 'crop-x': 40, 'crop-width': 32 })).error);
  assert((await run({ mode: 'crop', 'crop-width': 31 })).error);
  console.log('PASS crop: geometry, pixels, invalid bounds');
  const detected = await run({ mode: 'detect', 'detect-duration': 0.5 }, [input[3]]);
  await saved(detected);
  assert(detected.report.events.some((e) => e.type === 'black' && e.start < 0.1 && e.end > 1.8));
  assert(detected.report.events.some((e) => e.type === 'silence' && e.start < 0.1 && e.end > 1.9));
  assert(detected.report.events.some((e) => e.type === 'freeze' && e.start >= 3.8 && e.end >= 5.8));
  const empty = await run({ mode: 'detect', 'detect-kind': 'black', 'detect-duration': 0.5 });
  await saved(empty);
  assert.equal(empty.report.events.length, 0);
  console.log('PASS detection: black, silence, EOF freeze, empty result');
  let paths = await saved(await run({ mode: 'segments', segments: '0,1\n2,3.5' }));
  assert.equal(paths.length, 2);
  assert(Math.abs(seconds(paths[0]) - 1) < 0.15);
  assert(Math.abs(seconds(paths[1]) - 1.5) < 0.15);
  paths = await saved(
    await run({ mode: 'segments', 'segment-kind': 'audio', segments: '0,0.5\n1,2' }),
  );
  assert(Math.abs(seconds(paths[0]) - 0.5) < 0.01);
  assert((await run({ mode: 'segments', segments: '0,1\n3,9' })).error);
  console.log('PASS segments: all outputs, video/audio timing, invalid last interval');
  for (const offset of [500, -500]) {
    [path] = await saved(await run({ mode: 'sync', offset }));
    assert(Math.abs(seconds(path) - 4) < 0.05);
    const a = pcm(path),
      head = energy(a.slice(0, 3000)),
      tail = energy(a.slice(-3000));
    assert(
      offset > 0 ? head < 0.000001 && tail > 0.001 : head > 0.001 && tail < 0.000001,
      'signed sync',
    );
  }
  console.log('PASS sync: signed delay, length, silence at correct end');
  const split = await run({ mode: 'channels', 'channel-action': 'split' });
  paths = await saved(split);
  assert.equal(paths.length, 2);
  assert.equal(probe(paths[0]).streams[0].channels, 1);
  assert.equal(probe(paths[0]).streams[0].sample_rate, '8000');
  assert(amplitude(pcm(paths[0]), 440) > 0.09);
  assert(amplitude(pcm(paths[1]), 880) > 0.09);
  [path] = await saved(
    await run({ mode: 'channels', 'channel-action': 'merge', 'channel-map': '1:2,1:1' }),
  );
  assert.equal(probe(path).streams[0].channels, 2);
  assert(amplitude(pcm(path, ['-af', 'pan=mono|c0=c0']), 880) > 0.09);
  assert(amplitude(pcm(path, ['-af', 'pan=mono|c0=c1']), 440) > 0.09);
  [path] = await saved(
    await run(
      { mode: 'channels', 'channel-action': 'merge', 'channel-map': '1:1,2:1' },
      split.files,
    ),
  );
  assert(amplitude(pcm(path, ['-af', 'pan=mono|c0=c0']), 440) > 0.09);
  assert(amplitude(pcm(path, ['-af', 'pan=mono|c0=c1']), 880) > 0.09);
  [path] = await saved(
    await run({ mode: 'channels', 'channel-action': 'merge', 'channel-map': '1:1,2:1' }, [
      input[0],
      input[2],
    ]),
  );
  assert(Math.abs(seconds(path) - 4) < 0.01);
  assert(energy(pcm(path, ['-ss', '2', '-af', 'pan=mono|c0=c1'])) < 0.000001);
  assert((await run({ mode: 'channels', 'channel-action': 'merge', 'channel-map': '1:3' })).error);
  [path] = await saved(
    await run({
      mode: 'channels',
      'channel-action': 'merge',
      'channel-map': '1:1,1:2,1:1,1:2,1:1,1:2,1:1,1:2',
    }),
  );
  assert.equal(probe(path).streams[0].channels, 8);
  console.log('PASS channels: every split, swap, multi-file reconstruction, padding, 8 channels');
  ff([
    '-display_rotation',
    '90',
    '-i',
    `${dir}/first.mkv`,
    '-map',
    '0:v',
    '-c:v',
    'copy',
    `${dir}/rotated.mp4`,
  ]);
  const rotated = {
    name: 'rotated.mp4',
    data: (await readFile(`${dir}/rotated.mp4`)).toString('base64'),
  };
  [path] = await saved(await run({ mode: 'crop' }, [rotated]));
  assert.equal(probe(path).streams[0].width, 48);
  assert.equal(probe(path).streams[0].height, 64);
  ff([
    '-i',
    `${dir}/first.mkv`,
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=220:sample_rate=8000:duration=8',
    '-map',
    '0:v',
    '-map',
    '1:a',
    '-c:v',
    'copy',
    '-c:a',
    'pcm_s16le',
    `${dir}/unequal.mkv`,
  ]);
  const unequal = {
    name: 'unequal.mkv',
    data: (await readFile(`${dir}/unequal.mkv`)).toString('base64'),
  };
  [path] = await saved(await run({ mode: 'replace-audio' }, [unequal, input[2]]));
  assert(Math.abs(seconds(path) - 4) < 0.05, 'use video stream duration, not longer container');
  [path] = await saved(await run({ mode: 'sync', offset: 500 }, [unequal]));
  assert(Math.abs(seconds(path) - 4) < 0.05);
  assert(
    (await run({ mode: 'segments', segments: '5,6' }, [unequal])).error,
    'no empty intervals beyond video',
  );
  const noAudio = await run({ mode: 'detect' }, [input[1]]);
  await saved(noAudio);
  assert.deepEqual(noAudio.report.checked, ['黑屏', '画面冻结']);
  const onlyAudio = await run({ mode: 'detect' }, [input[2]]);
  await saved(onlyAudio);
  assert.deepEqual(onlyAudio.report.checked, ['静音']);
  assert((await run({ mode: 'replace-audio' }, [input[0], input[1]])).error);
  assert(
    (
      await run({ mode: 'concat' }, [
        input[0],
        { ...input[1], data: Buffer.from('bad file').toString('base64') },
      ])
    ).error,
  );
  await saved(
    await run(
      { mode: 'concat' },
      [input[0], input[1]].map((f) => ({ ...f, name: '中文同名.mkv' })),
    ),
  );
  console.log(
    'PASS edges: rotation, unequal stream lengths, missing tracks, corrupt extra input, Chinese filenames, recovery',
  );
  ff([
    '-i',
    `${dir}/first.mkv`,
    '-itsoffset',
    '2',
    '-f',
    'lavfi',
    '-i',
    'anullsrc=r=8000:cl=mono:d=2',
    '-map',
    '0:v',
    '-map',
    '1:a',
    '-c:v',
    'copy',
    '-c:a',
    'pcm_s16le',
    `${dir}/delayed.mkv`,
  ]);
  const delayed = {
    name: 'delayed.mkv',
    data: (await readFile(`${dir}/delayed.mkv`)).toString('base64'),
  };
  const shifted = await run({ mode: 'detect', 'detect-kind': 'silence' }, [delayed]);
  await saved(shifted);
  assert(
    shifted.report.events.some((e) => e.start >= 1.99 && e.start <= 2.01 && e.end >= 3.99),
    'detection preserves stream timeline offset',
  );
  console.log('PASS detection timestamps retain delayed audio offset');
  await page.goto(site.base + '/?layout=chronicle#home');
  for (const mode of [
    'concat',
    'replace-audio',
    'crop',
    'detect',
    'segments',
    'sync',
    'channels',
  ]) {
    await chooseNativeTask(page, 'native:video-' + mode);
    await page.waitForFunction((m) => document.querySelector('#video-mode')?.value === m, mode);
    assert.equal(await page.locator('#video-range').isVisible(), false);
    assert.equal(
      await page.locator('#video-mode').isVisible(),
      false,
      'shared mode selector is not duplicated',
    );
  }
  await chooseNativeTask(page, 'native:video-concat');
  await page.locator('#video-file').setInputFiles([`${dir}/first.mkv`, `${dir}/second.mkv`]);
  await page.getByRole('button', { name: '上移 second.mkv', exact: true }).click();
  assert((await page.locator('#video-file-order').innerText()).startsWith('1. second.mkv'));
  await page.locator('#video-run').click();
  await page.waitForFunction(
    () => document.querySelector('#video-status')?.textContent.includes('处理完成'),
    { timeout: 120000 },
  );
  await page.getByRole('button', { name: '上移 first.mkv', exact: true }).click();
  assert.equal(await page.locator('#video-results a').count(), 0, 'reorder invalidates result');
  await chooseNativeTask(page, 'native:video-detect');
  await page.locator('#video-file').setInputFiles(`${dir}/anomalies.mkv`);
  await page.locator('#video-run').click();
  await page.waitForFunction(
    () => document.querySelector('#video-status')?.textContent.includes('处理完成'),
    { timeout: 120000 },
  );
  assert((await page.locator('#video-results button').count()) > 0);
  await page.locator('#video-results button').first().click();
  await page.setViewportSize({ width: 390, height: 844 });
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await page.screenshot({ path: `${dir}/mobile.png`, fullPage: true });
  assert.deepEqual(errors, []);
  assert.deepEqual(outside, []);
  console.log(
    'PASS UI: seven routes, file order, invalidation, readable detection, mobile, offline',
  );
}
try {
  await runSuite();
} finally {
  await browser.close();
  await site.close();
}
