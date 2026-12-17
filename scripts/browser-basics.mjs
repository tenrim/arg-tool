import { tmpdir as testTmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.webp': 'image/webp',
};
try {
  for (const scenario of ['native', 'blob', 'blob-subpath']) {
    const prefix = scenario === 'blob-subpath' ? '/toolbox/' : '/',
      errors = [],
      missing = [],
      external = [];
    const context = await browser.newContext({ viewport: { width: 1440, height: 950 } });
    await context.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.protocol === 'blob:') return route.continue();
      if (url.hostname !== 'arg.test') {
        external.push(url.href);
        return route.abort();
      }
      try {
        assert.ok(url.pathname.startsWith(prefix));
        const path = resolve('public', url.pathname.slice(prefix.length) || 'index.html');
        await route.fulfill({
          body: await readFile(path),
          contentType: types[extname(path)] || 'application/octet-stream',
        });
      } catch {
        missing.push(url.href);
        await route.abort();
      }
    });
    await context.addInitScript((useBlob) => {
      const Native = Worker;
      window.__basicLive = 0;
      window.Worker = class extends Native {
        constructor(url, options) {
          const original = new URL(url, location.href),
            tracked = /\/(?:basics\/worker|cyberchef-worker)\.js$/.test(original.pathname);
          if (tracked && window.__basicReject) {
            window.__basicReject = false;
            throw Error('Worker disabled');
          }
          let blob;
          if (useBlob && tracked)
            blob = URL.createObjectURL(
              new Blob(['importScripts(' + JSON.stringify(original.href) + ');'], {
                type: 'text/javascript',
              }),
            );
          super(blob || url, options);
          this.tracked = tracked;
          this.blob = blob;
          this.stall = tracked && window.__basicStall;
          if (this.stall) window.__basicStall = false;
          if (tracked) window.__basicLive++;
        }
        postMessage(...args) {
          // Pooling retains code, not a running conversion. Track active leases.
          if (this.tracked && args[0]?.action === 'clearSession' && !this.idle) {
            this.idle = true;
            window.__basicLive--;
          } else if (this.tracked && args[0]?.action === 'bake' && this.idle) {
            this.idle = false;
            window.__basicLive++;
          }
          if (!this.stall) super.postMessage(...args);
        }
        terminate() {
          super.terminate();
          if (this.tracked) {
            if (!this.idle) window.__basicLive--;
            this.tracked = false;
          }
          if (this.blob) {
            URL.revokeObjectURL(this.blob);
            this.blob = null;
          }
        }
      };
    }, scenario !== 'native');
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('https://arg.test' + prefix + '#basics');
    await page.waitForFunction(() => document.documentElement.dataset.startupState === 'ready');
    await page.waitForSelector('#basics-run');
    const go = async (route) => {
      await page.evaluate((route) => (location.hash = route), route);
      await page.waitForSelector('#panel-' + route.split('/')[0] + ':not([hidden])');
    };
    const chooseTask = async (id) => {
      const selected = await page.evaluate(async (id) => {
        const { loadRegistry, resolveCapability } = await import('./capabilities/registry.js');
        const { entry } = resolveCapability(await loadRegistry(), 'native:' + id);
        document.dispatchEvent(
          new CustomEvent('arg:opencapability', { detail: { id: 'native:' + id } }),
        );
        return { id: entry.id, variant: entry.variantId };
      }, id);
      await page.waitForFunction((selected) => {
        const params = new URLSearchParams(location.hash.split('?')[1]);
        return (
          params.get('task') === selected.id &&
          (!selected.variant || params.get('view') === selected.variant)
        );
      }, selected);
    };
    const run = async (id, text, expected, error = false) => {
      await page.locator('#' + id + '-input').fill(text);
      await page.locator('#' + id + '-run').click();
      await page.waitForFunction((id) => !document.querySelector('#' + id + '-run').disabled, id, {
        timeout: 60000,
      });
      assert.equal(
        await page.locator('#' + id + '-status').evaluate((n) => n.classList.contains('error')),
        error,
        await page.locator('#' + id + '-status').textContent(),
      );
      if (expected !== undefined)
        assert.equal(await page.locator('#' + id + '-output').inputValue(), expected, id);
      assert.equal(
        await page.evaluate(() => window.__basicLive),
        0,
        'completed computation is released; one idle CyberChef engine may remain',
      );
    };
    for (const [input, encoded] of [
      ['ARG', '65 82 71'],
      ['\u0000\n\u007f', '0 10 127'],
    ]) {
      await run('basics', input, encoded);
      await page.locator('#basics-use').click();
      await page
        .locator('#basics-direction')
        .selectOption(
          (await page.locator('#basics-direction').inputValue()) === 'encode' ? 'decode' : 'encode',
        );
      assert.equal(await page.locator('#basics-input').inputValue(), encoded);
      await page.locator('#basics-run').click();
      await page.waitForFunction(() => !document.querySelector('#basics-run').disabled);
      assert.equal(await page.locator('#basics-output').inputValue(), input);
      await page.locator('#basics-direction').selectOption('encode');
    }
    // textarea rendering normalizes CR to LF; real control-character selection,
    // exports and inverse adoption must retain the engine's original data.
    await page.locator('#basics-input').fill('');
    await page.locator('#panel-basics summary').filter({ hasText: 'ASCII' }).click();
    await page.getByRole('button', { name: '输入 ASCII CR', exact: true }).click();
    await page.getByRole('button', { name: '输入 ASCII A', exact: true }).click();
    const bakeCurrent = async () => {
      await page.locator('#basics-run').click();
      await page.waitForFunction(() => !document.querySelector('#basics-run').disabled);
      assert.equal(await page.locator('#basics-status').textContent(), '转换完成');
    };
    await bakeCurrent();
    assert.equal(
      await page.locator('#basics-output').inputValue(),
      '13 65',
      'ASCII CR is not silently converted to LF',
    );
    await page.locator('#basics-use').click();
    await page
      .locator('#basics-direction')
      .selectOption(
        (await page.locator('#basics-direction').inputValue()) === 'encode' ? 'decode' : 'encode',
      );
    await bakeCurrent();
    const controlDownload = page.waitForEvent('download');
    await page.locator('#basics-save').click();
    assert.equal(await readFile(await (await controlDownload).path(), 'utf8'), '\rA');
    await page.locator('#basics-use').click();
    await page
      .locator('#basics-direction')
      .selectOption(
        (await page.locator('#basics-direction').inputValue()) === 'encode' ? 'decode' : 'encode',
      );
    await bakeCurrent();
    assert.equal(
      await page.locator('#basics-output').inputValue(),
      '13 65',
      'inverse adopts original CR data',
    );
    await run('basics', '\nA', '10 65');
    await page.locator('#panel-basics summary').filter({ hasText: 'ASCII' }).click();
    await run('basics', '中', '', true);
    await page.locator('#basics-direction').selectOption('decode');
    await run('basics', '128', '', true);
    for (const text of ['65\n66', '65\t66', '  65   66  ']) await run('basics', text, 'AB');
    await run('basics', ' \t\n ', '', true);
    await page.locator('#basics-direction').selectOption('encode');
    await chooseTask('radix');
    await run('basics', '9007199254740993', '20000000000001');
    await page.locator('#basics-use').click();
    await page
      .locator('#basics-direction')
      .selectOption(
        (await page.locator('#basics-direction').inputValue()) === 'encode' ? 'decode' : 'encode',
      );
    await page.locator('#basics-run').click();
    await page.waitForFunction(() => !document.querySelector('#basics-run').disabled);
    assert.equal(await page.locator('#basics-output').inputValue(), '9007199254740993');
    await page.locator('#basics-direction').selectOption('encode');
    await run('basics', '-65', '-41');
    await chooseTask('codepoint');
    await run('basics', 'A中😀', '65 20013 128512');
    await page.locator('#basics-base').selectOption('2');
    await run('basics', '𠀀', '100000000000000000');
    await page.locator('#basics-direction').selectOption('decode');
    await run('basics', '100000000000000000', '𠀀');
    await page.locator('#basics-base').selectOption('10');
    await chooseTask('utf8');
    // The UTF-8 shortcut fixes its format; exercise the underlying complete characters form.
    await page.locator('#basics-format').selectOption('binary', { force: true });
    await page.locator('#basics-direction').selectOption('decode');
    await run('basics', '1000001 1000010', 'AB');
    await run('basics', '0000000001000001', 'A');
    await page.locator('#basics-direction').selectOption('encode');
    await page.locator('#basics-format').selectOption('hex', { force: true });
    await run('basics', '中😀', 'e4 b8 ad f0 9f 98 80');
    await page.locator('#basics-use').click();
    await page
      .locator('#basics-direction')
      .selectOption(
        (await page.locator('#basics-direction').inputValue()) === 'encode' ? 'decode' : 'encode',
      );
    await page.locator('#basics-run').click();
    await page.waitForFunction(() => !document.querySelector('#basics-run').disabled);
    assert.equal(await page.locator('#basics-output').inputValue(), '中😀');
    await page.locator('#basics-direction').selectOption('encode');
    await chooseTask('escape-hex');
    for (const format of ['hex', 'unicode', 'html', 'url']) {
      await chooseTask('escape-' + format);
      await run('basics', 'A<&中😀');
      const encoded = await page.locator('#basics-output').inputValue();
      assert.notEqual(encoded, 'A<&中😀');
      await page.locator('#basics-use').click();
      await page
        .locator('#basics-direction')
        .selectOption(
          (await page.locator('#basics-direction').inputValue()) === 'encode' ? 'decode' : 'encode',
        );
      await page.locator('#basics-run').click();
      await page.waitForFunction(() => !document.querySelector('#basics-run').disabled);
      assert.equal(await page.locator('#basics-output').inputValue(), 'A<&中😀', format);
      await page.locator('#basics-direction').selectOption('encode');
    }
    await chooseTask('a1z26');
    await run('basics', 'ARG', '1 18 7');
    await page.locator('#basics-use').click();
    await page
      .locator('#basics-direction')
      .selectOption(
        (await page.locator('#basics-direction').inputValue()) === 'encode' ? 'decode' : 'encode',
      );
    await page.locator('#basics-run').click();
    await page.waitForFunction(() => !document.querySelector('#basics-run').disabled);
    assert.equal((await page.locator('#basics-output').inputValue()).toUpperCase(), 'ARG');
    await go('roman');
    await run('roman', '1999 4', 'MCMXCIX\nIV');
    await page.locator('#roman-use').click();
    await page
      .locator('#roman-direction')
      .selectOption(
        (await page.locator('#roman-direction').inputValue()) === 'encode' ? 'decode' : 'encode',
      );
    await page.locator('#roman-run').click();
    await page.waitForFunction(() => !document.querySelector('#roman-run').disabled);
    assert.equal(await page.locator('#roman-output').inputValue(), '1999\n4');
    await run('roman', 'IIV', '', true);
    assert.equal(await page.locator('#roman-copy').isEnabled(), false);
    await chooseTask('polybius');
    await page.locator('#tapcode-keyword').fill('中文');
    assert.equal(
      await page.locator('#tapcode-status').evaluate((n) => n.classList.contains('error')),
      true,
      'dependent validation survives shared invalidation',
    );
    await page.locator('#tapcode-keyword').fill('');
    await chooseTask('tapcode');
    await run('tapcode', 'ACK', '. .  . ...  . ...');
    await page.locator('#tapcode-use').click();
    await page
      .locator('#tapcode-direction')
      .selectOption(
        (await page.locator('#tapcode-direction').inputValue()) === 'encode' ? 'decode' : 'encode',
      );
    await page.locator('#tapcode-run').click();
    await page.waitForFunction(() => !document.querySelector('#tapcode-run').disabled);
    assert.equal(await page.locator('#tapcode-output').inputValue(), 'ACC');
    await run('tapcode', '.', '', true);
    await go('invisible');
    await run('invisible', 'A\u200BB');
    assert.ok((await page.locator('#invisible-details').textContent()).includes('U+200B'));
    await chooseTask('invisible-clean');
    await run('invisible', '👩‍💻A\u200BB\u00A0', '👩‍💻AB ');
    await go('baudot');
    await run('baudot', 'HELLO 123');
    const codes = await page.locator('#baudot-output').inputValue();
    assert.ok(codes.includes('11011'));
    assert.ok((await page.locator('#baudot-tape button').count()) > 0);
    await page.locator('#baudot-tape button').first().click();
    assert.equal(await page.locator('#baudot-output').inputValue(), '');
    assert.equal(await page.locator('#baudot-direction').inputValue(), 'decode');
    const modified = await page.locator('#baudot-input').inputValue();
    assert.notEqual(modified, codes);
    await page.locator('#baudot-input').fill(codes);
    await run('baudot', codes, 'HELLO 123');
    await run('baudot', '100000', '', true);
    assert.equal(await page.locator('#baudot-svg').isEnabled(), false);
    await page.locator('#baudot-add').click();
    await run('baudot', await page.locator('#baudot-input').inputValue(), '\u0000');
    await page.locator('#baudot-input').fill(Array.from({ length: 70 }, () => '00011').join(' '));
    await page.locator('#panel-baudot button').filter({ hasText: '下一组' }).click();
    const bit = page.locator('#baudot-tape [data-word="64"][data-bit="4"]');
    await bit.focus();
    await page.keyboard.press('Enter');
    assert.equal(
      await page
        .locator('#baudot-tape [data-word="64"][data-bit="4"]')
        .evaluate((n) => n === document.activeElement),
      true,
      'paged tape edits retain keyboard focus',
    );
    assert.match(await page.locator('#baudot-tape-count').textContent(), /^65–70/);
    // Cancellation and input revisions clear results before animation or workers.
    await go('roman');
    await page.locator('#roman-direction').selectOption('encode');
    await run('roman', '4', 'IV');
    await page.locator('#roman-input').fill('5');
    assert.equal(await page.locator('#roman-output').inputValue(), '');
    assert.equal(await page.locator('#roman-copy').isEnabled(), false);
    await page.locator('#roman-run').click();
    await go('home');
    await page.waitForFunction(() => window.__basicLive === 0);
    await go('roman');
    assert.equal(await page.locator('#roman-output').inputValue(), '');
    if (scenario === 'native') {
      await context.route(
        '**/vendor/basics/roman-index.js',
        (route) => route.fulfill({ status: 503, body: 'unavailable' }),
        { times: 1 },
      );
      await run('roman', '4', '', true);
      await run('roman', '4', 'IV');
      await page.evaluate(() => (window.__basicReject = true));
      await run('roman', '4', '', true);
      await run('roman', '4', 'IV');
      await page.evaluate(() => (window.__basicStall = true));
      await page.locator('#roman-run').click();
      assert.equal(await page.locator('#roman-stop').isEnabled(), true);
      await page.locator('#roman-stop').click();
      assert.equal(await page.locator('#roman-output').inputValue(), '');
      assert.equal(await page.evaluate(() => window.__basicLive), 0);
      await page.evaluate(() => (window.__basicStall = true));
      await page.locator('#roman-run').click();
      await page.locator('#roman-input').fill('9');
      assert.equal(await page.locator('#roman-copy').isEnabled(), false);
      assert.equal(await page.evaluate(() => window.__basicLive), 0);
      await run('roman', '9', 'IX');
      for (const id of ['basics', 'tapcode', 'baudot']) {
        await go(id);
        if (id === 'basics') {
          await chooseTask('ascii');
          await page.locator('#basics-direction').selectOption('encode');
          await run(id, 'ARG', '65 82 71');
        } else if (id === 'tapcode') {
          await page.locator('#tapcode-direction').selectOption('encode');
          await run(id, 'ARG');
        } else {
          await page.locator('#baudot-direction').selectOption('encode');
          await run(id, 'HELLO 123');
        }
        await page.evaluate(async () => {
          await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {})));
        });
        await page.screenshot({
          path: testTmpdir() + '/mist-basics-' + id + '-desktop.png',
          fullPage: true,
        });
        await page.setViewportSize({ width: 390, height: 860 });
        await page.evaluate(async () => {
          await Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {})));
        });
        await page.screenshot({
          path: testTmpdir() + '/mist-basics-' + id + '-mobile.png',
          fullPage: true,
        });
        await page.setViewportSize({ width: 1440, height: 950 });
      }
    }
    // The home header and complete directory use the same vocabulary.
    await go('home');
    const header = page.locator('#workspace-search-input');
    for (const [query, id] of [
      ['ＡＳＣＩＩ转换', 'topic:character-codes'],
      ['打孔纸带', 'native:baudot'],
    ]) {
      await header.fill(query);
      await page.locator('#workspace-search-results [data-capability="' + id + '"]').waitFor();
    }
    await page.keyboard.press('Escape');
    await page.locator('.rail-directory-button').click();
    await page.waitForSelector('.tool-directory[open]');
    await page.locator('.tool-directory input[type=search]').fill('零宽');
    assert.ok(
      await page
        .locator('.tool-directory [data-capability="topic:invisible-characters"]')
        .isVisible(),
    );
    await page.keyboard.press('Escape');
    // Existing operation panel also has a real inverse with original parameters.
    await page.evaluate(() =>
      document.dispatchEvent(
        new CustomEvent('arg:openoperation', { detail: { panel: 'encoding', op: 'To Charcode' } }),
      ),
    );
    await page.waitForSelector('#panel-encoding:not([hidden]) .ct-tool[data-operation]');
    await page.locator('#panel-encoding .ct-input').fill('A');
    await page.locator('#panel-encoding .ct-run').click();
    await page.waitForFunction(
      () => !document.querySelector('#panel-encoding .ct-download').disabled,
    );
    await page.locator('#panel-encoding .ct-use').click();
    await page.locator('#panel-encoding .ct-direction').selectOption('From Charcode');
    assert.equal(
      await page.locator('#panel-encoding .ct-tool').getAttribute('data-operation'),
      'From Charcode',
    );
    await page.locator('#panel-encoding .ct-run').click();
    await page.waitForFunction(
      () => !document.querySelector('#panel-encoding .ct-download').disabled,
    );
    assert.equal(await page.locator('#panel-encoding .ct-result textarea').inputValue(), 'A');
    for (const width of [320, 390, 1440])
      for (const reduced of ['no-preference', 'reduce']) {
        await page.setViewportSize({ width, height: 860 });
        await page.emulateMedia({ reducedMotion: reduced });
        for (const id of ['basics', 'roman', 'tapcode', 'invisible', 'baudot']) {
          await go(id);
          const geometry = await page.locator('#panel-' + id).evaluate((node) => ({
            overflow: document.documentElement.scrollWidth > innerWidth + 1,
            controls: [
              ...node.querySelectorAll('input:not([type=checkbox]),select,textarea,button'),
            ]
              .filter((n) => n.getClientRects().length)
              .map((n) => ({
                w: n.getBoundingClientRect().width,
                h: n.getBoundingClientRect().height,
              })),
          }));
          assert.equal(geometry.overflow, false, id + ' overflow ' + width);
          assert.ok(
            geometry.controls.every((r) => r.w >= 20 && r.h >= 40),
            id + ' controls ' + width,
          );
        }
      }
    assert.deepEqual(errors, [], scenario + ' page errors');
    assert.deepEqual(missing, [], scenario + ' missing files');
    assert.deepEqual(external, [], scenario + ' external request');
    await context.close();
    console.log(
      'PASS basics ' +
        scenario +
        ': real engines, inverses, searches, state cleanup, local resources, responsive/reduced motion',
    );
  }
} finally {
  await browser.close();
}
