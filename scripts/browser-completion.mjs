import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const require = createRequire(new URL('../test-tools/package.json', import.meta.url)),
  { chromium } = require('playwright');
const root = resolve('public'),
  scratch = resolve(process.env.COMPLETION_ARTIFACTS || '.tmp-expansion-tests/completion');
await mkdir(scratch, { recursive: true });
process.env.TEMP = scratch;
process.env.TMP = scratch;
process.env.TMPDIR = scratch;
const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, 'http://localhost').pathname;
    if (path === '/test') {
      res.setHeader('Content-Type', 'text/html');
      return res.end('<!doctype html><html><body></body></html>');
    }
    const file = resolve(root, '.' + decodeURIComponent(path));
    if (!file.startsWith(root + sep)) throw Error('path');
    res.setHeader(
      'Content-Type',
      {
        '.html': 'text/html',
        '.woff2': 'font/woff2',
        '.svg': 'image/svg+xml',
        '.js': 'text/javascript',
        '.mjs': 'text/javascript',
        '.json': 'application/json',
        '.css': 'text/css',
      }[extname(file)] || 'application/octet-stream',
    );
    res.end(await readFile(file));
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--no-sandbox', '--enable-unsafe-swiftshader'],
  downloadsPath: scratch,
});
async function checkOptionRetry() {
  const base = 'http://127.0.0.1:' + server.address().port;
  for (const [id, key, file, count, initial, input, expected] of [
    [
      'keyboard-extra',
      'fromLayout',
      'simple-keyboard-layouts/build/index.esm.js',
      46,
      'english',
      'wind map',
      /^2,3 2,9 4,7 3,4 \/ 4,8 3,2 2,11$/,
    ],
    [
      'braille-languages',
      'table',
      'liblouis/tables.json',
      268,
      'en-ueb-g2.ctb',
      'winter oak',
      /^⠺⠔⠞⠻⠀⠕⠁⠅$/,
    ],
    [
      'barcode-generate',
      'symbology',
      'bwip-js/bwip-js.mjs',
      111,
      'qrcode',
      'Paper-Kite-3697',
      /^<svg[^>]+>[\s\S]*<path /,
    ],
  ]) {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const field = (suffix) => page.locator('#' + id + '-' + suffix);
    const resource = base + '/vendor/completion/' + file;
    const retry = field('options-retry');
    const pending = Promise.withResolvers(),
      release = Promise.withResolvers();
    let attempts = 0;
    await page.route(resource, async (route) => {
      if (++attempts === 1)
        return route.fulfill({ status: 503, headers: { 'Cache-Control': 'no-store' } });
      pending.resolve();
      await release.promise;
      await route.continue();
    });
    try {
      await page.goto(base + '/index.html#' + id + '?task=native%3A' + id);
      await retry.waitFor({ timeout: 15000 });
      assert.equal(await field(key).locator('option').count(), 0);
      if (id === 'keyboard-extra') {
        // A rule with no layout dependency still works while the list is missing.
        await field('mode').selectOption('dvorak');
        await field('input').fill('a/b');
        await field('run').click();
        await field('status').filter({ hasText: '已完成' }).waitFor();
        assert.equal(await field('output').inputValue(), 'azx');
        await field('mode').selectOption('layout-change');
        assert(await field('run').isDisabled());
        await field('mode').selectOption('layout-positions');
      }
      await field('input').fill(input);
      assert.match(await field('options-status').innerText(), /加载失败/);
      assert(await field('run').isDisabled());
      await page.evaluate(async (id) => {
        const { getExpansionSession } = await import('/expansion/session.js');
        await getExpansionSession(id).run();
      }, id);
      assert.equal(attempts, 1);
      assert.equal(await field('status').textContent(), '');
      assert(await field('save').isDisabled());
      await Promise.all([page.waitForRequest(resource), retry.click()]);
      await pending.promise;
      assert(await field('run').isDisabled());
      assert(await retry.isHidden());
      release.resolve();
      await field(key).locator('option').first().waitFor({ state: 'attached' });
      assert.equal(await field(key).locator('option').count(), count);
      assert.equal(await field(key).inputValue(), initial);
      assert.equal(await field('input').inputValue(), input);
      assert.equal(await field('options-status').textContent(), '');
      assert.equal(attempts, 2);
      assert(await field('run').isEnabled());
      await field('run').click();
      await field('status').filter({ hasText: '已完成' }).waitFor();
      assert.match(await field('output').inputValue(), expected);
      assert(await field('save').isEnabled());
      assert.deepEqual(errors, []);
      console.log('PASS', id, 'first-load failure, retained draft, retry and real output');
      await page.unroute(resource);
      const remembered = {
        'keyboard-extra': {
          mode: 'layout-change',
          fromLayout: 'french',
          fromLayer: 'shift',
          toLayout: 'english',
        },
        'braille-languages': { table: 'en-us-g1.ctb' },
        'barcode-generate': { symbology: 'code128' },
      }[id];
      const sample = {
        'keyboard-extra': 'AQZ',
        'braille-languages': 'the',
        'barcode-generate': 'Route-972',
      }[id];
      const convert = async () => {
        await field('input').fill(sample);
        await field('run').click();
        await field('status').filter({ hasText: '已完成' }).waitFor();
        return field('output').inputValue();
      };
      const taskURL = page.url();
      await page.goto(base + '/index.html#settings');
      await page.locator('#setting-rememberParameters').click();
      await page.goto(taskURL);
      for (const [name, value] of Object.entries(remembered)) await field(name).selectOption(value);
      const before = await convert();
      const held = Promise.withResolvers();
      await page.route(resource, async (route) => {
        await held.promise;
        await route.continue();
      });
      try {
        await page.reload({ waitUntil: 'commit' });
        await field('options-status').filter({ hasText: '正在加载' }).waitFor();
        assert(await field(key).isDisabled());
      } finally {
        held.resolve();
      }
      await field(key).locator('option').first().waitFor({ state: 'attached' });
      for (const [name, value] of Object.entries(remembered))
        assert.equal(await field(name).inputValue(), value);
      assert.equal(await convert(), before);
      assert.deepEqual(errors, []);
      console.log('PASS', id, 'remembered values and real output after delayed option loading');
    } finally {
      release.resolve();
      await page.close();
    }
  }
}
async function checkConversionInput() {
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const open = async (id, suffix = '') => {
    await page.goto(
      'http://127.0.0.1:' +
        server.address().port +
        '/index.html#' +
        id +
        '?task=native%3A' +
        id +
        suffix,
    );
    await page.waitForFunction(() => document.documentElement.dataset.startupState === 'ready');
    const field = (key) => page.locator('#' + id + '-' + key);
    await field('input').waitFor();
    return field;
  };
  const rejected = async (field, limit) => {
    assert.equal(await field('input').getAttribute('aria-invalid'), 'true');
    assert.equal(
      await field('input').getAttribute('aria-describedby'),
      await field('status').getAttribute('id'),
    );
    assert.match(await field('status').innerText(), limit);
    assert.equal(await field('output').inputValue(), '');
    for (const key of ['save', 'copy', 'use']) assert(await field(key).isDisabled());
  };
  try {
    const byte = await open('byte-codecs', '&dir=base65536-encode');
    // The former maxlength cut right through this emoji. Exercise the actual
    // editing path, a longer result, and the reverse operation on that result.
    const sample =
      '迷雾工具箱 🌕\nABC'.repeat(8).padEnd(65535, '文') + '🌊' + '末尾'.padEnd(155, 'Z');
    await byte('input').focus();
    await page.keyboard.insertText(sample);
    assert.equal(await byte('input').inputValue(), sample);
    await byte('input').press('Control+Enter');
    await byte('status').filter({ hasText: '已完成' }).waitFor();
    const encoded = await byte('output').inputValue();
    assert(encoded.length > 65536);
    await byte('use').click();
    await byte('direction').selectOption('decode');
    assert.equal(await byte('input').inputValue(), encoded);
    await byte('run').click();
    await byte('status').filter({ hasText: '已完成' }).waitFor();
    assert.equal(await byte('output').inputValue(), sample);

    // The displayed LF fits exactly. The original CRLF does not.
    await page.evaluate(async () => {
      const { getExpansionSession } = await import('/expansion/session.js');
      const session = getExpansionSession('byte-codecs');
      const text = 'A'.repeat(1999997) + '🌕\r\n';
      if (
        !session.adoptInput({ kind: 'text', source: 'text', text }) ||
        session.getInput() !== text
      )
        throw Error('回填的原始换行丢失');
      await session.run();
    });
    assert.equal(await byte('input').evaluate((el) => el.value.length), 2000000);
    await rejected(byte, /2,000,000.*UTF-16/);
    await byte('direction').selectOption('encode');
    await rejected(byte, /2,000,000.*UTF-16/);
    await byte('input').fill('ok');
    assert.equal(await byte('input').getAttribute('aria-invalid'), null);
    assert.equal(await byte('status').innerText(), '');
    assert.equal(await byte('output').inputValue(), '');

    const basic = await open('basics');
    await basic('input').fill('A'.repeat(22000));
    await basic('run').click();
    await basic('status').filter({ hasText: '转换完成' }).waitFor();
    await basic('use').click();
    assert.equal(await basic('input').inputValue(), '65 '.repeat(22000).trimEnd());
    await rejected(basic, /65,536.*UTF-8/);
    await basic('direction').selectOption('decode');
    await basic('input').press('Control+Enter');
    await rejected(basic, /65,536.*UTF-8/);
    console.log(
      'PASS long Unicode conversion, adoption, CRLF draft, direction, shortcut and byte limits',
    );

    const roman = await open('roman');
    const fit = ' '.repeat(65534) + '14';
    await roman('input').fill(fit);
    await roman('run').click();
    await roman('status').filter({ hasText: '转换完成' }).waitFor();
    assert.equal(await roman('output').inputValue(), 'XIV');
    await roman('input').focus();
    await roman('input').press('Control+End');
    await page.keyboard.insertText('中');
    assert.equal(await roman('input').inputValue(), fit + '中');
    await rejected(roman, /65,536.*UTF-8/);
    await roman('input').press('Control+z');
    assert.equal(await roman('input').inputValue(), fit);
    assert.equal(await roman('input').getAttribute('aria-invalid'), null);
    assert.equal(await roman('output').inputValue(), '');
    await roman('input').fill('中'.repeat(21845));
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.imeSetComposition', { text: '汉', selectionStart: 1, selectionEnd: 1 });
    assert.equal(await roman('input').getAttribute('aria-invalid'), null);
    await page.keyboard.insertText('汉');
    await rejected(roman, /65,536.*UTF-8/);
    await cdp.detach();
    await roman('input').fill('14');
    await roman('run').click();
    await roman('status').filter({ hasText: '转换完成' }).waitFor();
    assert.equal(await roman('output').inputValue(), 'XIV');
    console.log('PASS exact byte boundary, immediate invalidation, undo, IME and recovery');

    await roman('input').evaluate((node) => {
      const run = document.getElementById('roman-run');
      const output = document.getElementById('roman-output');
      const counts = { before: 0, inputs: 0, resets: 0, stale: false };
      window.inputCounts = counts;
      node.addEventListener('beforeinput', () => counts.before++);
      node.addEventListener('input', () => {
        counts.inputs++;
        if (output.value) counts.stale = true;
      });
      new MutationObserver((list) => (counts.resets += list.length)).observe(run, {
        attributeFilter: ['aria-busy'],
      });
    });
    await roman('input').focus();
    await roman('input').press('Control+a');
    const lines = 'A\n'.repeat(64);
    await page.keyboard.insertText(lines);
    assert.equal(await roman('input').inputValue(), lines);
    const counts = await page.evaluate(() => window.inputCounts);
    assert(!counts.stale && counts.inputs >= 1 && counts.resets === 1 && counts.before === 1);
    await page.keyboard.insertText('B');
    await roman('input').evaluate((node) =>
      node.dispatchEvent(new Event('input', { bubbles: true })),
    );
    assert.equal(await page.evaluate(() => window.inputCounts.resets), 3);
    assert.equal(await roman('input').inputValue(), lines + 'B');
    assert.deepEqual(errors, []);
    console.log('PASS immediate multiline invalidation and independent edits', counts);
  } finally {
    await page.close();
  }
}
try {
  const optionsOnly = process.argv.includes('--case=options');
  const inputsOnly = process.argv.includes('--case=inputs');
  if (inputsOnly || (!optionsOnly && !process.env.COMPLETION_ENGINE_ONLY))
    await checkConversionInput();
  if (!inputsOnly && (!process.env.COMPLETION_ENGINE_ONLY || optionsOnly)) await checkOptionRetry();
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/test`);
  if (!process.env.COMPLETION_ENGINE_ONLY && !optionsOnly && !inputsOnly) {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(
      `http://127.0.0.1:${server.address().port}/index.html#byte-codecs?task=native%3Abyte-codecs`,
    );
    await page.waitForSelector('#byte-codecs-input', { timeout: 30000 });
    const open = async (id) => {
      await page.evaluate((id) => {
        location.hash = id + '?task=' + encodeURIComponent('native:' + id);
      }, id);
      await page.waitForSelector('#panel-' + id + ':not([hidden])');
    };
    await page.locator('#byte-codecs-input').fill('test');
    await page
      .locator('#panel-byte-codecs')
      .getByRole('button', { name: '转换', exact: true })
      .click();
    await page.waitForFunction(
      () => document.querySelector('#byte-codecs-output').value === 'fPNKd',
    );
    assert.equal(await page.locator('#panel-byte-codecs>.tool-provenance li').count(), 1);
    await page.locator('#byte-codecs-codec').selectOption('gray');
    await page.waitForFunction(
      () => !document.querySelector('#panel-byte-codecs>.tool-provenance'),
    );
    assert.equal(await page.locator('#byte-codecs-output').inputValue(), '');
    await page.locator('#byte-codecs-codec').selectOption('aaencode');
    await page.locator('#byte-codecs-direction').selectOption('decode');
    await page.waitForFunction(
      () => document.querySelectorAll('#panel-byte-codecs>.tool-provenance li').length === 2,
    );
    await page.locator('#byte-codecs-input').fill('ABC');
    await page.locator('#byte-codecs-input').focus();
    await page.locator('#byte-codecs-input').evaluate((n) => n.setSelectionRange(1, 2));
    await page.getByRole('button', { name: '输入键盘', exact: true }).click();
    await page.waitForSelector('dialog[open] .hg-button');
    assert.equal(await page.locator('#virtual-keyboard-layout option').count(), 46);
    const keyboardInput = (host) =>
      host.getByRole('textbox', { name: '多语言键盘输入区', exact: true });
    const virtualText = keyboardInput(page.getByRole('dialog', { name: '多语言输入键盘' }));
    assert.equal(await virtualText.getAttribute('id'), 'virtual-keyboard-input');
    await virtualText.fill('ABCD');
    await virtualText.press('Home');
    await virtualText.press('ArrowRight');
    await page.locator('dialog[open] .hg-button[data-skbtn="5"]').click();
    assert.deepEqual(await virtualText.evaluate((n) => [n.selectionStart, n.selectionEnd]), [2, 2]);
    await page.keyboard.type('67');
    assert.equal(await virtualText.inputValue(), 'A567BCD');
    await virtualText.fill('字');
    await page.getByRole('button', { name: '插入所选输入框', exact: true }).click();
    assert.equal(await page.locator('#byte-codecs-input').inputValue(), 'A字C');
    const field = (task, key) => page.locator('#' + task + '-' + key);
    const run = async (task, error) => {
      await field(task, 'run').click();
      await field(task, 'status')
        .filter({ hasText: error || '已完成' })
        .waitFor();
      assert.equal(await field(task, 'save').isDisabled(), Boolean(error));
      return field(task, 'output').inputValue();
    };
    const keyboard = 'keyboard-extra';
    await open(keyboard);
    await field(keyboard, 'mode').selectOption('dvorak');
    await field(keyboard, 'input').fill('a/b');
    assert.equal(await run(keyboard), 'azx');
    const saved = page.waitForEvent('download');
    await field(keyboard, 'save').click();
    assert.equal(await readFile(await (await saved).path(), 'utf8'), 'azx');
    for (const mode of ['multitap', 'coordinates', 'column-row', 'layout-positions']) {
      const original = '  cat  dog\n';
      await field(keyboard, 'mode').selectOption(mode);
      await field(keyboard, 'direction').selectOption('encode');
      await field(keyboard, 'input').fill(original);
      assert.match(await run(keyboard), /\\n$/);
      await field(keyboard, 'use').click();
      await field(keyboard, 'direction').selectOption('decode');
      assert.equal(await run(keyboard), original, mode);
    }
    const flags = 'semaphore-batch';
    for (const task of ['nato', flags]) {
      await open(task);
      await field(task, 'direction').selectOption('encode');
      await field(task, 'input').fill('ß');
      assert.equal(await run(task, /A–Z/), '');
    }
    await field(flags, 'direction').selectOption('decode');
    await field(flags, 'input').fill('180');
    assert.equal(await run(flags), ' ');
    for (const invalid of ['180,', ',180', '90,']) {
      await field(flags, 'input').fill(invalid);
      assert.equal(await run(flags, /两个角度/), '');
    }
    await open('origami');
    const fold = {
      frame_unit: 'mm',
      frame_attributes: ['2D'],
      vertices_coords: [
        [0, 0],
        [120, 0],
        [120, 90],
        [0, 90],
      ],
      edges_vertices: [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 0],
        [0, 2],
      ],
      edges_assignment: ['B', 'B', 'B', 'B', 'M'],
      edges_foldAngle: [null, null, null, null, -90],
      faces_vertices: [
        [0, 1, 2],
        [0, 2, 3],
      ],
    };
    await page.locator('#origami-source-editor summary').click();
    await page.locator('#origami-input').fill(JSON.stringify(fold));
    await page.getByRole('button', { name: '载入与模拟', exact: true }).click();
    await page.waitForFunction(
      () =>
        !Array.from(document.querySelectorAll('#panel-origami button')).find(
          (n) => n.textContent === '导出 FOLD',
        ).disabled,
    );
    await page.getByRole('button', { name: '暂停', exact: true }).click();
    await page.getByRole('button', { name: '复位', exact: true }).click();
    const resetExport = page.waitForEvent('download');
    await page.getByRole('button', { name: '导出 FOLD', exact: true }).click();
    const flat = JSON.parse(await readFile(await (await resetExport).path(), 'utf8'));
    assert.deepEqual(flat.mist_original, fold);
    assert.deepEqual(flat.frame_attributes, ['3D']);
    assert.equal(flat.frame_unit, 'mm');
    assert.deepEqual(
      flat.vertices_coords,
      fold.vertices_coords.map(([x, y]) => [x, 0, y]),
    );
    await page.locator('#origami-input').fill('invalid');
    await page.getByRole('button', { name: '复位', exact: true }).click();
    assert.equal(
      await page.getByRole('button', { name: '导出 FOLD', exact: true }).isDisabled(),
      true,
    );
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><path fill="none" stroke="#000000" d="M0 0L100 0L100 100L0 100Z"/><path stroke="#ff0000" d="M0 0L100 100"/></svg>';
    await page.locator('#origami-input').fill(svg);
    await page.getByRole('button', { name: '载入与模拟', exact: true }).click();
    await page
      .waitForFunction(
        () =>
          !Array.from(document.querySelectorAll('#panel-origami button')).find(
            (n) => n.textContent === '导出 FOLD',
          ).disabled,
        null,
        { timeout: 15000 },
      )
      .catch(async (e) => {
        console.log(await page.locator('#panel-origami').innerText(), errors);
        throw e;
      });
    assert.equal(await page.locator('#origami-library option').count(), 91);
    await page.locator('#origami-library').selectOption('Bistable/curvedPleatSimple.svg');
    await page.getByRole('button', { name: '打开所选折痕', exact: true }).click();
    await page.waitForFunction(
      () =>
        document.querySelector('#origami-input').value.includes('svg') &&
        Array.from(document.querySelectorAll('#panel-origami [data-ui=field]')).some(
          (n) => n.textContent.includes('曲线折纸') && n.querySelector('input')?.checked,
        ),
    );
    await page.getByRole('button', { name: '载入与模拟', exact: true }).click();
    await page
      .waitForFunction(
        () =>
          !Array.from(document.querySelectorAll('#panel-origami button')).find(
            (n) => n.textContent === '导出 FOLD',
          ).disabled,
        null,
        { timeout: 25000 },
      )
      .catch(async (e) => {
        console.log(await page.locator('#panel-origami').innerText());
        throw e;
      });
    await page.getByRole('button', { name: '暂停', exact: true }).click();
    const downloaded = page.waitForEvent('download');
    await page.getByRole('button', { name: '导出 FOLD', exact: true }).click();
    const download = await downloaded,
      file = await download.path();
    const exported = JSON.parse(await readFile(file, 'utf8'));
    assert.ok(exported.vertices_coords.length > 4);
    assert.ok(exported.mist_original);
    assert.ok(exported.vertices_coords.flat().every(Number.isFinite));
    const svgDownload = page.waitForEvent('download', { timeout: 3000 });
    await page.getByRole('button', { name: '导出 SVG', exact: true }).click();
    const svgFile = await (await svgDownload).path();
    assert.match(await readFile(svgFile, 'utf8'), /<svg/);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: resolve(scratch, 'origami-desktop.png'), fullPage: true });

    for (const viewport of [
      { width: 1280, height: 900 },
      { width: 390, height: 844 },
    ]) {
      await page.setViewportSize(viewport);
      for (const id of [
        'byte-codecs',
        'integer-codecs',
        'keyboard-extra',
        't9',
        'color-codes',
        'nato',
        'semaphore-batch',
        'prussian',
        'braille-languages',
        'gs8',
        'marine-signals',
        'barcode-generate',
        'virtual-keyboard',
        'origami',
      ]) {
        await open(id);
        if (id === 'virtual-keyboard')
          assert.equal(
            await keyboardInput(page.locator('#panel-virtual-keyboard')).getAttribute('id'),
            'virtual-keyboard-input',
          );
        assert.ok(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2),
          id + ' overflow ' + viewport.width,
        );
      }
    }
    assert.deepEqual(errors, []);
    console.log(
      'PASS actual task UI, source switching, input keyboard bridge, FOLD/SVG, stale export and desktop/mobile',
    );
  }
  if (!process.env.COMPLETION_UI_ONLY && !optionsOnly && !inputsOnly) {
    await page.goto(`http://127.0.0.1:${server.address().port}/test`);
    for (const codec of ['aaencode', 'jjencode']) {
      const decoded = await page.evaluate(async (codec) => {
        const { completionJob } = await import('/completion/job.js');
        const input = 'globalThis.payloadMustNotRun=true; console.log("中文😀\\n");';
        const encoded = await completionJob({
          task: 'byte-codecs',
          input,
          options: { codec, direction: 'encode' },
        });
        const output = await completionJob({
          task: 'byte-codecs',
          input: encoded.output,
          options: { codec, direction: 'decode' },
        });
        return { input, output: output.output, executed: globalThis.payloadMustNotRun };
      }, codec);
      assert.equal(decoded.output, decoded.input);
      assert.equal(decoded.executed, undefined);
      console.log('PASS isolated ' + codec + ' complete Unicode source roundtrip');
    }
    const result = await page.evaluate(async () => {
      const { completionJob } = await import('/completion/job.js');
      return await completionJob({
        task: 'braille-languages',
        input: 'the quick brown fox',
        options: { direction: 'encode', table: 'en-ueb-g2.ctb' },
      });
    });
    assert.equal(result.output, '⠮⠀⠟⠅⠀⠃⠗⠪⠝⠀⠋⠕⠭');
    console.log('PASS Liblouis actual contracted translation', result.status);
    const recovered = await page.evaluate(async () => {
      const { completionJob } = await import('/completion/job.js');
      return await completionJob({
        task: 'braille-languages',
        input: '⠮⠀⠟⠅⠀⠃⠗⠪⠝⠀⠋⠕⠭',
        options: { direction: 'decode', table: 'en-ueb-g2.ctb' },
      });
    });
    assert.equal(recovered.output, 'the quick brown fox');
    console.log('PASS Liblouis reverse');
    const barcode = await page.evaluate(async () => {
      const { completionJob } = await import('/completion/job.js');
      return await completionJob({
        task: 'barcode-generate',
        input: '00 ff 41',
        options: { format: 'hex', symbology: 'qrcode', options: '{}' },
      });
    });
    assert.match(barcode.svg, /<svg/);
    console.log('PASS binary QR actual BWIPP');
    const fold = await page.evaluate(async () => {
      const { Box } = await import('/ui/index.js'),
        { createOrigamiRuntime } = await import('/vendor/completion/origami/engine.js'),
        { validateFold } = await import('/completion/fold-model.js');
      const root = Box({ children: Box({ id: 'svgViewer' }) }),
        gpu = Box({ tag: 'canvas' });
      document.body.append(root, gpu);
      const r = createOrigamiRuntime({
          root,
          gpuCanvas: gpu,
          warn: (message) => {
            throw Error(message);
          },
        }),
        g = r.globals;
      g.threeView = { sceneAddModel() {}, startAnimation() {} };
      g.model = r.createModel();
      g.dynamicSolver = r.createSolver();
      g.pattern = r.createPattern();
      g.curvedFolding = r.createCurves();
      g.pattern.setFoldData(
        validateFold({
          vertices_coords: [
            [-1, -1],
            [1, -1],
            [1, 1],
            [-1, 1],
          ],
          edges_vertices: [
            [0, 1],
            [1, 2],
            [2, 3],
            [3, 0],
            [0, 2],
          ],
          edges_assignment: ['B', 'B', 'B', 'B', 'M'],
          edges_foldAngle: [null, null, null, null, -90],
          faces_vertices: [
            [0, 1, 2],
            [0, 2, 3],
          ],
        }),
      );
      g.model.sync();
      g.model.syncSolver();
      g.model.step(100);
      return [...g.model.getPositionsArray()];
    });
    assert.ok(fold.every(Number.isFinite));
    assert.ok(fold.some((n, i) => i % 3 === 1 && Math.abs(n) > 0.0001));
    console.log('PASS actual Origami GPU fold', fold);
  }
} finally {
  await browser.close();
  await new Promise((r) => server.close(r));
}
