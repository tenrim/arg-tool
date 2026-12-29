import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { wavEncode } from '../public/media.js';
import { morseFixture } from '../tests/expansion-morse-fixtures.mjs';
import { chooseNativeTask, coldStart } from './browser-navigation.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
});
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 950 } }),
    errors = [];
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== 'arg.test') {
      errors.push('External ' + url.href);
      return route.abort();
    }
    const path = resolve('public', '.' + (url.pathname === '/' ? '/index.html' : url.pathname));
    try {
      await route.fulfill({
        body: await readFile(path),
        contentType:
          {
            '.html': 'text/html',
            '.js': 'text/javascript',
            '.mjs': 'text/javascript',
            '.css': 'text/css',
            '.json': 'application/json',
            '.wasm': 'application/wasm',
            '.woff2': 'font/woff2',
          }[extname(path)] || 'application/octet-stream',
      });
    } catch {
      errors.push('Missing ' + url.pathname);
      await route.abort();
    }
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await coldStart(page);
  await page.goto('https://arg.test/#audio?task=native:audio-spectrum');
  async function roundTripAudio(rate, left, right) {
    const name = 'pcm-' + rate + '-' + left.length + '.wav';
    const original = Buffer.from(wavEncode([left, right], rate));
    await page
      .locator('#audio-input')
      .setInputFiles({ name, mimeType: 'audio/wav', buffer: original });
    await page.waitForFunction(
      (name) => document.getElementById('audio-info').textContent.startsWith(name),
      name,
    );
    assert.equal(
      await page.locator('#audio-end').evaluate((el) => el.valueAsNumber),
      left.length / rate,
    );
    const [saved] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#audio-export').click(),
    ]);
    const actual = await readFile(await saved.path());
    assert.equal(actual.readUInt32LE(24), rate);
    assert.equal(actual.readUInt16LE(22), 2);
    assert(actual.equals(original), name + ' default clip must preserve every signed PCM sample');
  }
  for (const rate of [8000, 44100, 48000, 96000]) {
    const tone = Float32Array.from(
      { length: rate },
      (_, i) => 0.8 * Math.sin((2 * Math.PI * (rate === 96000 ? 30000 : 900) * i) / rate),
    );
    await roundTripAudio(
      rate,
      tone,
      tone.map((x) => -x),
    );
  }
  const tail = new Float32Array(48192);
  tail.fill(0.75, 48000);
  await roundTripAudio(48000, tail, tail);
  assert.match(await page.locator('#audio-info').innerText(), /1\.004 秒/);
  console.log(
    'PASS original 8/44.1/48/96 kHz stereo, 30 kHz tone, 1.004 s tail and identical PCM16 samples',
  );
  const media = await readFile(new URL('../tests/fixtures/hunt-video.mp4', import.meta.url));
  await page
    .locator('#audio-input')
    .setInputFiles({ name: 'with-sound.mp4', mimeType: 'audio/mp4', buffer: media });
  await page.waitForFunction(() =>
    document.getElementById('audio-info').textContent.startsWith('with-sound.mp4'),
  );
  const detail = await page.locator('#audio-info').innerText();
  assert.match(detail, /44100 Hz/);
  assert.doesNotMatch(detail, /未确认/);
  const [mp4Wav] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#audio-export').click(),
  ]);
  assert.equal((await readFile(await mp4Wav.path())).readUInt32LE(24), 44100);
  console.log('PASS original 44.1 kHz MP4 audio, decoded WAV readback');
  const samples = Float32Array.from({ length: 16000 }, (_, i) => (i < 8000 ? 0.2 : 0.7));
  await page.locator('#audio-input').setInputFiles({
    name: 'two-halves.wav',
    mimeType: 'audio/wav',
    buffer: Buffer.from(wavEncode([samples], 8000)),
  });
  await page.waitForFunction(() => !document.getElementById('audio-reverse').disabled);
  for (const [end, error] of [
    ['0.000002', /片段过短/],
    ['2.000125', /片段范围/],
  ]) {
    await page.locator('#audio-end').fill(end);
    assert.ok(await page.locator('#audio-clip-notebook').isDisabled());
    assert.ok(await page.locator('#audio-clip-graphics').isDisabled());
    await page.locator('#audio-export').click();
    assert.match(await page.locator('#audio-status').innerText(), error);
  }
  await page.locator('#audio-end').fill('2');
  assert.ok(await page.locator('#audio-clip-notebook').isEnabled());
  await page.locator('#min-hz').fill('');
  await page.locator('#min-hz').pressSequentially('1e');
  assert.ok(await page.locator('#min-hz').evaluate((n) => n.validity.badInput));
  await page.locator('#audio-spectrum').click();
  await page.waitForFunction(() => !document.getElementById('audio-spectrum').disabled);
  assert.match(await page.locator('#audio-status').innerText(), /频率范围/);
  assert.ok(await page.locator('#spectrum-download').isDisabled());
  await page.locator('#min-hz').fill('0');
  await page.locator('#audio-spectrum').click();
  await page.waitForFunction(() => !document.getElementById('spectrum-download').disabled);
  await page.evaluate(() => {
    const canvas = document.getElementById('spectrogram-canvas');
    const encode = canvas.toBlob.bind(canvas);
    canvas.toBlob = (callback, type) => {
      delete canvas.toBlob;
      encode((blob) => (window.finishSpectrum = () => callback(blob)), type);
    };
  });
  await page.locator('#spectrum-download').click();
  await page.waitForFunction(() => window.finishSpectrum);
  await page.locator('#min-hz').fill('50');
  assert.equal(
    await page.evaluate(() => {
      let clicked = false;
      const listener = (e) => {
        if (e.target.download === 'arg-spectrogram.png') clicked = true;
      };
      document.addEventListener('click', listener);
      window.finishSpectrum();
      document.removeEventListener('click', listener);
      return clicked;
    }),
    false,
    'a pending PNG export must not download a stale spectrum',
  );
  console.log('PASS sample limits, invalid frequency draft and pending spectrum export');
  await page.locator('#audio-reverse').click();
  await page.locator('#audio-start').fill('0');
  await page.locator('#audio-end').fill('.25');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#audio-export').click(),
  ]);
  const bytes = await readFile(await download.path());
  assert.ok(
    bytes.readInt16LE(44 + 500) / 32767 > 0.65,
    'reversed clip uses the final source quarter, not the beginning',
  );
  await page.evaluate(() => {
    window.originalWorker = window.Worker;
    window.Worker = class extends window.originalWorker {
      constructor(url, options) {
        super(url, options);
        this.reviewAudio = String(url).endsWith('/audio-worker.js');
        this.reviewSSTV = String(url).includes('/sstv/worker/');
      }
      postMessage(data, ...rest) {
        if (this.reviewAudio) {
          window.pendingAudio = true;
          return;
        }
        if (this.reviewSSTV) {
          window.sstvSamples = [data.samples[1000], data.samples.at(-1001)];
          return;
        }
        return super.postMessage(data, ...rest);
      }
    };
  });
  await page.locator('#audio-spectrum').click();
  await page.waitForFunction(() => window.pendingAudio);
  await chooseNativeTask(page, 'native:audio-music');
  await chooseNativeTask(page, 'native:audio-spectrum');
  assert.equal(
    await page.locator('#audio-spectrum').isDisabled(),
    false,
    'cancelled analysis restores reusable controls',
  );
  assert.equal(await page.locator('#audio-output').inputValue(), '');
  assert.equal(await page.locator('#audio-status').textContent(), '');
  await chooseNativeTask(page, 'native:audio-sstv');
  await page.locator('#sstv-run').click();
  const snapshot = await page.evaluate(() => window.sstvSamples);
  assert.ok(
    snapshot[0] > 0.65 && snapshot[1] < 0.25,
    'SSTV sees the same reversed PCM as other audio tools',
  );
  await page.locator('#sstv-stop').click();
  await page.evaluate(() => (window.Worker = window.originalWorker));
  const player = page.locator('#audio-player');
  await player.evaluate((audio) => audio.play());
  const src = await player.getAttribute('src');
  await chooseNativeTask(page, 'native:morse-audio');
  assert(await player.evaluate((audio) => audio.paused));
  assert.equal(await player.getAttribute('src'), src);
  await page.selectOption('#morse-direction', 'decode');
  const sourceName = page.locator('#morse-file ~ [data-ui=file-name]');
  assert.equal(await sourceName.textContent(), 'two-halves.wav');
  const morse = morseFixture('SOS TEST', { sampleRate: 96000 });
  await page.locator('#morse-audio-input input[type=file]').setInputFiles({
    name: 'morse96.wav',
    mimeType: 'audio/wav',
    buffer: Buffer.from(wavEncode([morse.samples], morse.sampleRate)),
  });
  await page.waitForFunction(() =>
    document.getElementById('morse-source-info').textContent.includes('96000 Hz'),
  );
  assert.equal(await sourceName.textContent(), 'morse96.wav');
  assert.equal(await page.locator('#morse-file').inputValue(), '');
  await page.locator('#morse-run').click();
  await page.waitForFunction(() => !document.getElementById('morse-run').disabled);
  assert.match(await page.locator('#morse-status').innerText(), /已完成识别/);
  assert.equal((await page.locator('#morse-output').inputValue()).trim(), 'SOS TEST');
  assert.match(await page.locator('#audio-info').textContent(), /96000 Hz/);
  await chooseNativeTask(page, 'native:file');
  for (const target of ['native:audio-spectrum', 'native:hex-editor']) {
    await page.evaluate(() => {
      const read = File.prototype.arrayBuffer;
      File.prototype.arrayBuffer = async function () {
        if (this.name !== 'pending.bin') return read.call(this);
        File.prototype.arrayBuffer = read;
        const bytes = await read.call(this);
        return new Promise((resolve) => {
          window.finishFileRead = () => {
            delete window.finishFileRead;
            resolve(bytes);
          };
        });
      };
    });
    await page.locator('#file-input').setInputFiles({
      name: 'pending.bin',
      mimeType: 'application/octet-stream',
      buffer: Buffer.from('pending read'),
    });
    await page.waitForFunction(() => window.finishFileRead);
    await chooseNativeTask(page, target);
    await page.evaluate(() => window.finishFileRead());
    assert.equal(await page.locator('#file-output').inputValue(), '');
    assert.equal(await page.locator('#file-stats').textContent(), '');
    assert.ok(await page.locator('#file-original-notebook').isDisabled());
    await chooseNativeTask(page, 'native:file');
    assert.ok(await page.locator('#file-hash').isDisabled());
  }
  console.log('PASS leaving during file import discards pending reads across panels and tasks');
  await page
    .locator('#file-input')
    .setInputFiles({ name: 'clue.txt', mimeType: 'text/plain', buffer: Buffer.from('ARG review') });
  await page.waitForFunction(() => !document.getElementById('file-hash').disabled);
  await page.locator('#file-hash').click();
  await page.waitForFunction(() =>
    document.getElementById('file-output').value.startsWith('SHA-256'),
  );
  assert.match(await page.locator('#file-output').inputValue(), /^[\s\S]*[a-f0-9]{64}$/);
  await page.locator('#file-hex').click();
  assert.match(await page.locator('#file-output').inputValue(), /ARG review/);
  await page.locator('#hex-offset').fill('2');
  assert.equal(
    await page.locator('#file-output').inputValue(),
    '',
    'changing dump offset clears the old visible result as well as its notebook lease',
  );
  assert.equal(await page.locator('#file-status').textContent(), '');
  const offsetBox = page.locator('#hex-offset');
  await offsetBox.fill('');
  await offsetBox.pressSequentially('2e');
  assert.ok(await offsetBox.evaluate((field) => field.validity.badInput));
  await page.locator('#file-hex').click();
  assert.match(await page.locator('#file-status').innerText(), /完整的整数/);
  for (const id of [
    'file-save-text',
    'file-copy',
    'file-analysis-notebook',
    'file-analysis-graphics',
  ])
    assert.ok(await page.locator('#' + id).isDisabled(), id);
  await offsetBox.fill('0');
  await page.locator('#file-hex').click();
  assert.match(await page.locator('#file-output').inputValue(), /ARG review/);
  // A rejected permission prompt must not restart a copy of an obsolete file
  // or report. Never touch the machine clipboard, including on the fallback.
  const copy = page.locator('#file-copy');
  const status = page.locator('#file-status');
  const temporaryFields = page.locator('body > textarea');
  const beforeCopy = await temporaryFields.count();
  await page.evaluate(() => {
    window.fileCopies = [];
    window.fileFallbacks = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: (text) =>
          new Promise((resolve, reject) => window.fileCopies.push({ text, resolve, reject })),
      },
    });
    document.execCommand = (command) => {
      if (command !== 'copy') throw Error(command);
      window.fileFallbacks.push(document.activeElement.value);
      if (window.fileFallbacks.length > 1) throw Error('Clipboard unavailable');
      return true;
    };
  });
  const beginCopy = async (count) => {
    await copy.click();
    await page.waitForFunction((n) => window.fileCopies.length === n, count);
  };
  const finishCopy = async (index, accepted = false) => {
    await page.evaluate(
      ([i, ok]) => {
        const pending = window.fileCopies[i];
        if (ok) pending.resolve();
        else pending.reject(Error('Clipboard unavailable'));
      },
      [index, accepted],
    );
  };
  try {
    await beginCopy(1);
    await page.locator('#file-strings').click();
    const stringsStatus = await status.innerText();
    await finishCopy(0);
    assert.equal(await status.innerText(), stringsStatus);
    await beginCopy(2);
    await beginCopy(3);
    await finishCopy(2, true);
    await finishCopy(1);
    assert.equal(await status.innerText(), '结果已复制');
    await beginCopy(4);
    await page.locator('#file-input').setInputFiles({
      name: 'replacement.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('new file'),
    });
    await page.waitForFunction(() =>
      document.querySelector('#file-output').value.includes('replacement.txt'),
    );
    await finishCopy(3);
    assert.deepEqual(await page.evaluate(() => window.fileFallbacks), []);
    await beginCopy(5);
    await finishCopy(4);
    assert.deepEqual(await page.evaluate(() => window.fileFallbacks), [
      await page.locator('#file-output').inputValue(),
    ]);
    assert.equal(await status.innerText(), '结果已复制');
    assert.ok(await copy.evaluate((node) => document.activeElement === node));
    await beginCopy(6);
    await finishCopy(5);
    assert.match(await status.innerText(), /复制失败/);
    assert.equal(await temporaryFields.count(), beforeCopy);
  } finally {
    await page.evaluate(() => {
      delete document.execCommand;
      delete navigator.clipboard;
      delete window.fileCopies;
      delete window.fileFallbacks;
    });
  }
  console.log('PASS stale file clipboard requests, fallback, focus and cleanup');
  for (const length of [4096, 210000]) {
    const first = 'A'.repeat(length - 7) + 'END_SIG';
    await page.locator('#file-input').setInputFiles({
      name: 'long.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from(first + '\0NEXT_VALID'),
    });
    await page.waitForFunction(() =>
      document.querySelector('#file-output').value.includes('long.txt'),
    );
    await page.locator('#file-strings').click();
    const expected =
      '0x00000000  ' + first + '\n0x' + (length + 1).toString(16).padStart(8, '0') + '  NEXT_VALID';
    const preview = await page.locator('#file-output').inputValue();
    if (length === 4096) assert.equal(preview, expected);
    else assert.match(preview, /仅预览/);
    const [saved] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#file-save-text').click(),
    ]);
    assert.equal(await readFile(await saved.path(), 'utf8'), expected);
  }
  assert.deepEqual(errors, []);
  console.log(
    'PASS: preview-aligned WAV clip, shared reversed SSTV snapshot, cancelled audio controls, preserved upload, real SHA-256 and immediate dump invalidation.',
  );
} finally {
  await browser.close();
}
