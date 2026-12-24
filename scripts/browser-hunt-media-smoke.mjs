import { chooseNativeTask } from './browser-navigation.mjs';
import { robot36 } from '../tests/fixtures/sstv.mjs';
import { wavEncode } from '../public/media.js';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const ctx = await browser.newContext({ viewport: { width: 1365, height: 1000 } });
const missing = [],
  errors = [],
  external = [];
await ctx.route('**/*', async (r) => {
  const u = new URL(r.request().url());
  if (u.hostname !== 'arg-tools.test') {
    external.push(u.href);
    return r.abort();
  }
  const file = resolve('public', '.' + u.pathname + (u.pathname.endsWith('/') ? 'index.html' : ''));
  try {
    await r.fulfill({
      body: await readFile(file),
      contentType:
        {
          '.js': 'text/javascript',
          '.mjs': 'text/javascript',
          '.html': 'text/html',
          '.css': 'text/css',
          '.wasm': 'application/wasm',
          '.json': 'application/json',
          '.py': 'text/plain',
          '.woff2': 'font/woff2',
          '.gz': 'application/gzip',
        }[extname(file)] || 'application/octet-stream',
    });
  } catch {
    missing.push(u.pathname);
    await r.fulfill({ status: 404, body: 'not found' });
  }
});
const p = await ctx.newPage();
p.on('pageerror', (e) => errors.push(e.message));
try {
  await p.goto('https://arg-tools.test/index.html#video');
  await p.locator('#video-file').setInputFiles('tests/fixtures/hunt-video.mp4');
  await p.locator('#video-run').click();
  await p.waitForFunction(
    () => /完成|失败/.test(document.getElementById('video-status').textContent),
    null,
    { timeout: 120000 },
  );
  assert.match(await p.locator('#video-status').textContent(), /完成/);
  assert.equal(await p.locator('#video-results img').count(), 1);
  console.log('FFmpeg real video frame extraction passed');
  await chooseNativeTask(p, 'native:video-audio');
  await p.locator('#video-range').selectOption('clip');
  await p.locator('#video-duration').fill('1');
  await p.locator('#video-run').click();
  await p.waitForFunction(
    () => /完成|失败/.test(document.getElementById('video-status').textContent),
    null,
    { timeout: 120000 },
  );
  assert.match(await p.locator('#video-status').textContent(), /完成/);
  assert.equal(await p.locator('#video-results audio').count(), 1);
  console.log('FFmpeg audio extraction passed');
  await chooseNativeTask(p, 'native:video-native');
  assert.equal(await p.locator('#video-native-args').isVisible(), false);
  assert.equal(await p.locator('#video-format').isVisible(), true);
  for (const format of ['mp4', 'webm', 'mkv', 'mp3', 'wav', 'flac']) {
    console.log('Converting ' + format);
    await p.locator('#video-format').selectOption(format);
    await p.locator('#video-run').click();
    await p
      .waitForFunction(
        () =>
          /完成|失败/.test(document.getElementById('video-status').textContent) ||
          document.getElementById('video-status').classList.contains('error'),
        null,
        { timeout: 120000 },
      )
      .catch(async (e) => {
        console.log(
          'Conversion diagnostics',
          format,
          await p.locator('#video-status').textContent(),
          await p.locator('#video-log').textContent(),
          errors,
        );
        throw e;
      });
    assert.match(
      await p.locator('#video-status').textContent(),
      /完成/,
      format + ' ' + (await p.locator('#video-log').textContent()),
    );
    const download = p.waitForEvent('download');
    await p.getByRole('link', { name: '下载 converted.' + format, exact: true }).click();
    const file = await download,
      bytes = await readFile(await file.path());
    assert.ok(bytes.length > 100, format + ' contains real media');
    if (format === 'wav') assert.equal(bytes.subarray(0, 4).toString(), 'RIFF');
    if (format === 'flac') assert.equal(bytes.subarray(0, 4).toString(), 'fLaC');
  }
  console.log('FFmpeg all six form-selected media conversions passed');
  await chooseNativeTask(p, 'native:image-stereo');
  const image = await p.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 240;
    c.height = 120;
    const x = c.getContext('2d');
    for (let i = 0; i < 240; i++) {
      x.fillStyle = `rgb(${(i % 30) * 8},${(i % 30) * 8},${(i % 30) * 8})`;
      x.fillRect(i, 0, 1, 120);
    }
    return c.toDataURL().split(',')[1];
  });
  await p.locator('#image-input').setInputFiles({
    name: 'periodic.png',
    mimeType: 'image/png',
    buffer: Buffer.from(image, 'base64'),
  });
  await p.waitForFunction(() => !document.getElementById('image-download').disabled);
  await p.locator('#stereo-auto').click();
  await p.waitForFunction(() =>
    document.getElementById('image-status').textContent.includes('立体图差分'),
  );
  assert.ok(+(await p.locator('#stereo-shift').inputValue()) > 0);
  console.log('Stereogram worker passed');
  await chooseNativeTask(p, 'native:image-barcode');
  await p.locator('#barcode-read').click();
  await p.waitForFunction(
    () => document.getElementById('image-status').textContent === '未识别到条码。',
    null,
    { timeout: 20000 },
  );
  assert.equal(
    await p.locator('#image-output').inputValue(),
    '',
    'a no-code image does not publish a fictitious successful result',
  );
  assert.equal(
    await p.locator('#image-copy').isDisabled(),
    true,
    'no-hit output cannot be copied as a valid result',
  );
  console.log('ZXing WASM loaded and no-code image accurately reports no match');
  const qrPNG = await p.evaluate(async () => {
    const { CyberChefClient } = await import('./cyberchef-client.js');
    const client = new CyberChefClient();
    try {
      await client.ready;
      const output = await client.bake('ARG QR 12345', [
        { op: 'Generate QR Code', args: ['PNG', 5, 4, 'Medium'] },
      ]);
      return String(output.result).match(/data:image\/png;base64,([A-Za-z0-9+/=]+)/)?.[1];
    } finally {
      client.close();
    }
  });
  assert.ok(qrPNG);
  await p
    .locator('#image-input')
    .setInputFiles({ name: 'qr.png', mimeType: 'image/png', buffer: Buffer.from(qrPNG, 'base64') });
  await p.waitForFunction(
    () => document.getElementById('image-status').textContent === '图片已载入',
  );
  await p.locator('#barcode-read').click();
  await p.waitForFunction(() =>
    document.getElementById('image-status').textContent.includes('识别完成'),
  );
  assert.match(await p.locator('#image-output').inputValue(), /ARG QR 12345/);
  console.log('ZXing real QR decode passed');
  await chooseNativeTask(p, 'native:audio-sstv');
  await p.locator('#audio-input').setInputFiles('tests/fixtures/sstv-test.mp3');
  await p.waitForFunction(() => !document.getElementById('audio-export').disabled);
  await p.locator('#sstv-run').click();
  await p.waitForFunction(
    () => /解码完成|未能解码|解码失败/.test(document.getElementById('sstv-status').textContent),
    null,
    { timeout: 120000 },
  );
  assert.match(await p.locator('#sstv-status').textContent(), /解码完成/);
  console.log('SSTV real audio decoded', await p.locator('#sstv-status').textContent());
  assert.match(await p.locator('#sstv-status').textContent(), /Scottie 1/);
  assert.match(await p.locator('#audio-limits').textContent(), /96 MB/);
  await p.locator('#sstv-start').fill('5');
  assert.ok(await p.locator('#sstv-download').isDisabled());
  const { samples, sampleRate } = robot36();
  await p.locator('#audio-input').setInputFiles({
    name: 'robot.wav',
    mimeType: 'audio/wav',
    buffer: Buffer.from(wavEncode([samples, samples], sampleRate)),
  });
  await p.waitForFunction(() =>
    document.getElementById('audio-info').textContent.includes('robot.wav /'),
  );
  assert.equal(await p.locator('#sstv-start').inputValue(), '0', '载入新录音后从头接收');
  const manual = p.getByRole('button', { name: '手动选择模式', exact: true });
  assert.ok(await p.locator('#sstv-mode-field').isHidden());
  for (const mode of ['auto', 'R36']) {
    if (mode !== 'auto') {
      await manual.click();
      assert.equal(await manual.getAttribute('aria-pressed'), 'true');
      assert.ok(await p.locator('#sstv-mode-field').isVisible());
      assert.equal(await p.locator('#sstv-run').innerText(), '强制解码');
      await p.locator('#sstv-mode').selectOption('M1', { force: true });
      await p.locator('#sstv-run').click();
      await p.waitForFunction(() => !document.getElementById('sstv-download').disabled);
      assert.match(
        await p.locator('#sstv-status').textContent(),
        /试绘结果.*Martin 1.*未锁定行同步/,
      );
      await p.locator('#sstv-mode').selectOption(mode, { force: true });
    }
    assert.ok(await p.locator('#sstv-download').isDisabled());
    await p.locator('#sstv-run').click();
    await p.waitForFunction(() => !document.getElementById('sstv-download').disabled);
    assert.equal(
      await p.locator('#sstv-status').textContent(),
      '解码完成 · Robot 36 · ' + (mode === 'auto' ? 'VIS 8' : '手动制式') + ' · 320 × 240',
    );
    const colors = await p
      .locator('#sstv-canvas')
      .evaluate((c) =>
        [80, 240].map((x) => [...c.getContext('2d').getImageData(x, 239, 1, 1).data]),
      );
    assert.ok(colors[0][0] > 240 && colors[0][2] < 15 && colors[1][2] > 240 && colors[1][0] < 15);
  }
  const [pngDownload] = await Promise.all([
    p.waitForEvent('download'),
    p.locator('#sstv-download').click(),
  ]);
  assert.equal(pngDownload.suggestedFilename(), 'SSTV.png');
  await p.locator('#sstv-auto').click();
  assert.ok(await p.locator('#sstv-mode-field').isHidden());
  assert.ok(await p.locator('#sstv-download').isDisabled());
  assert.equal(await p.locator('#sstv-run').innerText(), '解码 SSTV');
  await p.locator('#sstv-start').fill('40');
  assert.ok(await p.locator('#sstv-download').isDisabled());
  await p.locator('#sstv-run').click();
  assert.match(await p.locator('#sstv-status').textContent(), /起点必须/);
  console.log('SSTV Robot 36 auto, manual, RGB, PNG and invalidation passed');
  console.log({ missing, errors, external });
  assert.equal(missing.length, 0);
  assert.equal(errors.length, 0);
  assert.equal(external.length, 0);
} finally {
  await browser.close();
}
