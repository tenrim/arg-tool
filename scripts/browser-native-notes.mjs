import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { chooseNativeTask } from './browser-navigation.mjs';
import { Midi } from '../public/vendor/round2/midi.js';
import { wavEncode } from '../public/media.js';
const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const mime = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.wasm': 'application/wasm',
  '.gz': 'application/octet-stream',
};
const stateOnly = process.argv.includes('--state-only');
async function helperOwnership() {
  const context = await browser.newContext();
  await context.route('**/*', async (route) => {
    const path = new URL(route.request().url()).pathname.slice(1);
    if (path === 'helper.html')
      return route.fulfill({
        body: '<!doctype html><html><body></body></html>',
        contentType: 'text/html',
      });
    await route.fulfill({
      body: await readFile(resolve('public', path)),
      contentType: mime[extname(path)] || 'application/octet-stream',
    });
  });
  const page = await context.newPage();
  await page.goto('https://arg.test/helper.html');
  await page.evaluate(async () => {
    const { Box, Button } = await import('./ui/index.js'),
      { resultRecording } = await import('./result-recording.js'),
      { connectNotebook } = await import('./handoff/button.js');
    window.first = Box({ id: 'panel-first', className: 'panel' });
    window.second = Box({ id: 'panel-second', className: 'panel' });
    window.anchor = Button({ text: '结果' });
    first.append(anchor);
    window.recording = resultRecording({ id: 'detached-result', anchor });
    recording.publish({ text: 'real detached result' });
    document.body.append(first, second);
    connectNotebook((request) => {
      window.ticket = request;
      window.value = request.read();
    });
  });
  await page.locator('#detached-result-notebook').click();
  assert.equal(await page.evaluate(() => value.text), 'real detached result');
  await page.evaluate(() => {
    second.append(anchor, recording.toolbar);
    first.hidden = true;
    document.dispatchEvent(new CustomEvent('arg:nativetaskchange', { detail: { panel: 'first' } }));
  });
  assert.equal(
    await page.evaluate(() => ticket.isCurrent()),
    true,
    'former owner no longer invalidates the moved real node',
  );
  await page.evaluate(() =>
    document.dispatchEvent(
      new CustomEvent('arg:nativetaskchange', { detail: { panel: 'second' } }),
    ),
  );
  assert.equal(await page.locator('#detached-result-notebook').isDisabled(), true);
  assert.equal(
    await page.evaluate(() => ticket.isCurrent()),
    false,
    'new owner invalidates immediately',
  );
  await page.evaluate(() => {
    second.hidden = true;
    recording.publish({ text: 'late hidden result' });
  });
  assert.equal(await page.locator('#detached-result-notebook').isDisabled(), true);
  await context.close();
}
try {
  await helperOwnership();
  for (const [width, motion] of stateOnly
    ? [[1440, 'no-preference']]
    : [
        [1440, 'no-preference'],
        [390, 'reduce'],
      ]) {
    const context = await browser.newContext({
        viewport: { width, height: 950 },
        hasTouch: width < 1100,
        reducedMotion: motion,
      }),
      errors = [],
      external = [];
    await context.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (['blob:', 'data:'].includes(url.protocol)) return route.continue();
      if (url.hostname !== 'arg.test') {
        external.push(url.href);
        return route.abort();
      }
      try {
        const path = url.pathname.replace(/^\/toolbox\//, '') || 'index.html';
        await route.fulfill({
          body: await readFile(resolve('public', path)),
          contentType: mime[extname(path)] || 'application/octet-stream',
        });
      } catch (error) {
        errors.push(url.pathname + ': ' + error.message);
        await route.abort();
      }
    });
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('https://arg.test/toolbox/#home');
    await page.locator('#panel-home [data-capability]').first().waitFor();
    const task = (id) => chooseNativeTask(page, 'native:' + id);
    const enabled = async (id) => {
      await page.locator('#' + id + '-notebook:enabled').waitFor();
      assert.equal(await page.locator('#' + id + '-graphics').isEnabled(), true);
    };
    // One real save through the existing notebook store, followed by both explicit
    // destination bridges for broader coverage without booting drawing engines.
    await task('extract-first');
    await page.locator('#extract-input').fill('ARG\nBIRD\nCODE');
    await page.locator('#extract-run').click();
    await enabled('extract-result');
    await page.locator('#extract-result-notebook').focus();
    await page.keyboard.press('Enter');
    await page.locator('#notebook-capture-save:enabled').click();
    await page.locator('#notebook-capture-status').filter({ hasText: '已加入笔记本' }).waitFor();
    assert.ok(
      await page.evaluate(async () => {
        const { createNotebookStore } = await import('./notebook/store.js');
        const store = createNotebookStore();
        try {
          return (await store.list()).some((note) => note.markdown.includes('ABC'));
        } finally {
          store.close();
        }
      }),
    );
    await page.keyboard.press('Escape');
    await page.evaluate(async () => {
      const { connectNotebook } = await import('./handoff/button.js'),
        { connectGraphics } = await import('./graphics/bridge.js');
      window.noteCaptures = [];
      window.graphicCaptures = [];
      window.sourceRequests = [];
      const receiver = (target) => async (request) => {
        window.sourceRequests.push(request);
        const value = await request.read();
        target.push(
          value?.files
            ? {
                files: await Promise.all(
                  value.files.map(async (file) => ({
                    name: file.name,
                    size: file.size,
                    head: [...new Uint8Array(await file.arrayBuffer()).slice(0, 8)],
                    text: await file.text(),
                  })),
                ),
              }
            : value,
        );
      };
      connectNotebook(receiver(window.noteCaptures));
      connectGraphics(receiver(window.graphicCaptures));
    });
    const capture = async (id, destination = 'notebook') => {
      await enabled(id);
      const key = destination === 'notebook' ? 'noteCaptures' : 'graphicCaptures',
        before = await page.evaluate((key) => window[key].length, key);
      await page.locator('#' + id + '-' + destination).click();
      await page.waitForFunction(({ key, before }) => window[key].length > before, { key, before });
      return page.evaluate((key) => window[key].at(-1), key);
    };
    const stale = async () =>
      assert.equal(
        await page.evaluate(() => window.sourceRequests.at(-1).isCurrent()),
        false,
        'editing or leaving revokes the original capture',
      );
    const stateCases = async () => {
      await task('paper');
      await page.locator('#paper-rows').fill('4');
      await page.locator('#paper-cols').fill('4');
      await page.locator('#paper-new').click();
      if (!(await page.locator('.paper-io').evaluate((node) => node.open)))
        await page.locator('.paper-io summary').click();
      await page.locator('#paper-text').fill('1100\n0000\n0000\n0000');
      await page.locator('#paper-import-text').click();
      await page.locator('#paper-solve').click();
      assert.match((await capture('paper-result')).text, /无解|unsatisfiable/);
      await task('life');
      await page.locator('#life-rle').fill('x = 3, y = 3, rule = B3/S23\nbo$2bo$3o!');
      await page.locator('#life-load').click();
      await capture('life-result');
      await page.locator('#life-play').click();
      await page.locator('#life-play').click();
      await stale();
      assert.match(
        (await capture('life-result')).text,
        /rule = B3\/S23/,
        'pausing exposes a fresh stable state',
      );
      await task('cube');
      await page.locator('#cubing-puzzle').selectOption('3x3x3');
      await page.locator('#cubing-view').selectOption('2D');
      await page.locator('#cubing-alg').fill('R U');
      await page.locator('#cube-apply').click();
      await enabled('cubing-native-result');
      await page.locator('#cube-next').click();
      const cube = JSON.parse((await capture('cubing-native-result')).text);
      assert.equal(cube.facelets.length, 54);
      assert.equal(cube.position, 1);
      assert.equal(cube.puzzle, '3x3x3');
      assert.equal(cube.view, '2D');
      assert.equal(cube.algorithm, 'R U');
      assert.ok(cube.pattern);
      await task('extract-first');
      await stale();
      await task('cube');
      const reopened = JSON.parse((await capture('cubing-native-result')).text);
      assert.equal(reopened.position, 1, 'reopening records the retained real cube state');
      assert.equal(reopened.facelets, cube.facelets);
      assert.equal(reopened.algorithm, cube.algorithm);
    };
    if (stateOnly) {
      await stateCases();
      assert.deepEqual({ errors, external }, { errors: [], external: [] });
      await context.close();
      console.log('PASS native paper unsatisfiable, stable life pause and retained cube record');
      continue;
    }
    assert.equal((await capture('extract-result')).text, 'ABC');
    await page.locator('#extract-input').fill('changed');
    assert.equal(await page.locator('#extract-result-notebook').isDisabled(), true);
    await stale();
    await task('cipher-detect');
    await page.locator('#analysis-input').fill('HELLO HELLO');
    await page.locator('#analysis-statistics > summary').click();
    await page.locator('#analysis-run').click();
    await enabled('analysis-result');
    assert.equal(JSON.parse((await capture('analysis-result')).text).total, 11);
    await task('substitution');
    await stale();
    await page.locator('#sub-input').fill('ABC');
    await page.locator('#sub-identity').click();
    assert.equal(JSON.parse((await capture('substitution-result')).text).plaintext, 'ABC');
    await page.locator('#sub-letter-0').fill('');
    assert.equal(
      JSON.parse((await capture('substitution-result', 'graphics')).text).plaintext,
      '·BC',
    );
    await task('pigpen');
    await page.locator('#symbols-output').fill('CLUE');
    assert.equal((await capture('symbols-result')).text, 'CLUE');
    await page.locator('#symbols-back').click();
    assert.equal((await capture('symbols-result')).text, 'CLU');
    await task('hanzi-pinyin');
    await page.locator('#hanzi-input').fill('谜题');
    await page.locator('#hanzi-run').click();
    assert.match((await capture('hanzi-result')).text, /mi|mí/);
    await page.locator('#hanzi-input').fill('新');
    assert.equal(await page.locator('#hanzi-result-notebook').isDisabled(), true);
    await stale();
    await task('coordinates');
    await page.locator('#coord-lat').fill('39.9');
    await page.locator('#coord-lon').fill('116.4');
    await page.locator('#coord-run').click();
    assert.match((await capture('coordinates-result')).text, /Geohash/);
    await task('geo-distance');
    await page.locator('#geo-distance-lat2').fill('51.5');
    await page.locator('#geo-distance-lon2').fill('-0.1');
    await page.locator('#geo-distance-run').click();
    assert.match((await capture('geo-distance-record')).text, /球面最短距离/);
    await task('coordinates');
    await page.locator('#time-input').fill('2024-01-01T00:00:00Z');
    await page.locator('#time-run').click();
    assert.equal(JSON.parse((await capture('time-result')).text).iso, '2024-01-01T00:00:00.000Z');
    await page.locator('#time-input').fill('bad');
    await stale();
    await task('calendar');
    await page.locator('#cal-date').fill('2024-02-10');
    await page.locator('#calendar-run').click();
    assert.match((await capture('calendar-result')).text, /2024|甲辰/);
    await page.locator('#calendar-clear').click();
    await stale();
    await task('unicode');
    await page.locator('#unicode-query').fill('U+0041');
    await page.locator('#unicode-run').click();
    await page.locator('#unicode-results .result-recording button:enabled').first().waitFor();
    const recordId = await page
      .locator('#unicode-results .result-recording button')
      .first()
      .getAttribute('id');
    const record = await capture(recordId.replace(/-notebook$/, ''));
    assert.match(record.text, /LATIN CAPITAL LETTER A|0041/);
    await page.locator('#unicode-query').fill('U+0042');
    await stale();
    await task('audio-music');
    await page.locator('#theory-mode').selectOption('chord');
    await page.locator('#theory-input').fill('Am');
    await page.locator('#theory-run').click();
    assert.match((await capture('theory-result')).text, /A C E/);
    await page.locator('#theory-input').fill('C');
    await stale();
    await task('audio-play');
    const midi = new Midi();
    const track = midi.addTrack();
    for (let i = 0; i < 2101; i++)
      track.addNote({ name: 'A4', time: i * 0.01, duration: 0.005, velocity: 0.8 });
    await page.locator('#midi-input').setInputFiles({
      name: 'complete.mid',
      mimeType: 'audio/midi',
      buffer: Buffer.from(midi.toArray()),
    });
    const midiCapture = JSON.parse((await capture('midi-result')).text);
    assert.equal(
      midiCapture.track.notes.length,
      2101,
      'MIDI recording includes notes beyond its 2000-line preview',
    );
    await task('image-qr');
    await page.locator('#qr-new').click();
    const qr = JSON.parse((await capture('qrrepair-result')).text);
    assert.equal(qr.matrix.length, 21);
    await page.locator('#qr-invert').click();
    await stale();
    const png = Buffer.from(
      await page.evaluate(async () => {
        const { element } = await import('./ui/index.js');
        const canvas = element('canvas');
        canvas.width = canvas.height = 2;
        canvas.getContext('2d').fillRect(0, 0, 2, 2);
        return new Uint8Array(
          await (await new Promise((resolve) => canvas.toBlob(resolve))).arrayBuffer(),
        );
      }),
    );
    await task('image-compare');
    await page
      .locator('#image-input')
      .setInputFiles({ name: 'source.png', mimeType: 'image/png', buffer: png });
    await page
      .locator('#compare-input')
      .setInputFiles({ name: 'second.png', mimeType: 'image/png', buffer: png });
    await page.locator('#compare-info').filter({ hasText: '2 × 2' }).waitFor();
    await page.locator('#compare-run').click();
    assert.deepEqual(
      (await capture('comparison-result')).files[0].head,
      [137, 80, 78, 71, 13, 10, 26, 10],
    );
    await page.locator('#compare-opacity').fill('0.6');
    await stale();
    await task('image-color');
    await page.locator('#color-hex').fill('#ff8800');
    await page.locator('#color-convert').click();
    assert.match((await capture('color-result')).text, /#FF8800/);
    await page.locator('#color-clear').click();
    await stale();
    await task('fragments');
    await page
      .locator('#frag-files')
      .setInputFiles({ name: 'fragment.png', mimeType: 'image/png', buffer: png });
    const fragment = await capture('fragments-result');
    assert.deepEqual(fragment.files[0].head, [137, 80, 78, 71, 13, 10, 26, 10]);
    await page.locator('.frag-canvas-settings summary').click();
    await page.locator('#frag-clear').click();
    await stale();
    if (width === 1440) {
      await task('video-frames');
      await page.locator('#video-file').setInputFiles(resolve('tests/fixtures/hunt-video.mp4'));
      await page.locator('#video-range').selectOption('clip');
      // hunt-video.mp4 is one second long.
      await page.locator('#video-duration').fill('1');
      await page.locator('#video-run').click();
      const frames = await capture('video-result');
      assert.equal(
        frames.files.length,
        await page.locator('#video-results a').count(),
        'every real FFmpeg output is available for notebook capture',
      );
      assert.ok(frames.files.length > 0);
      assert.deepEqual(frames.files[0].head, [137, 80, 78, 71, 13, 10, 26, 10]);
      await page.locator('#video-duration').fill('0.5');
      await stale();
    }
    await task('paper');
    await page.locator('#paper-rows').fill('4');
    await page.locator('#paper-cols').fill('4');
    await page.locator('#paper-new').click();
    await page.locator('.paper-io summary').click();
    await page.locator('#paper-text').fill('1204\n0410\n2043\n4321');
    await page.locator('#paper-import-text').click();
    await page.locator('#paper-solve').click();
    assert.match((await capture('paper-result')).text, /1 2 3 4/);
    await page.locator('#paper-new').click();
    await stale();
    await task('chess');
    await page.locator('#chess-input').fill('1. e4 e5');
    await page.locator('#chess-load').click();
    await page.locator('#chess-last').click();
    const chess = JSON.parse((await capture('chess-result')).text);
    assert.deepEqual(chess.moves, ['e4', 'e5']);
    assert.equal(chess.position, 2);
    await page.locator('#chess-prev').click();
    await stale();
    await task('life');
    await page.locator('#life-rle').fill('x = 3, y = 3, rule = B3/S23\nbo$2bo$3o!');
    await page.locator('#life-load').click();
    assert.match((await capture('life-result')).text, /rule = B3\/S23/);
    await page.locator('#life-clear').click();
    await stale();
    await task('turing');
    await page.locator('#turing-compile').click();
    await page.locator('#turing-step:enabled').waitFor();
    await page.locator('#turing-step').click();
    const turing = JSON.parse((await capture('turing-result')).text);
    assert.equal(turing.snapshot.steps, 1);
    assert.ok(turing.rules.includes('flip'));
    await page.locator('#turing-input').fill('11');
    await stale();
    await task('go');
    await page.locator('#go-input').fill('(;GM[1]FF[4]SZ[9];B[aa];W[bb])');
    await page.locator('#go-load').click();
    await page.locator('#go-next:enabled').waitFor();
    await page.locator('#go-next').click();
    const go = JSON.parse((await capture('go-result')).text);
    assert.equal(go.current.ply, 1);
    assert.match(go.sgf, /W\[bb\]/);
    await page.locator('#go-input').fill('changed');
    await stale();
    if (width === 1440) await stateCases();
    await task('file');
    const original = Buffer.from('COMPLETE CLUE\u0000END');
    await page
      .locator('#file-input')
      .setInputFiles({ name: 'clue.bin', mimeType: 'application/octet-stream', buffer: original });
    const originalCapture = await capture('file-original');
    assert.deepEqual(
      originalCapture.bytes,
      new Uint8Array(original),
      'the original full bytes are recorded',
    );
    await page.locator('#file-strings').click();
    assert.match((await capture('file-analysis')).text, /COMPLETE CLUE/);
    await page.locator('#hex-offset').fill('1');
    await stale();
    await page.locator('#file-input').setInputFiles({
      name: 'next.bin',
      mimeType: 'application/octet-stream',
      buffer: Buffer.from('NEXT'),
    });
    assert.equal(
      await page.evaluate(() => window.sourceRequests.at(-2).isCurrent()),
      false,
      'new source file revokes its previous raw byte lease',
    );
    const rate = 16000,
      samples = Float32Array.from(
        { length: rate / 4 },
        (_, i) => 0.5 * Math.sin((i / rate) * 440 * 2 * Math.PI),
      );
    await task('audio-spectrum');
    await page.locator('#audio-input').setInputFiles({
      name: 'tone.wav',
      mimeType: 'audio/wav',
      buffer: Buffer.from(wavEncode([samples], rate)),
    });
    await page.locator('#audio-spectrum').click();
    const spectrum = await capture('audio-spectrum');
    assert.deepEqual(spectrum.files[0].head, [137, 80, 78, 71, 13, 10, 26, 10]);
    await page.locator('#max-hz').fill('4000');
    await stale();
    // The actual notebook consumer must reject a canvas whose asynchronous PNG
    // callback completes after its source parameters change.
    await page.locator('#audio-spectrum').click();
    await enabled('audio-spectrum');
    await page.evaluate(async () => {
      window.savedBlob = HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob = function (callback, ...args) {
        window.releasePNG = () => window.savedBlob.call(this, callback, ...args);
      };
      const { connectNotebook } = await import('./handoff/button.js');
      connectNotebook(async (request) => {
        window.canvasReadError = '';
        try {
          await request.read();
          if (!request.isCurrent()) throw Error('来源结果已改变');
          window.canvasReadError = 'unexpected success';
        } catch (error) {
          window.canvasReadError = error.message;
        }
      });
    });
    await page.locator('#audio-spectrum-notebook').click();
    await page.waitForFunction(() => typeof window.releasePNG === 'function');
    await page.locator('#min-hz').fill('100');
    await page.evaluate(() => {
      HTMLCanvasElement.prototype.toBlob = window.savedBlob;
      window.releasePNG();
    });
    await page.waitForFunction(() => window.canvasReadError);
    assert.match(await page.evaluate(() => window.canvasReadError), /已改变|失效/);
    assert.equal(
      await page.locator('[data-continue-result]').count(),
      0,
      'retired cross-tool processing is absent',
    );
    assert.deepEqual({ errors, external }, { errors: [], external: [] });
    await context.close();
    console.log(
      `PASS native notebook/graphics result models and invalidation ${width}px ${motion}`,
    );
  }
} finally {
  await browser.close();
}
