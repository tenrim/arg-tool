import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { deflateSync } from 'node:zlib';
import assert from 'node:assert/strict';
import { chooseNativeTask } from './browser-navigation.mjs';
import { png as fixture } from '../tests/fixtures/animation.mjs';
import { pngSamples } from '../public/animation/core.js';
const { chromium } = createRequire(import.meta.url)('playwright');
function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]),
    out = Buffer.alloc(body.length + 8);
  let crc = 0xffffffff;
  for (const byte of body) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  out.writeUInt32BE(data.length);
  body.copy(out, 4);
  out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, out.length - 4);
  return out;
}
const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  header = Buffer.alloc(13);
header.writeUInt32BE(8);
header.writeUInt32BE(1, 4);
header[8] = 8;
header[9] = 6;
// RGB hidden behind alpha=0 must survive the decoder; canvas re-encoding loses it.
const pixels = Buffer.from(
  Array.from({ length: 32 }, (_, i) => (i % 4 === 0 ? Number('01000001'[i / 4]) : 0)),
);
const ihdr = chunk('IHDR', header),
  idat = chunk('IDAT', deflateSync(Buffer.concat([Buffer.from([0]), pixels]))),
  iend = chunk('IEND', Buffer.alloc(0));
const png = Buffer.concat([signature, ihdr, idat, iend]);
// A complete empty ZIP archive appended after PNG IEND reproduces the report.
const zip = Buffer.from('504b0506000000000000000000000000000000000000', 'hex');
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
try {
  const context = await browser.newContext({ serviceWorkers: 'block' }),
    errors = [],
    external = [];
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== 'arg.test') {
      external.push(url.href);
      return route.abort();
    }
    const file = resolve('public', '.' + (url.pathname === '/' ? '/index.html' : url.pathname));
    try {
      await route.fulfill({
        body: await readFile(file),
        contentType:
          {
            '.html': 'text/html',
            '.js': 'text/javascript',
            '.css': 'text/css',
            '.json': 'application/json',
            '.woff2': 'font/woff2',
          }[extname(file)] || 'application/octet-stream',
      });
    } catch {
      await route.fulfill({ status: 404, body: 'Not found' });
    }
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('https://arg.test/#image');
  async function task(id) {
    await chooseNativeTask(page, 'native:' + id);
  }
  async function upload(buffer, name = 'test.png', error = false) {
    let onError;
    const failure = new Promise((_, reject) => {
      onError = (e) => reject(e);
      page.once('pageerror', onError);
    });
    try {
      await page.locator('#image-input').setInputFiles({ name, mimeType: 'image/png', buffer });
      await Promise.race([
        failure,
        page.waitForFunction(() => {
          const s = document.getElementById('image-status');
          return s.textContent === '图片已载入' || s.classList.contains('error');
        }),
      ]);
      assert.equal(
        await page.locator('#image-status').evaluate((n) => n.classList.contains('error')),
        error,
        await page.locator('#image-status').textContent(),
      );
    } finally {
      page.removeListener('pageerror', onError);
    }
  }
  async function extractA() {
    await task('image-steg');
    await page.locator('#lsb-run').click();
    await page.waitForFunction(() =>
      document.getElementById('image-output').value.includes('UTF-8 预览：\nA'),
    );
    const downloading = page.waitForEvent('download');
    await page.locator('#lsb-download').click();
    assert.deepEqual(await readFile(await (await downloading).path()), Buffer.from('A'));
  }
  await upload(Buffer.concat([png, zip]), 'with-zip.png');
  await extractA();
  await task('image-png');
  await page.locator('#image-png').click();
  await page.waitForFunction(
    () => document.getElementById('image-status').textContent === '数据块读取完成',
  );
  assert.deepEqual(JSON.parse(await page.locator('#image-output').inputValue()).at(-1), {
    type: 'IEND 后附加数据',
    offset: png.length,
    bytes: zip.length,
  });
  // Trailers of any size are data, not another PNG chunk (including a partial header).
  for (const tail of [Buffer.from([1]), Buffer.alloc(11, 255), Buffer.alloc(128, 255)])
    await upload(Buffer.concat([png, tail]));
  const invalidCRC = Buffer.from(png);
  invalidCRC[invalidCRC.length - 1] ^= 1;
  const hugeChunk = Buffer.from(png);
  hugeChunk.writeUInt32BE(0x7fffffff, 33);
  for (const broken of [
    png.subarray(0, 4),
    png.subarray(0, -1),
    png.subarray(0, -12),
    hugeChunk,
    invalidCRC,
    Buffer.concat([signature, chunk('IHDR', header.subarray(0, 8)), idat, iend]),
  ]) {
    await upload(broken, 'broken.png', true);
    assert.equal(await page.locator('#image-output').inputValue(), '');
    assert.ok(await page.locator('#lsb-run').isDisabled());
    assert.ok(await page.locator('#image-png').isDisabled());
  }
  // IEND text inside a chunk payload must not terminate parsing.
  await upload(
    Buffer.concat([
      signature,
      ihdr,
      chunk('tEXt', Buffer.from('note\0IEND in payload')),
      idat,
      iend,
      zip,
    ]),
  );
  await extractA();
  await upload(png, 'recovered.png');
  await extractA();
  async function download(button) {
    const [saved] = await Promise.all([page.waitForEvent('download'), button.click()]);
    return readFile(await saved.path());
  }
  const wide = Buffer.from([...'01000001'].flatMap((b) => [54, +b, 32, 9, 40, 81, 255, 255]));
  await upload(fixture({ width: 8, depth: 16, rows: [0, ...wide] }), '16bit.png');
  await extractA();
  assert.deepEqual(await download(page.getByRole('button', { name: '下载原始 RGBA' })), wide);
  assert.equal(await page.locator('#lsb-simple-bit option').count(), 16);
  await task('image-planes');
  await page.locator('#image-mode').selectOption('rgb');
  const downloadView = page.locator('#image-download');
  const combined = await download(downloadView);
  await task('image-steg');
  assert.equal(await page.locator('#image-mode').inputValue(), 'r');
  const switched = await download(downloadView);
  assert.notDeepEqual(switched, combined);
  assert.deepEqual(
    [...pngSamples(switched).raw],
    [...'01000001'].flatMap((b) => (b === '0' ? [255, 255, 255, 255] : [0, 0, 0, 255])),
  );
  await page.locator('#image-view').click();
  assert.deepEqual(await download(downloadView), switched);
  await page.locator('#image-bit').fill('15');
  await page.waitForFunction(() =>
    document.querySelector('#image-status').textContent.includes('第 15 位'),
  );
  await page.locator('#image-mode').selectOption('invert');
  assert.deepEqual(
    [...pngSamples(await download(downloadView)).raw],
    Array.from({ length: 8 }, () => [201, 223, 215, 255]).flat(),
    'A 16-bit plane selection must not be forwarded into the RGBA8 adjustment',
  );
  await page.locator('#image-mode').selectOption('r');
  await page.waitForFunction(() =>
    document.querySelector('#image-status').textContent.includes('第 15 位'),
  );
  await page.locator('#lsb-simple-bit').selectOption('15');
  await upload(png, '8bit.png');
  assert.equal(await page.locator('#image-bit').inputValue(), '0');
  assert.equal(await page.locator('#lsb-simple-bit option').count(), 8);
  assert.equal(await page.locator('#lsb-simple-bit').inputValue(), '0');
  await extractA();
  const chunkText = Buffer.from('Comment\0' + 'x'.repeat(4088) + 'END_SIG');
  await upload(
    Buffer.concat([signature, ihdr, idat, chunk('tEXt', chunkText), iend]),
    'text-chunk.png',
  );
  await task('image-png');
  await page.locator('#image-png').click();
  await page.waitForFunction(() =>
    document.querySelector('#image-status').textContent.includes('数据块读取完成'),
  );
  const report = JSON.parse((await download(page.locator('#image-save-text'))).toString('utf8'));
  assert.equal(report.find((row) => row.type === 'tEXt').text, chunkText.toString('latin1'));
  await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, 'writeText', {
      configurable: true,
      value: () => new Promise((resolve) => (window.finishImageCopy = resolve)),
    });
  });
  await page.locator('#image-copy').click();
  await upload(
    fixture({ width: 8, rows: [0, ...pixels], frames: [{}, { rows: [0, ...Buffer.alloc(32)] }] }),
    'transparent.apng',
  );
  await page.evaluate(() => {
    delete navigator.clipboard.writeText;
    window.finishImageCopy();
    delete window.finishImageCopy;
  });
  assert.equal(await page.locator('#image-status').textContent(), '图片已载入');
  assert.equal(await page.locator('#image-output').inputValue(), '');
  await page.locator('#image-png').click();
  await page.waitForFunction(() =>
    document.querySelector('#image-status').textContent.includes('数据块读取完成'),
  );
  const animation = JSON.parse(await page.locator('#image-output').inputValue());
  assert.ok(animation.some((row) => row.type === 'fdAT'));
  await extractA();
  await task('image-steg');
  await page.evaluate(async () =>
    (await import('./preferences.js')).setPreferences({ showAdvancedParameters: true }),
  );
  const extras = page.locator('#steg-extras');
  const payload = Buffer.from('ARG_2026');
  const uploadPayload = async (buffer) => {
    const details = extras.locator('details').first();
    if (!(await details.evaluate((n) => n.open))) await details.locator('summary').first().click();
    await page
      .locator('#steg-embed-file')
      .setInputFiles({ name: 'payload.bin', mimeType: 'application/octet-stream', buffer });
    await extras.getByRole('button', { name: '嵌入数据', exact: true }).click();
  };
  const saveView = page.locator('#image-download');
  for (const order of ['Row', 'Column']) {
    for (const alpha of [0, 127, 128, 255]) {
      const row = [0, ...Array.from({ length: 8 }, () => [100, 30, 45, alpha]).flat()];
      const original = fixture({ width: 8, height: 8, rows: Array(8).fill(row).flat() });
      await upload(original, 'carrier-' + order + '-' + alpha + '.png');
      await page.locator('#lsb-pixel-order').selectOption(order);
      await uploadPayload(payload);
      await page.waitForFunction(() =>
        document.querySelector('#steg-extra-output').value.includes('完整载荷'),
      );
      const encoded = await download(saveView);
      const { raw } = pngSamples(encoded);
      for (let i = 0; i < 64; i++) {
        const at = order === 'Row' ? i : (i % 8) * 8 + (i >> 3);
        const bit = (payload[i >> 3] >> (7 - (i % 8))) & 1;
        assert.deepEqual([...raw.slice(at * 4, at * 4 + 4)], [100 | bit, 30, 45, alpha]);
      }
      if (order === 'Column' && alpha === 127) {
        await page.locator('#lsb-simple-bit').selectOption('2');
        assert.equal(await page.locator('#steg-extra-output').inputValue(), '');
        assert.match(await saveView.innerText(), /原图/);
        assert.deepEqual(pngSamples(await download(saveView)).raw, pngSamples(original).raw);
        await uploadPayload(Buffer.from('123456789'));
        await page.waitForFunction(() =>
          document.querySelector('#steg-extras').innerText.includes('超过'),
        );
        assert.equal(await page.locator('#steg-extra-output').inputValue(), '');
        assert.deepEqual(pngSamples(await download(saveView)).raw, pngSamples(original).raw);
        await page.locator('#lsb-simple-bit').selectOption('0');
      }
      await upload(encoded, 'embedded-' + order + '-' + alpha + '.png');
      await page.locator('#lsb-run').click();
      await page.waitForFunction(() =>
        document.querySelector('#image-status').textContent.includes('提取完成'),
      );
      assert.deepEqual(await download(page.locator('#lsb-download')), payload);
    }
  }
  console.log(
    'PASS 4,103-byte PNG text and byte-exact transparent/partial/opaque row/column embedding, reset and retry',
  );
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  console.log(
    'PASS PNG+ZIP, arbitrary tails, raw transparent RGB/LSB bytes, malformed boundaries/CRC, failure recovery, local-only loading',
  );
} finally {
  await browser.close();
}
