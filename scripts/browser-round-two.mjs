import { appPages } from './browser-host.mjs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import assert from 'node:assert/strict';
import { go, chooseOperation, chooseNativeTask } from './browser-navigation.mjs';
import { wavEncode } from '../public/media.js';
import { createArchive } from '../public/round2/archive-engine.js';
import { Midi } from '../public/vendor/round2/midi.js';
const { chromium } = createRequire(import.meta.url)('playwright'),
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
try {
  const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    }),
    missing = [],
    external = [],
    errors = [];
  await context.route('**/*', async (route) => {
    const u = new URL(route.request().url());
    if (u.hostname !== 'arg.test') {
      external.push(u.href);
      return route.abort();
    }
    try {
      const f = resolve('public', '.' + (u.pathname === '/' ? '/index.html' : u.pathname));
      await route.fulfill({
        body: await readFile(f),
        contentType:
          {
            '.html': 'text/html',
            '.js': 'text/javascript',
            '.mjs': 'text/javascript',
            '.css': 'text/css',
            '.json': 'application/json',
            '.wasm': 'application/wasm',
            '.woff2': 'font/woff2',
          }[extname(f)] || 'application/octet-stream',
      });
    } catch {
      missing.push(u.pathname);
      await route.abort();
    }
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  const click = (id) => page.locator('#' + id).click(),
    fill = (id, v) => page.locator('#' + id).fill(v),
    value = (id) => page.locator('#' + id).inputValue(),
    select = (id, v) => page.locator('#' + id).selectOption(v);
  async function status(id, text) {
    await page.waitForFunction(
      ({ id, text }) => document.getElementById(id)?.textContent.includes(text),
      { id, text },
      { timeout: 30000 },
    );
  }
  async function task(id) {
    await chooseNativeTask(page, 'native:' + id);
  }
  await page.goto('https://arg.test/#audio');
  await page.waitForSelector('#panel-audio:not([hidden])');
  assert.equal(
    await page
      .locator('[data-tool=instruments],[data-tool=qrrepair],#panel-instruments,#panel-qrrepair')
      .count(),
    0,
  );
  const rate = 44100,
    samples = Float32Array.from(
      { length: rate },
      (_, i) => 0.5 * Math.sin((i / rate) * 440 * 2 * Math.PI),
    );
  await page.locator('#audio-input').setInputFiles({
    name: 'A4.wav',
    mimeType: 'audio/wav',
    buffer: Buffer.from(wavEncode([samples], rate)),
  });
  await status('audio-info', '1.00 秒');
  await task('audio-music');
  await click('pitch-run');
  await status('pitch-status', '完成');
  assert.match(await value('pitch-output'), /A4,69,44/);
  await click('pitch-melody');
  assert.equal(await page.locator('#audio-play-pane').isVisible(), true);
  assert.equal(await page.locator('#sstv-run').isVisible(), false);
  assert.equal(await page.locator('#audio-input').isVisible(), false);
  assert.match(await value('music-sequence'), /A4:/);
  const midiDownload = page.waitForEvent('download');
  await click('midi-export');
  const exported = await midiDownload;
  const midiBytes = await readFile(await exported.path());
  assert.equal(new Midi(midiBytes).tracks[0].notes[0].midi, 69);
  await page
    .locator('#midi-input')
    .setInputFiles({ name: 'melody.mid', mimeType: 'audio/midi', buffer: midiBytes });
  await status('midi-status', '已读取');
  assert.match(await value('midi-output'), /A4/);
  await click('midi-to-melody');
  await status('midi-status', '已转换');
  await task('audio-sstv');
  assert.equal(await page.locator('#sstv-run').isVisible(), true);
  await task('audio-music');
  assert.equal(await page.locator('#sstv-run').isVisible(), false);
  await fill('pitch-clarity', '0.95');
  assert.equal(await value('pitch-output'), '');
  await click('pitch-run');
  await click('pitch-stop');
  await status('pitch-status', '已停止');
  assert.equal(await value('pitch-output'), '');
  await select('theory-mode', 'chord');
  await fill('theory-input', 'Am');
  await click('theory-run');
  assert.match(await value('theory-output'), /A C E/);
  await click('theory-play');
  assert.match(await value('music-sequence'), /A4:1 C4:1 E4:1/);
  await go(page, 'image');
  const fixture = await page.evaluate(() => {
    function png(second) {
      const c = document.createElement('canvas');
      c.width = c.height = 32;
      const x = c.getContext('2d');
      x.fillStyle = '#ff0000';
      x.fillRect(0, 0, 32, 32);
      if (second) {
        x.fillStyle = '#000000';
        x.fillRect(0, 0, 1, 1);
      }
      return c.toDataURL().split(',')[1];
    }
    return [png(false), png(true)];
  });
  await page.locator('#image-input').setInputFiles({
    name: 'a.png',
    mimeType: 'image/png',
    buffer: Buffer.from(fixture[0], 'base64'),
  });
  await status('image-info', '32 × 32');
  await task('image-compare');
  await page.locator('#compare-input').setInputFiles({
    name: 'b.png',
    mimeType: 'image/png',
    buffer: Buffer.from(fixture[1], 'base64'),
  });
  await status('compare-info', '32 × 32');
  await select('compare-mode', 'difference');
  await click('compare-run');
  await status('compare-status', '差异 1 / 1024');
  assert.deepEqual(
    await page
      .locator('#compare-canvas')
      .evaluate((c) => [...c.getContext('2d').getImageData(0, 0, 1, 1).data]),
    [255, 0, 0, 255],
  );
  await task('image-color');
  await click('color-load');
  await fill('color-x', '5');
  await fill('color-y', '5');
  await click('color-read');
  assert.match(await value('color-output'), /HEX #ff0000/);
  await fill('color-hex', '#11223380');
  await click('color-convert');
  assert.match(await value('color-output'), /Alpha 0.502/);
  await task('image-compare');
  await select('compare-mode', 'perceptual');
  assert.equal(await page.locator('#compare-canvas').isVisible(), false);
  await click('compare-run');
  await status('compare-status', '差异 1 / 1024');
  // Shared image is sent directly to the existing QR sampler, without a second upload or window.
  await task('image-qr');
  await click('qr-use-image');
  await status('qr-status', '图片 32 × 32');
  assert.equal(await page.locator('#qr-preview').isVisible(), true);
  await go(page, 'file');
  const zip = createArchive([
    { name: '线索.txt', bytes: new TextEncoder().encode('第二轮 ARG clue') },
  ]);
  await page
    .locator('#file-input')
    .setInputFiles({ name: 'clues.zip', mimeType: 'application/zip', buffer: Buffer.from(zip) });
  await status('file-status', '文件已载入');
  await chooseOperation(page, 'Unzip');
  await click('archive-list');
  await status('archive-status', '已读取 ZIP');
  await click('archive-extract');
  await status('archive-status', '解压完成');
  assert.equal(await value('archive-output'), '第二轮 ARG clue');
  await click('archive-hex');
  assert.match(await value('archive-output'), /000000/);
  const legacyZip = createArchive([
    { name: 'xx.txt', bytes: new TextEncoder().encode('legacy name') },
  ]);
  const legacyView = new DataView(legacyZip.buffer, legacyZip.byteOffset, legacyZip.byteLength);
  const central = legacyView.getUint32(legacyZip.length - 6, true);
  legacyZip.set([0xd6, 0xd0], 30);
  legacyZip.set([0xd6, 0xd0], central + 46);
  await page.locator('#file-input').setInputFiles({
    name: 'legacy.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from(legacyZip),
  });
  await status('file-status', '文件已载入');
  await select('archive-name-encoding', 'gb18030');
  await click('archive-list');
  await status('archive-status', '已读取 ZIP');
  assert.match(await page.locator('#archive-entry').innerText(), /中.txt/);
  await click('archive-extract');
  await status('archive-status', '解压完成');
  assert.match(await page.locator('#archive-summary').innerText(), /中.txt/);
  assert.equal(await value('archive-output'), 'legacy name');
  await select('archive-name-encoding', 'cp437');
  assert.equal(
    await value('archive-output'),
    '',
    'encoding change invalidates decoded filename and result',
  );
  await page.locator('#archive-create-files').setInputFiles([
    { name: 'one.txt', mimeType: 'text/plain', buffer: Buffer.from('one') },
    { name: 'two.txt', mimeType: 'text/plain', buffer: Buffer.from('two') },
  ]);
  const zipDownload = page.waitForEvent('download');
  await click('archive-create');
  await zipDownload;
  await status('archive-status', '已打包 2');
  await page
    .locator('#file-input')
    .setInputFiles({ name: 'plain.txt', mimeType: 'text/plain', buffer: Buffer.from('other') });
  await status('file-status', '文件已载入');
  assert.equal(await value('archive-output'), '');
  await click('archive-list');
  await status('archive-status', '没有找到有效 ZIP');
  await go(page, 'coordinates');
  await fill('coord-lat', '39°54′0″N');
  await fill('coord-lon', '116.4');
  await click('coord-run');
  await status('coord-status', '坐标转换完成');
  assert.match(await value('coord-output'), /UTM：50 N/);
  await fill('coord-code', '50 N 448000 4417000');
  await select('coord-format', 'utm');
  await click('coord-decode');
  await status('coord-status', '坐标转换完成');
  await fill('time-input', '1970-01-01T08:00:00+08:00');
  await click('time-run');
  assert.match(await value('time-output'), /Unix 秒：0/);
  await fill('time-input', '2026-02-29T12:00:00Z');
  await click('time-run');
  await status('time-status', '不存在');
  assert.equal(await value('time-output'), '');
  // Registered tasks reach the original shared nodes in the same document.
  await task('audio-play');
  await page.waitForSelector('#audio-play-pane:not([hidden])');
  assert.equal(await page.locator('#panel-audio').isVisible(), true);
  await task('image-qr');
  await page.waitForSelector('#image-repair-pane:not([hidden])');
  assert.equal(await page.locator('#panel-image').isVisible(), true);
  const tasks = {
    audio: { signal: 'audio-sstv', music: 'audio-music', play: 'audio-play' },
    image: { analysis: 'image-steg', compare: 'image-compare', repair: 'image-qr' },
  };
  for (const width of [320, 390, 768, 1365]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [tool, sub] of [
      ['audio', 'signal'],
      ['audio', 'music'],
      ['audio', 'play'],
      ['image', 'analysis'],
      ['image', 'compare'],
      ['image', 'repair'],
      ['file', null],
      ['coordinates', null],
    ]) {
      if (sub) await task(tasks[tool][sub]);
      else if (tool === 'file') await chooseOperation(page, 'Unzip');
      else await go(page, tool);
      const panel = page.locator('#panel-' + tool);
      const help = panel.locator('.tool-help-button');
      await help.click();
      assert.equal(
        await panel
          .locator('.tool-provenance')
          .evaluate((e) => e === e.parentElement.lastElementChild),
        true,
      );
      const bounds = await panel.evaluate(
        (root, w) => ({
          scroll: document.documentElement.scrollWidth,
          clipped: [...root.querySelectorAll('button,input,textarea,select,canvas')]
            .filter((e) => !e.closest('.r1-piano-scroll'))
            .filter((e) => {
              const r = e.getBoundingClientRect();
              if (!r.width || !r.height || (r.left >= -0.5 && r.right <= w + 1)) return false;
              for (
                let host = e.parentElement;
                host && host !== root.parentElement;
                host = host.parentElement
              ) {
                const box = host.getBoundingClientRect();
                if (
                  ['auto', 'scroll'].includes(getComputedStyle(host).overflowX) &&
                  host.scrollWidth > host.clientWidth &&
                  box.left >= -0.5 &&
                  box.right <= w + 1
                )
                  return false;
              }
              return true;
            })
            .map((e) => e.id || e.textContent.slice(0, 20)),
        }),
        width,
      );
      assert.ok(
        bounds.scroll <= width + 1,
        `${tool}/${sub} at ${width}: document ${bounds.scroll}`,
      );
      assert.deepEqual(bounds.clipped, [], `${tool}/${sub} at ${width}`);
      await help.click();
      if (width === 390 || width === 1365)
        await page.screenshot({ path: resolve(tmpdir(), `arg-r2-${tool}-${sub}-${width}.png`) });
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  for (const [tool, sub] of [
    ['audio', 'music'],
    ['audio', 'play'],
    ['image', 'compare'],
    ['image', 'repair'],
    ['file', null],
    ['coordinates', null],
  ]) {
    if (sub) await task(tasks[tool][sub]);
    else if (tool === 'file') await chooseOperation(page, 'Unzip');
    else await go(page, tool);
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= 391),
      '200% ' + tool + sub,
    );
  }
  assert.equal(appPages(context).length, 1);
  assert.equal(await page.locator('iframe').count(), 0);
  assert.deepEqual({ missing, external, errors }, { missing: [], external: [], errors: [] });
  console.log(
    'PASS: local pitch worker, theory, MIDI import/export, shared image QR, pixel comparison/color, archive worker, coordinate/time, registered tasks, help/provenance, 320/390/768/1365 and 200% text; no external requests.',
  );
} finally {
  await browser.close();
}
