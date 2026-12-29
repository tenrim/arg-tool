import assert from 'node:assert/strict';
import { readFile, writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from '../test-tools/node_modules/playwright/index.mjs';
import { startBrowserTestSite } from './browser-test-site.mjs';
import { chooseNativeTask } from './browser-navigation.mjs';
const selected = process.argv.find((v) => v.startsWith('--case='))?.slice(7) || 'runtime,ui';
const output = await mkdtemp(join(tmpdir(), 'ffmpeg-review-'));
console.log('FFmpeg review', output);
await writeFile(output + '/input.srt', '1\n00:00:01,000 --> 00:00:03,000\nPuzzle subtitle\n');
execFileSync('ffmpeg', [
  '-hide_banner',
  '-loglevel',
  'error',
  '-y',
  '-f',
  'lavfi',
  '-i',
  'testsrc2=size=64x48:rate=2:duration=45',
  '-f',
  'lavfi',
  '-i',
  'sine=frequency=440:sample_rate=16000:duration=45',
  '-f',
  'lavfi',
  '-i',
  'sine=frequency=880:sample_rate=16000:duration=45',
  '-i',
  output + '/input.srt',
  '-map',
  '0:v',
  '-map',
  '1:a',
  '-map',
  '2:a',
  '-map',
  '3:s',
  '-c:v',
  'libx264',
  '-preset',
  'ultrafast',
  '-pix_fmt',
  'yuv420p',
  '-c:a',
  'aac',
  '-c:s',
  'srt',
  output + '/long.mkv',
]);
const source = (await readFile(output + '/long.mkv')).toString('base64');
const site = await startBrowserTestSite();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const context = await browser.newContext(),
  errors = [],
  outside = [];
await context.route('**/*', (route) => {
  if (
    route
      .request()
      .url()
      .startsWith(site.base + '/__video-test')
  )
    return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Video</title>' });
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
const page = await context.newPage();
page.on('pageerror', (error) => errors.push(error.message));
const defaults = {
  range: 'full',
  start: 0,
  duration: 2,
  fps: 1,
  width: 0,
  maxFrames: 300,
  audioFormat: 'wav',
  track: '1',
  format: 'mp4',
  keepAudio: true,
  speed: 2,
  rotation: 'right',
  subtitleTrack: 1,
};
async function run(options, input = source) {
  return page.evaluate(
    async ({ source, options }) => {
      const { mediaJob } = await import('/video/runtime.js');
      const job = mediaJob();
      try {
        const result = await job.run(
          [new File([Uint8Array.from(atob(source), (c) => c.charCodeAt(0))], 'long.mkv')],
          options,
        );
        return {
          summary: result.summary,
          files: await Promise.all(
            result.files.map(async (f) => {
              const bytes = new Uint8Array(await f.arrayBuffer());
              let text = '';
              for (let i = 0; i < bytes.length; i += 32768)
                text += String.fromCharCode(...bytes.subarray(i, i + 32768));
              return { name: f.name, data: btoa(text) };
            }),
          ),
        };
      } catch (e) {
        return { error: e.message, logs: e.logs };
      } finally {
        job.cancel();
      }
    },
    { source: input, options: { ...defaults, ...options } },
  );
}
async function probe(file, prefix) {
  const path = output + '/' + prefix + '-' + file.name;
  await writeFile(path, Buffer.from(file.data, 'base64'));
  return JSON.parse(
    execFileSync('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', path], {
      encoding: 'utf8',
    }),
  );
}
async function verifyPrecision() {
  // Native FFmpeg decodes the actual files produced by the browser's WASM core.
  const ff = (args, input) =>
    execFileSync('ffmpeg', ['-v', 'error', '-threads', '1', ...args], { input });
  const delayed = output + '/delayed.mkv';
  ff([
    '-f',
    'lavfi',
    '-i',
    'color=red:s=64x48:r=10:d=3',
    '-f',
    'lavfi',
    '-i',
    'color=blue:s=64x48:r=10:d=3',
    '-itsoffset',
    '2',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=1100:duration=2:sample_rate=16000',
    '-filter_complex',
    '[0:v][1:v]concat=n=2:v=1:a=0[v]',
    '-map',
    '[v]',
    '-map',
    '2:a',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-g',
    '120',
    '-sc_threshold',
    '0',
    '-c:a',
    'pcm_s16le',
    delayed,
  ]);
  const input = (await readFile(delayed)).toString('base64');
  const samples = (file) =>
    ff(
      ['-i', 'pipe:0', '-map', '0:a:0', '-ar', '16000', '-f', 's16le', 'pipe:1'],
      Buffer.from(file.data, 'base64'),
    );
  for (const mode of ['mute', 'native']) {
    const result = await run({ mode, range: 'clip', format: 'mkv', start: 3, duration: 1 }, input);
    assert(!result.error, result.error);
    const file = result.files[0];
    const info = await probe(file, mode + '-precise');
    const rgb = ff(
      [
        '-i',
        'pipe:0',
        '-map',
        '0:v:0',
        '-vf',
        'scale=1:1',
        '-pix_fmt',
        'rgb24',
        '-fps_mode',
        'passthrough',
        '-f',
        'rawvideo',
        'pipe:1',
      ],
      Buffer.from(file.data, 'base64'),
    );
    assert.equal(rgb.length, 30);
    for (let i = 0; i < rgb.length; i += 3) assert(rgb[i] < 10 && rgb[i + 2] > 220);
    if (mode === 'native') assert.equal(samples(file).length, 32000);
    else assert(!info.streams.some((s) => s.codec_type === 'audio'));
  }
  for (const offset of [0, 500, -500]) {
    const result = await run({ mode: 'sync', offset }, input);
    assert(!result.error, result.error);
    const file = result.files[0];
    const info = await probe(file, 'shift-' + offset);
    const start = Number(info.streams.find((s) => s.codec_type === 'audio').start_time);
    const bytes = samples(file);
    let first, last;
    for (let i = 0; i < bytes.length; i += 2) {
      if (Math.abs(bytes.readInt16LE(i)) < 800) continue;
      first ??= start + i / 32000;
      last = start + i / 32000;
    }
    assert(Math.abs(first - (2 + offset / 1000)) < 0.001);
    assert(Math.abs(last - (4 + offset / 1000)) < 0.001);
  }
  const raw = Buffer.alloc(16000 * 6);
  for (let i = 0; i < raw.length; i++) raw[i] = i & 255;
  const wav = output + '/stereo-24.wav';
  ff(['-f', 's24le', '-ar', '16000', '-ac', '2', '-i', 'pipe:0', '-c:a', 'pcm_s24le', wav], raw);
  for (const mode of ['native', 'audio']) {
    const result = await run({ mode, format: 'wav' }, (await readFile(wav)).toString('base64'));
    assert(!result.error, result.error);
    const file = result.files[0];
    assert.equal((await probe(file, mode + '-24bit')).streams[0].bits_per_sample, 24);
    const pcm = ff(['-i', 'pipe:0', '-f', 's24le', 'pipe:1'], Buffer.from(file.data, 'base64'));
    assert(pcm.equals(raw));
  }
  for (const codec of ['pcm_alaw', 'pcm_mulaw', 'adpcm_ima_wav']) {
    const name = output + '/' + codec + '.wav';
    ff([
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=1000:duration=0.2:sample_rate=16000',
      '-c:a',
      codec,
      name,
    ]);
    const source = await readFile(name);
    const result = await run({ mode: 'audio' }, source.toString('base64'));
    assert(!result.error, result.error);
    const file = result.files[0];
    assert.equal((await probe(file, codec)).streams[0].bits_per_sample, 16);
    const decoded = ff(['-i', 'pipe:0', '-f', 's16le', 'pipe:1'], source);
    assert(samples(file).equals(decoded), codec);
  }
  console.log(
    'PASS exact non-keyframe clips, source timeline offsets, bit-exact PCM24 and decoded A-law, mu-law and ADPCM',
  );
}
try {
  await page.goto(site.base + '/__video-test');
  if (selected.includes('runtime')) {
    await verifyPrecision();
    let r = await run({ mode: 'audio', track: 'all' });
    assert(!r.error, JSON.stringify(r));
    assert.equal(r.files.length, 2);
    for (const f of r.files) {
      const m = await probe(f, 'full');
      assert(Number(m.format.duration) > 44.9, 'full audio exceeds old 30s limit');
      assert.equal(m.streams[0].sample_rate, '16000');
    }
    console.log('PASS complete 45-second audio, both tracks and original sampling rate');
    r = await run({ mode: 'audio', range: 'clip', start: 3, duration: 35 });
    assert(!r.error, JSON.stringify(r));
    assert(Math.abs(Number((await probe(r.files[0], 'clip')).format.duration) - 35) < 0.1);
    for (const audioFormat of ['mp3', 'm4a', 'flac', 'mka']) {
      r = await run({ mode: 'audio', range: 'clip', duration: 2, audioFormat });
      assert(!r.error, JSON.stringify(r));
      const m = await probe(r.files[0], audioFormat);
      assert(m.streams.some((s) => s.codec_type === 'audio'));
      if (audioFormat === 'mka') assert.equal(m.streams[0].codec_name, 'aac');
      console.log('PASS audio ' + audioFormat);
    }
    r = await run({ mode: 'frames' });
    assert(!r.error, JSON.stringify(r));
    assert(r.files.length >= 45);
    const frame = await probe(r.files[0], 'frames');
    assert.equal(frame.streams[0].width, 64);
    assert.equal(frame.streams[0].height, 48);
    // The AAC audio can start at -64 ms while video starts at 0. The
    // default single-frame export must show the first actual source frame.
    const atZero = await run({ mode: 'frame', start: 0 });
    assert(!atZero.error, atZero.error);
    assert.equal(atZero.files[0].data, r.files[0].data);
    r = await run({ mode: 'frames', maxFrames: 30 });
    assert.match(r.error, /不会静默截断/);
    r = await run({ mode: 'audio', track: '3' });
    assert.match(r.error, /音轨序号/);
    r = await run({ mode: 'frame', start: 90 });
    assert.match(r.error, /超出媒体时长/);
    console.log('PASS uncropped dimensions, more than 30 frames and explicit invalid-range errors');
    for (const mode of [
      'frame',
      'clip',
      'mute',
      'resize',
      'rotate',
      'speed',
      'reverse',
      'gif',
      'subtitle',
      'inspect',
    ]) {
      r = await run({
        mode,
        range: mode === 'subtitle' ? 'full' : 'clip',
        width: mode === 'resize' ? 32 : 0,
      });
      assert(!r.error, JSON.stringify({ mode, ...r }));
      assert(r.files.length);
      if (mode === 'subtitle')
        assert.match(Buffer.from(r.files[0].data, 'base64').toString(), /Puzzle subtitle/);
      else if (mode === 'inspect')
        assert.equal(
          JSON.parse(Buffer.from(r.files[0].data, 'base64').toString()).streams.length,
          4,
        );
      else {
        const m = await probe(r.files[0], mode);
        if (mode === 'mute') assert(!m.streams.some((s) => s.codec_type === 'audio'));
        if (mode === 'reverse')
          assert.equal(m.streams.filter((s) => s.codec_type === 'audio').length, 2);
        if (mode === 'resize') assert.equal(m.streams[0].width, 32);
        if (mode === 'rotate') assert.equal(m.streams[0].width, 48);
        if (mode === 'speed') assert(Number(m.format.duration) < 1.8);
      }
      console.log('PASS ' + mode);
    }
    for (const format of ['mp4', 'webm', 'mkv', 'mp3', 'wav', 'flac']) {
      r = await run({ mode: 'native', range: 'clip', format });
      assert(!r.error, JSON.stringify(r));
      assert((await probe(r.files[0], 'convert-' + format)).streams.length);
      console.log('PASS conversion ' + format);
    }
  }
  if (selected.includes('edges')) {
    const corrupt = await run({ mode: 'inspect' }, Buffer.from('not media').toString('base64'));
    assert(corrupt.error);
    execFileSync('ffmpeg', [
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      '-i',
      output + '/long.mkv',
      '-map',
      '0:v:0',
      '-c:v',
      'copy',
      '-an',
      output + '/silent.mkv',
    ]);
    const silent = (await readFile(output + '/silent.mkv')).toString('base64');
    const absent = await run({ mode: 'audio' }, silent);
    assert.match(absent.error, /没有音轨/);
    const reverse = await run({ mode: 'reverse', range: 'clip' }, silent);
    assert(!reverse.error, JSON.stringify(reverse));
    const custom = await run({
      mode: 'native',
      custom: true,
      command: JSON.stringify([
        '-i',
        'input',
        '-t',
        '1',
        '-map',
        '0:a:0',
        '-c:a',
        'copy',
        'custom.mka',
      ]),
    });
    assert(!custom.error, JSON.stringify(custom));
    assert.equal(custom.files[0].name, 'custom.mka');
    const ignored = await run({
      mode: 'audio',
      duration: 'invalid',
      start: 'invalid',
      fps: 'invalid',
    });
    assert(!ignored.error, JSON.stringify(ignored));
    const capabilities = await run({ mode: 'capabilities' });
    assert(!capabilities.error, JSON.stringify(capabilities));
    assert.match(Buffer.from(capabilities.files[0].data, 'base64').toString(), /Encoders:/);
    console.log(
      'PASS corrupt media rejected, absent audio, silent reverse, custom command, inactive field validation and full core help',
    );
  }
  if (selected.includes('ui')) {
    await page.goto(site.base + '/?layout=chronicle#video?task=native%3Avideo-audio');
    await chooseNativeTask(page, 'native:video-audio');
    await page.locator('#video-file').setInputFiles(output + '/long.mkv');
    assert.equal(await page.locator('#video-range').inputValue(), 'full');
    assert(!(await page.locator('#video-duration').isVisible()));
    await page.locator('#video-run').click();
    await page.waitForFunction(
      () => /完成|失败/.test(document.querySelector('#video-status').textContent),
      null,
      { timeout: 120000 },
    );
    assert.match(await page.locator('#video-status').textContent(), /完成/);
    assert.equal(await page.locator('#video-results audio').count(), 1);
    await page.locator('#video-track').selectOption('index');
    await page.locator('#video-track-index').fill('2');
    assert.equal(await page.locator('#video-results a').count(), 0);
    await chooseNativeTask(page, 'native:video-reverse');
    assert(await page.locator('#video-keep-audio').isChecked());
    for (const id of [
      'clip',
      'mute',
      'resize',
      'rotate',
      'speed',
      'subtitle',
      'inspect',
      'capabilities',
    ]) {
      await chooseNativeTask(page, 'native:video-' + id);
      assert.equal(await page.locator('#video-mode').inputValue(), id);
    }
    await chooseNativeTask(page, 'native:video-animation');
    assert(await page.locator('#animation-workspace').isVisible());
    await chooseNativeTask(page, 'native:video-audio');
    assert(await page.locator('#video-range').isVisible());
    assert(!(await page.locator('#video-duration').isVisible()));
    await chooseNativeTask(page, 'native:video-reverse');
    await page.locator('#video-run').click();
    await page.locator('#video-stop').click();
    assert.match(await page.locator('#video-status').textContent(), /已停止/);
    assert.equal(await page.locator('#video-results a').count(), 0);
    await page.waitForFunction(() => !document.querySelector('#video-run').disabled);
    await chooseNativeTask(page, 'native:video-audio');
    await page.setViewportSize({ width: 390, height: 844 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.screenshot({ path: output + '/mobile.png', fullPage: true });
    console.log('PASS real UI full audio, routes, invalidation, cancel, mobile width');
    const adts = execFileSync('ffmpeg', [
      '-v',
      'error',
      '-i',
      'tests/fixtures/hunt-video.mp4',
      '-map',
      '0:a:0',
      '-c:a',
      'copy',
      '-f',
      'adts',
      'pipe:1',
    ]);
    await chooseNativeTask(page, 'native:audio-spectrum');
    await page
      .locator('#audio-input')
      .setInputFiles({ name: 'track.aac', mimeType: 'audio/aac', buffer: adts });
    await page.waitForFunction(() =>
      document.getElementById('audio-info').textContent.startsWith('track.aac'),
    );
    const [wav] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#audio-export').click(),
    ]);
    assert.equal((await readFile(await wav.path())).readUInt32LE(24), 44100);
    console.log('PASS native ADTS probe and original 44.1 kHz AAC audio');
    await page.evaluate(() => {
      window.AudioDecoder = undefined;
    });
    await page.locator('#audio-input').setInputFiles({
      name: 'without-decoder.aac',
      mimeType: 'audio/aac',
      buffer: adts,
    });
    await page.waitForFunction(() =>
      document.getElementById('audio-info').textContent.startsWith('without-decoder.aac'),
    );
    assert.match(await page.locator('#audio-info').innerText(), /48000 Hz.*未确认源采样率/);
    console.log('PASS explicit rate fallback when the native ADTS probe is unavailable');
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(outside, []);
} finally {
  await browser.close();
  await site.close();
}
