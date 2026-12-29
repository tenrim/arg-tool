import { appPages } from './browser-host.mjs';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import { go as goRoute, chooseNativeTask } from './browser-navigation.mjs';
import { caesar } from '../public/round1/analysis-engine.js';
import { withFormat } from '../public/round1/qr-engine.js';
const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
});
const missing = [],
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
    await route.fulfill({ status: 404, body: 'missing' });
  }
});
const page = await context.newPage();
page.on('pageerror', (e) => errors.push(e.stack));
const val = (id) => page.locator('#' + id).inputValue();
const click = (id) => page.locator('#' + id).click();
const fill = (id, text) => page.locator('#' + id).fill(text);
const select = (id, text) => page.locator('#' + id).selectOption(text);
async function task(id, direction) {
  return chooseNativeTask(page, 'native:' + id, direction);
}
async function go(page, name) {
  const special = {
    analysis: 'cipher-detect',
    hanzi: 'hanzi',
    instruments: 'audio-play',
    qrrepair: 'image-qr',
    symbols: 'morse',
  };
  return special[name] ? task(special[name]) : goRoute(page, name);
}
async function status(id, re, timeout = 30000) {
  await page.waitForFunction(
    ({ id, source }) => new RegExp(source).test(document.getElementById(id).textContent),
    { id, source: re.source },
    { timeout },
  );
}
try {
  await page.goto('https://arg.test/#hanzi');
  await page.waitForFunction(() => document.documentElement.dataset.startupState === 'ready');
  await fill('hanzi-input', '汉字');
  await click('hanzi-run');
  await status('hanzi-status', /已查询/);
  assert.match(await val('hanzi-output'), /汉.*han4.*5 笔/);
  const oral = '他走得很快，我得走了。';
  await fill('hanzi-input', oral);
  await click('hanzi-run');
  await status('hanzi-status', /已查询/);
  await select('hanzi-property', 'tone');
  await click('hanzi-project');
  assert.equal(await val('hanzi-output'), '1\n3\n0\n3\n4\n3\n3\n3\n0');
  await task('hanzi-pinyin');
  await fill('hanzi-input', oral);
  await click('hanzi-run');
  await status('hanzi-status', /查询完成/);
  assert.match(await val('hanzi-output'), /tā zǒu de hěn kuài ， wǒ děi zǒu le/);
  assert.match(await val('hanzi-output'), /ta1 zou3 de0 hen3 kuai4 ， wo3 dei3 zou3 le0/);
  for (const [mode, text, expected] of [
    ['traditional', '汉字', '漢字'],
    ['simplified', '漢字', '汉字'],
    ['sound', 'shan3', '闪'],
    ['four', '77747', '民'],
    ['cangjie', 'R', '口'],
    ['wubi', 'wq', '你'],
    ['component', '木 日', '杳'],
    ['idiom', '五?十?', '五光十色'],
    ['tele-encode', '中国', '0022'],
    ['tele-decode', '0022 0948', '国'],
  ]) {
    await task(
      mode.startsWith('tele-')
        ? 'hanzi-telegraph'
        : mode === 'four'
          ? 'hanzi-code'
          : 'hanzi-' + mode,
      mode === 'tele-decode' ? 'decode' : undefined,
    );
    await fill('hanzi-input', text);
    await click('hanzi-run');
    await status('hanzi-status', /查询完成/);
    assert.ok((await val('hanzi-output')).includes(expected), mode);
  }
  assert.match(await val('hanzi-output'), /0022 → 中/);
  await go(page, 'analysis');
  assert.equal(await page.locator('#analysis-chef').count(), 0);
  await fill('analysis-input', 'LXFOPVEFRNHR');
  await page.locator('#analysis-statistics > summary').click();
  await fill('analysis-key', 'LEMON');
  await click('analysis-vig');
  assert.equal(await val('analysis-output'), 'ATTACKATDAWN');
  await click('analysis-run');
  await status('analysis-status', /统计完成/);
  assert.equal(await page.locator('#analysis-frequency meter').count(), 26);
  await fill('analysis-input', 'SGVsbG8sIHdvcmxkIQ==');
  await click('analysis-magic');
  await status('analysis-status', /得到 .*候选/, 60000);
  await page.locator('[data-clue-candidate]').filter({ hasText: 'Hello, world!' }).first().click();
  assert.equal(await val('analysis-output'), 'Hello, world!');
  await click('analysis-sub');
  await page.waitForSelector('#panel-substitution:not([hidden])');
  assert.equal(await val('sub-input'), 'SGVsbG8sIHdvcmxkIQ==');
  const plain =
    'The art of secret writing has fascinated people for many centuries and the methods used to hide a message have grown steadily more clever over time. A simple shift of the alphabet was once enough to puzzle a casual reader but scholars soon learned to count how often each letter appeared and to guess the hidden pattern from that alone.';
  await fill('sub-input', caesar(plain, 7));
  await fill('sub-crib', [...'ETAOINSHR'].map((c) => caesar(c, 7) + '=' + c).join(' '));
  await click('sub-apply');
  await select('sub-attempts', '1');
  await click('sub-solve');
  await status('sub-status', /已完成/, 60000);
  await page.locator('#sub-candidates button').first().click();
  assert.ok((await val('sub-output')).includes('secret writing'));
  for (const ch of 'ETAOINSHR')
    assert.equal(await val('sub-letter-' + (caesar(ch, 7).charCodeAt(0) - 65)), ch);
  await fill('sub-input', 'Changed ciphertext');
  assert.equal(await page.locator('#sub-candidates button').count(), 0);
  await go(page, 'cube');
  await page.waitForSelector('twisty-player');
  await click('cube-reset');
  await status('cubing-status', /当前状态已载入/);
  await page.locator('[data-move="R"]').click();
  await page.waitForFunction(() =>
    /^1 \/ 1/.test(document.getElementById('cube-position').textContent),
  );
  assert.equal(
    await page
      .locator('twisty-player')
      .evaluate(async (e) => (await e.experimentalModel.setupAlg.get()).alg.toString()),
    'R',
  );
  assert.equal(await page.locator('#cube-solve,#cube-random,#cube-use-solution').count(), 0);
  await fill('cubing-setup', 'R // red');
  await fill('cubing-alg', "R'");
  await click('cube-apply');
  await status('cubing-status', /当前状态已载入/);
  await click('cube-next');
  await page.waitForFunction(() =>
    document.getElementById('cube-position').textContent.includes('1 / 1 步 · 已复原'),
  );
  await fill('cubing-setup', '');
  await fill('cubing-alg', "R U R' U'");
  await click('cube-apply');
  await status('cubing-status', /当前状态已载入/);
  await click('cube-next');
  await status('cubing-status', /当前状态已载入/);
  const observation = await val('cubing-output');
  for (const bad of ['Q', 'U B']) {
    await fill('cubing-move', bad);
    await click('cubing-append');
    await status('cubing-status', /原公式已保留/);
    assert.equal(await val('cubing-alg'), "R U R' U'");
    assert.equal(await val('cubing-output'), observation);
    assert.match(await page.locator('#cube-position').textContent(), /^1 \/ 4/);
  }
  await fill('cubing-move', 'F');
  await click('cubing-append');
  await status('cubing-status', /当前状态已载入/);
  assert.equal(await val('cubing-alg'), 'R F');
  assert.match(await page.locator('#cube-position').textContent(), /^2 \/ 2/);
  await select('cubing-puzzle', '4x4x4');
  await fill('cubing-setup', 'Rw');
  await fill('cubing-alg', '[R,U]');
  await click('cube-apply');
  await status('cubing-status', /当前状态已载入/);
  await click('cube-next');
  await page.waitForFunction(() =>
    /^1 \/ 4/.test(document.getElementById('cube-position').textContent),
  );
  assert.equal(
    await page
      .locator('twisty-player')
      .evaluate(async (e) => (await e.experimentalModel.setupAlg.get()).alg.toString()),
    'Rw R',
  );
  await select('cubing-view', '2D');
  await page
    .locator('twisty-player[data-view="2D"][data-puzzle="4x4x4"]')
    .waitFor({ state: 'visible' });
  await page.locator('twisty-player[data-view="2D"]').scrollIntoViewIfNeeded();
  await page.waitForFunction(() => {
    const walk = (root) =>
      root &&
      [...root.querySelectorAll('*')].some(
        (n) => (n.localName === 'svg' && n.getBoundingClientRect().width > 0) || walk(n.shadow),
      );
    return walk(document.querySelector('twisty-player')?.shadow);
  });
  assert.match(await page.locator('#cube-position').textContent(), /^1 \/ 4/);
  assert.equal(
    await page
      .locator('twisty-player')
      .evaluate(async (e) => (await e.experimentalModel.setupAlg.get()).alg.toString()),
    'Rw R',
  );
  await click('cube-prev');
  await page.waitForFunction(() =>
    /^0 \/ 4/.test(document.getElementById('cube-position').textContent),
  );
  await go(page, 'instruments');
  await fill('music-sequence', 'C4:0.25 E4:0.25 G4:0.25');
  await click('music-play');
  await status('music-status', /播放完成/);
  assert.equal(await page.evaluate(() => Tone.context.state), 'running');
  await page.locator('#music-record').check();
  await page.locator('#music-keyboard button').first().focus();
  await page.keyboard.down('a');
  await status('music-readout', /C4/);
  await page.keyboard.up('a');
  assert.match(await val('music-sequence'), /C4:1$/);
  await fill('music-sequence', 'C4:16');
  await click('music-play');
  await status('music-status', /正在播放/);
  await click('music-stop');
  await status('music-status', /已停止/);
  await go(page, 'symbols');
  await click('morse-dot');
  await click('morse-dash');
  await click('morse-add');
  assert.equal((await val('symbols-output')).toUpperCase(), 'A');
  await task('seven-segment');
  for (const id of ['symbols-result-notebook', 'symbols-result-graphics'])
    assert.ok(await page.locator('#' + id).isEnabled(), '切换录入工具后仍可记录 A');
  for (const s of ['b', 'c']) await page.locator('[data-segment=' + s + ']').click();
  await click('seven-add');
  assert.equal((await val('symbols-output')).toUpperCase(), 'A1');
  await task('pigpen');
  await page.locator('#pigpen-keys button').first().click();
  assert.equal((await val('symbols-output')).toUpperCase(), 'A1A');
  const wedges = [
    ['M8 8L25 25L42 8', 25, 14],
    ['M8 8L25 25L8 42', 14, 25],
    ['M42 8L25 25L42 42', 36, 25],
    ['M8 42L25 25L42 42', 25, 36],
  ];
  for (const dotted of [false, true]) {
    for (const [path, x, y] of wedges) {
      const key = page
        .locator('#pigpen-keys button')
        .filter({ has: page.locator('path[d="' + path + '"]') })
        .filter(
          dotted
            ? { has: page.locator('circle[cx="' + x + '"][cy="' + y + '"]') }
            : { hasNot: page.locator('circle') },
        );
      await key.click();
    }
  }
  assert.equal((await val('symbols-output')).toUpperCase(), 'A1ASTUVWXYZ');
  await task('semaphore');
  for (const id of ['symbols-result-notebook', 'symbols-result-graphics'])
    assert.ok(await page.locator('#' + id).isEnabled(), '切换到旗语仍可记录先前录入的文字');
  assert.deepEqual(await page.locator('#semaphore-keyboard button small').allTextContents(), [
    ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  ]);
  await page.locator('[data-semaphore-letter="A"]').click();
  assert.equal(await page.locator('#semaphore-letter').textContent(), 'A');
  await page.locator('#semaphore-entry-mode').selectOption('directions');
  assert.equal(await page.locator('[data-direction="32"]').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('[data-direction="64"]').getAttribute('aria-pressed'), 'true');
  await page.locator('[data-direction="64"]').click();
  await page.locator('[data-direction="128"]').click();
  assert.equal(await page.locator('#semaphore-letter').textContent(), 'B');
  await page.locator('#semaphore-entry-mode').selectOption('keyboard');
  assert.equal(
    await page.locator('[data-semaphore-letter="B"]').getAttribute('aria-pressed'),
    'true',
  );
  await page.locator('[data-semaphore-letter="A"]').focus();
  await page.keyboard.press('Space');
  assert.equal(await page.locator('#semaphore-add').isVisible(), false);
  assert.equal((await val('symbols-output')).length, 13);
  await page.locator('#semaphore-entry-mode').selectOption('directions');
  await click('semaphore-add');
  assert.equal((await val('symbols-output')).length, 14);
  await go(page, 'qrrepair');
  const matrix = JSON.parse(await readFile('tests/fixtures/round-one-qr.json', 'utf8'));
  const text = (m) => m.map((r) => r.join('')).join('\n');
  await fill('qr-matrix', text(matrix));
  await click('qr-import');
  await click('qr-decode');
  await status('qr-status', /找到/);
  assert.equal(await val('qr-output'), 'ARG ROUND ONE');
  await page.getByRole('button', { name: '纠错与擦除恢复', exact: true }).click();
  const adopt = page.getByRole('button', { name: '采用修复矩阵', exact: true });
  await page.waitForFunction(
    () =>
      !Array.from(document.querySelectorAll('button')).find((n) => n.textContent === '采用修复矩阵')
        .disabled,
  );
  await page.evaluate(async () =>
    (await import('./preferences.js')).setPreferences({ showAdvancedParameters: true }),
  );
  await page.locator('#qr-codeword-details>summary').click();
  const words = page.getByRole('textbox', { name: '完整数据码字', exact: true });
  const bits = await words.inputValue();
  await words.fill(bits + ' ');
  assert.equal(await adopt.isDisabled(), true, 'editing codewords invalidates the earlier repair');
  await page.getByRole('button', { name: '应用编辑的码字', exact: true }).click();
  await page.waitForFunction(
    () =>
      !Array.from(document.querySelectorAll('button')).find((n) => n.textContent === '采用修复矩阵')
        .disabled,
  );
  await adopt.click();
  await click('qr-decode');
  await status('qr-status', /找到/);
  assert.equal(await val('qr-output'), 'ARG ROUND ONE');

  await fill('qr-matrix', text(withFormat(matrix, 'L', 0)));
  await click('qr-import');
  await click('qr-brute');
  await status('qr-status', /找到/);
  assert.equal(await val('qr-output'), 'ARG ROUND ONE');
  // Touch coordinates must hit the intended cell after mobile canvas scaling.
  await fill('qr-matrix', text(matrix));
  await click('qr-import');
  await select('qr-brush', '-1');
  await page.locator('#qr-canvas').scrollIntoViewIfNeeded();
  const point = await page.locator('#qr-canvas').evaluate((e) => {
    const r = e.getBoundingClientRect();
    return { x: r.left + (r.width * 10.5) / 25, y: r.top + (r.height * 11.5) / 25 };
  });
  await page.touchscreen.tap(point.x, point.y);
  await click('qr-export');
  assert.equal((await val('qr-matrix')).split('\n')[11][10], '?');
  await click('qr-undo');
  await click('qr-export');
  assert.equal(await val('qr-matrix'), text(matrix));
  // Image sampling goes through the actual file input, then local decoding.
  const png = await page.evaluate((m) => {
    const c = document.createElement('canvas');
    c.width = c.height = m.length * 8;
    const x = c.getContext('2d');
    for (let r = 0; r < m.length; r++)
      for (let k = 0; k < m.length; k++) {
        x.fillStyle = m[r][k] ? 'black' : 'white';
        x.fillRect(k * 8, r * 8, 8, 8);
      }
    return c.toDataURL().split(',')[1];
  }, matrix);
  await page.locator('#qr-image').setInputFiles({
    name: 'fixture.png',
    mimeType: 'image/png',
    buffer: Buffer.from(png, 'base64'),
  });
  await status('qr-status', /图片 200/);
  await fill('qr-version', '2');
  await click('qr-sample');
  await click('qr-decode');
  await status('qr-status', /找到/);
  assert.equal(await val('qr-output'), 'ARG ROUND ONE');
  console.log('Functional checks passed.');
  for (const width of [320, 390, 768, 1365]) {
    await page.setViewportSize({ width, height: 900 });
    for (const tool of [
      'analysis',
      'substitution',
      'hanzi',
      'instruments',
      'cube',
      'qrrepair',
      'symbols',
    ]) {
      await go(page, tool);
      const panel = page.locator(
        '#panel-' + (tool === 'instruments' ? 'audio' : tool === 'qrrepair' ? 'image' : tool),
      );
      assert.equal(await panel.locator('.tool-provenance').count(), 1);
      assert.equal(
        await panel
          .locator('.tool-provenance')
          .evaluate((e) => e === e.parentElement.lastElementChild),
        true,
        tool + ' provenance last',
      );
      const help = panel.locator('.tool-help-button');
      await help.click();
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
            .map((e) => e.id || e.textContent.slice(0, 30)),
        }),
        width,
      );
      assert.ok(bounds.scroll <= width + 1, `${tool} ${width} document ${bounds.scroll}`);
      assert.deepEqual(bounds.clipped, [], `${tool} ${width}`);
      await help.click();
      if (width === 390 || width === 1365)
        await page.screenshot({ path: resolve(tmpdir(), `arg-r1-${tool}-${width}.png`) });
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  for (const tool of [
    'analysis',
    'substitution',
    'hanzi',
    'instruments',
    'cube',
    'qrrepair',
    'symbols',
  ]) {
    await go(page, tool);
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= 391),
      '200% ' + tool,
    );
  }
  assert.equal(await page.locator('iframe:not(#desmos-frame)').count(), 0);
  for (const frame of await page.locator('#desmos-frame').all())
    assert.equal(await frame.getAttribute('src'), 'https://www.desmos.com/calculator?lang=zh-CN');
  assert.equal(appPages(context).length, 1);
  assert.deepEqual({ missing, external, errors }, { missing: [], external: [], errors: [] });
  console.log(
    'PASS: seven tools, real workers, Chinese lookups, multi-shape cube observation, synthesis, QR sampling, touch, help and responsive bounds; no external runtime requests.',
  );
} catch (error) {
  console.error(
    'Round-one failure diagnostics',
    JSON.stringify({
      url: page.url(),
      missing,
      external,
      errors,
      body: (await page.locator('body').innerText()).slice(-3000),
    }),
  );
  throw error;
} finally {
  await browser.close();
}
