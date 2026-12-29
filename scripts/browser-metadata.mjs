import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import assert from 'node:assert/strict';
import { chooseNativeTask } from './browser-navigation.mjs';
import { chunk } from '../tests/fixtures/animation.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
try {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== 'arg-tools.test') return route.abort();
    const file = resolve('public', '.' + (url.pathname === '/' ? '/index.html' : url.pathname));
    const types = {
      '.html': 'text/html',
      '.js': 'text/javascript',
      '.css': 'text/css',
      '.svg': 'image/svg+xml',
      '.txt': 'text/plain',
      '.json': 'application/json',
      '.woff2': 'font/woff2',
    };
    try {
      await route.fulfill({
        status: 200,
        contentType: types[extname(file)] || 'application/octet-stream',
        body: await readFile(file),
      });
    } catch {
      await route.fulfill({ status: 404, body: 'Not found' });
    }
  });
  const page = await context.newPage();
  const errors = [],
    externalMethods = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('request', (request) => {
    if (new URL(request.url()).hostname !== 'arg-tools.test')
      externalMethods.push(request.method());
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.log('Browser:', msg.text().slice(0, 300));
  });
  page.on('pageerror', (error) => console.log('Runtime error:', error.message));
  page.on('requestfailed', (req) =>
    console.log('Failed request:', req.url().split('?')[0], req.failure()?.errorText),
  );
  await page.goto('https://arg-tools.test/#image');
  await page.waitForFunction(() => document.documentElement.dataset.startupState === 'ready');
  async function task(id) {
    await chooseNativeTask(page, 'native:' + id);
  }
  await task('image-exif');
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 800;
    canvas.height = 150;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, 800, 150);
    ctx.fillStyle = 'black';
    ctx.font = 'bold 64px Arial';
    ctx.fillText('ARG TOOLS 12345', 30, 100);
    return canvas.toDataURL().split(',')[1];
  });
  await page.locator('#image-input').setInputFiles({
    name: 'metadata-test.png',
    mimeType: 'image/png',
    buffer: Buffer.from(png, 'base64'),
  });
  await page.waitForFunction(
    () => document.getElementById('image-status').textContent === '图片已载入',
  );
  await page.locator('#image-exif').click();
  await page.waitForFunction(
    () =>
      document.getElementById('image-status').textContent === '元数据读取完成' ||
      document.getElementById('image-status').classList.contains('error'),
    null,
    { timeout: 60000 },
  );
  assert.equal(await page.locator('#image-status').textContent(), '元数据读取完成');
  const raw = Buffer.from(png, 'base64');
  // Little-endian TIFF with IFD0 → ExifIFD and two ASCII fields.
  const exif = Buffer.alloc(83);
  exif.write('II');
  exif.writeUInt16LE(42, 2);
  exif.writeUInt32LE(8, 4);
  exif.writeUInt16LE(1, 8);
  exif.writeUInt16LE(2, 26);
  for (const [at, tag, type, size, offset] of [
    [10, 0x8769, 4, 1, 26],
    [28, 0x9003, 2, 20, 56],
    [40, 0x9011, 2, 7, 76],
  ]) {
    exif.writeUInt16LE(tag, at);
    exif.writeUInt16LE(type, at + 2);
    exif.writeUInt32LE(size, at + 4);
    exif.writeUInt32LE(offset, at + 8);
  }
  exif.write('2025:03:01 11:15:00', 56);
  exif.write('+02:00', 76);
  const image = Buffer.concat([
    raw.subarray(0, 33),
    chunk('eXIf', exif),
    ...['Title\0Café au lait © Léa', 'Author\0Jürgen Gómez', 'Clé\0À', 'Clé\0É'].map((field) =>
      chunk('tEXt', Buffer.from(field, 'latin1')),
    ),
    raw.subarray(33),
  ]);
  await page.locator('#image-input').setInputFiles({
    name: 'metadata-latin1.png',
    mimeType: 'image/png',
    buffer: image,
  });
  await page.waitForFunction(
    () => document.getElementById('image-status').textContent === '图片已载入',
  );
  await page.locator('#image-exif').click();
  await page.waitForFunction(
    () => document.getElementById('image-status').textContent === '元数据读取完成',
  );
  const report = JSON.parse(await page.locator('#image-output').inputValue());
  assert.equal(report.DateTimeOriginal, '2025:03:01 11:15:00');
  assert.equal(report.OffsetTimeOriginal, '+02:00');
  assert.equal(report.Title, 'Café au lait © Léa');
  assert.equal(report.Author, 'Jürgen Gómez');
  assert.deepEqual(report.Clé, ['À', 'É']);
  assert.equal(JSON.stringify(report).includes('�'), false);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#image-save-text').click(),
  ]);
  assert.deepEqual(JSON.parse(await readFile(await download.path(), 'utf8')), report);
  console.log('PASS: locally pinned EXIF component, no external requests');
  assert.equal(await page.locator('#image-ocr').count(), 0);
  assert.deepEqual(errors, []);
  assert.deepEqual(externalMethods, []);
} finally {
  await browser.close();
}
