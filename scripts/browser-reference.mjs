import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { readFile, mkdir } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: [
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
  ],
});
try {
  for (const scenario of ['native', 'blob-subpath']) {
    const trace = (stage) => {
      if (process.env.REFERENCE_TRACE) console.log(scenario + ' ' + stage);
    };
    const prefix = scenario === 'native' ? '/' : '/toolbox/',
      errors = [],
      missing = [],
      external = [];
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 950 },
      hasTouch: true,
    });
    await ctx.route('**/*', async (r) => {
      const u = new URL(r.request().url());
      if (u.protocol === 'blob:') return r.continue();
      if (u.hostname !== 'arg.test') {
        external.push(u.href);
        return r.abort();
      }
      try {
        assert.ok(u.pathname.startsWith(prefix));
        const path = resolve('public', u.pathname.slice(prefix.length) || 'index.html');
        await r.fulfill({
          body: await readFile(path),
          contentType:
            {
              '.html': 'text/html',
              '.js': 'text/javascript',
              '.json': 'application/json',
              '.css': 'text/css',
              '.wasm': 'application/wasm',
              '.woff2': 'font/woff2',
              '.svg': 'image/svg+xml',
              '.jpg': 'image/jpeg',
              '.webp': 'image/webp',
              '.png': 'image/png',
            }[extname(path)] || 'application/octet-stream',
        });
      } catch {
        missing.push(u.pathname);
        await r.abort();
      }
    });
    if (scenario !== 'native')
      await ctx.addInitScript(() => {
        const Native = Worker;
        window.__blobCount = 0;
        window.Worker = class extends Native {
          constructor(url, options) {
            const u = new URL(url, location.href);
            if (!u.pathname.endsWith('/reference/worker.js')) {
              super(url, options);
              return;
            }
            const blob = URL.createObjectURL(
              new Blob(['importScripts(' + JSON.stringify(u.href) + ');'], {
                type: 'text/javascript',
              }),
            );
            super(blob, options);
            this.blob = blob;
            window.__blobCount++;
          }
          terminate() {
            super.terminate();
            if (this.blob) URL.revokeObjectURL(this.blob);
          }
        };
      });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('https://arg.test' + prefix + '#countries');
    await page.waitForFunction(() => document.documentElement.dataset.startupState === 'ready');
    // Retired sample databases have no UI and the actual Worker rejects them before reading any dataset.
    await page.waitForSelector('#panel-countries:not([hidden])');
    assert.equal(await page.locator('#panel-integerseq,#panel-crystals').count(), 0);
    const retired = await page.evaluate(async () => {
      const { REFERENCE_TOOLS } = await import('./reference/catalog.js');
      const replies = [];
      for (const kind of ['integerseq', 'crystals', 'crystal-model'])
        replies.push(
          await new Promise((resolve, reject) => {
            const worker = new Worker(new URL('./reference/worker.js', location.href));
            const timer = setTimeout(() => {
              worker.terminate();
              reject(Error('Retired task was not rejected: ' + kind));
            }, 10000);
            worker.onmessage = ({ data }) => {
              clearTimeout(timer);
              worker.terminate();
              resolve({ kind, ...data });
            };
            worker.onerror = (event) => {
              event.preventDefault();
              clearTimeout(timer);
              worker.terminate();
              reject(Error('Reference Worker failed: ' + kind));
            };
            worker.postMessage({
              kind,
              params: { query: '1 1 2 3 5' },
              resourceBase: new URL('./', location.href).href,
            });
          }),
        );
      return { ids: REFERENCE_TOOLS.map((tool) => tool.id), replies };
    });
    for (const reply of retired.replies) {
      assert.equal(retired.ids.includes(reply.kind), false);
      assert.match(reply.error, /未知资料库/);
      assert.equal(reply.result, undefined);
      assert.equal(reply.model, undefined);
    }
    const go = async (id) => {
      await page.evaluate((id) => (location.hash = id), id);
      await page.waitForSelector('#panel-' + id + ':not([hidden])');
    };
    const run = async (id) => {
      await page.locator('#' + id + '-run').click();
      await page.waitForFunction(
        (id) =>
          document.getElementById(id + '-status').textContent === '查询完成' ||
          document.getElementById(id + '-status').classList.contains('error'),
        id,
        { timeout: 45000 },
      );
      assert.equal(
        await page.locator('#' + id + '-status').textContent(),
        '查询完成',
        scenario + ' ' + id,
      );
    };
    const text = (id) => page.locator('#' + id + '-results').textContent();
    await page.locator('#countries-query').fill('中国');
    await run('countries');
    assert.match(await text('countries'), /CNY/);
    await page.waitForFunction(
      () => document.querySelector('#countries-results img')?.naturalWidth > 0,
    );
    const dl = page.waitForEvent('download');
    await page.locator('#countries-download').click();
    assert.match(await readFile(await (await dl).path(), 'utf8'), /CNY/);
    await page.locator('#countries-query').fill('');
    await run('countries');
    assert.equal(await page.locator('#countries-results article').count(), 24);
    await page.locator('#countries-next').click();
    await page.waitForFunction(() =>
      document.querySelector('#countries-page').textContent.startsWith('2 /'),
    );
    assert.equal(await page.locator('#countries-results article').count(), 24);
    await go('airports');
    await page.locator('#airports-query').fill('北京首都');
    await run('airports');
    assert.match(await text('airports'), /ZBAA/);
    assert.match(await text('airports'), /中国/);
    assert.match(await page.locator('#panel-airports > .ref-note').textContent(), /未对应.*原文/);
    await go('ports');
    await page.locator('#ports-query').fill('CNSGH');
    await page.locator('#ports-filter').selectOption('1');
    await run('ports');
    assert.match(await text('ports'), /Shanghai/);
    assert.match(await text('ports'), /港口/);
    await go('unicode');
    await page.locator('#unicode-query').fill('A中😀');
    await run('unicode');
    assert.equal(await page.locator('#unicode-results article').count(), 3);
    assert.match(await text('unicode'), /U\+1F600/);
    await page.locator('#unicode-mode').selectOption('name');
    await page.locator('#unicode-query').fill('GREEK CAPITAL LETTER OMEGA');
    await run('unicode');
    assert.match(await text('unicode'), /U\+03A9/);
    await page.locator('#unicode-query').fill('雪人');
    await run('unicode');
    assert.match(await text('unicode'), /CLDR[\s\S]*SNOWMAN/);
    assert.match(
      await page.locator('#panel-unicode > .ref-note').textContent(),
      /不是全部 Unicode/,
    );
    await go('iching');
    await page.locator('#iching-query').fill('屯');
    await run('iching');
    assert.match(await text('iching'), /100010/);
    assert.equal(await page.locator('#iching-results .ref-hexagram > div').count(), 6);
    await page.locator('.ref-lines-input summary').click();
    const toggleTun = async (previous) => {
      for (const index of [0, 4]) {
        const line = page.locator('#iching-lines [data-line="' + index + '"]');
        assert.equal(await line.getAttribute('aria-pressed'), String(previous));
        await line.click();
      }
    };
    // A unique lookup now fills in the diagram. Flip the two yang lines
    // off, then back on, and check both directions against the name lookup.
    await toggleTun(true);
    await run('iching');
    assert.match(await text('iching'), /坤/);
    assert.match(await text('iching'), /000000/);
    await toggleTun(false);
    await run('iching');
    assert.match(await text('iching'), /屯/);
    assert.match(await text('iching'), /100010/);
    await page.locator('.ref-lines-input[open] summary').click();
    await go('tarot');
    await page.locator('#tarot-query').fill('力量');
    await run('tarot');
    assert.match(await text('tarot'), /Strength/);
    assert.match(await text('tarot'), /牌面编号11/);
    await go('colors');
    await page.locator('#colors-query').fill('#ff0000');
    await run('colors');
    assert.match(await page.locator('#colors-results article').first().textContent(), /0\.000/);
    assert.equal(
      await page
        .locator('#colors-results .ref-swatch')
        .first()
        .evaluate((n) => getComputedStyle(n).backgroundColor),
      'rgb(255, 0, 0)',
    );
    await go('geology');
    await page.locator('#geology-mode').selectOption('age');
    await page.locator('#geology-query').fill('150');
    await run('geology');
    assert.match(await text('geology'), /Jurassic/);
    trace('dataset queries complete');
    // A failed fetch must be retryable; stopping or editing must invalidate older responses.
    await go('countries');
    await page.locator('#countries-query').fill('中国');
    const url = 'https://arg.test' + prefix + 'vendor/reference/countries.json';
    // Force the next actual query through the fetch gate, even after page prewarming.
    const coldLookup = () =>
      page.evaluate(async () => {
        const [idle, prepared] = await Promise.all([
          import(new URL('idle-worker.js', document.baseURI)),
          import(new URL('prepared-worker.js', document.baseURI)),
        ]);
        idle.clearIdleLookup();
        prepared.clearPreparedWorker();
      });
    await coldLookup();
    await ctx.route(url, (r) => r.fulfill({ status: 503, body: 'Unavailable' }));
    await page.locator('#countries-run').click();
    await page.waitForSelector('#countries-status.error');
    assert.match(await page.locator('#countries-status').textContent(), /资料载入失败/);
    await ctx.unroute(url);
    await run('countries');
    // Hold the real fetch until Stop has run, independent of machine speed and
    // animation timing. Then release the response and check it cannot repaint.
    let requestSeen, releaseResponse, responseDone;
    const seen = new Promise((resolve) => (requestSeen = resolve)),
      release = new Promise((resolve) => (releaseResponse = resolve)),
      done = new Promise((resolve) => (responseDone = resolve));
    await coldLookup();
    await ctx.route(url, async (r) => {
      requestSeen();
      await release;
      try {
        await r.fulfill({
          body: await readFile('public/vendor/reference/countries.json'),
          contentType: 'application/json',
        });
      } finally {
        responseDone();
      }
    });
    await page.locator('#countries-run').click();
    let deadline;
    try {
      await Promise.race([
        seen,
        new Promise(
          (_, reject) =>
            (deadline = setTimeout(
              () => reject(Error('Cancellation request did not reach its gate')),
              30000,
            )),
        ),
      ]);
    } finally {
      clearTimeout(deadline);
    }
    await page.locator('#countries-stop').click();
    assert.match(await page.locator('#countries-status').textContent(), /已停止/);
    releaseResponse();
    await done;
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    assert.equal(await text('countries'), '');
    assert.match(await page.locator('#countries-status').textContent(), /已停止/);
    await ctx.unroute(url);
    trace('cancel gate complete');
    await page.locator('#countries-query').fill('<img src=x onerror=alert(1)>');
    await run('countries');
    assert.equal(await page.locator('#countries-results img').count(), 0);
    // Visual browsing must execute the same real records, rather than decorative graphics.
    const ready = async (id) => {
      await go(id);
      await page.waitForSelector('#' + id + '-browser[data-ready="true"]');
    };
    const completed = async (id) => {
      await page.waitForFunction(
        (id) => document.getElementById(id + '-status').textContent === '查询完成',
        id,
      );
    };
    const mapTap = async (id, lon, lat) => {
      const map = page.locator('#' + id + '-browser .ref-world');
      await map.scrollIntoViewIfNeeded();
      const pos = await map.evaluate(
        (svg, [lon, lat]) => {
          const p = new DOMPoint(
            ((lon + 180) * 1000) / 360,
            ((90 - lat) * 500) / 180,
          ).matrixTransform(svg.getScreenCTM());
          return { x: p.x, y: p.y };
        },
        [lon, lat],
      );
      await page.mouse.click(pos.x, pos.y);
    };
    await ready('countries');
    await page.getByRole('button', { name: '复位世界地图' }).click();
    await mapTap('countries', 105, 35);
    await completed('countries');
    assert.equal(await page.locator('#countries-results article').count(), 1);
    assert.match(await page.locator('#countries-browser .ref-visual-detail').textContent(), /中国/);
    await page.locator('#countries-browser [data-country="FR"]').focus();
    await page.keyboard.press('Enter');
    await completed('countries');
    assert.match(await page.locator('#countries-browser .ref-visual-detail').textContent(), /法国/);
    await page.locator('#countries-browser summary').click();
    await page.getByRole('textbox', { name: '筛选国旗目录' }).fill('瑞士');
    await page.locator('#countries-browser .ref-flag-choice').click();
    await completed('countries');
    assert.equal(await page.locator('#countries-query').inputValue(), 'CH');
    assert.match(await text('countries'), /CHF/);
    await page.locator('#countries-browser summary').click();
    await page.getByRole('button', { name: '放大地图' }).click();
    const before = await page.locator('#countries-browser .ref-world').getAttribute('viewBox');
    assert.ok(Number(before.split(' ')[2]) < 1000);
    await page.setViewportSize({ width: 390, height: 844 });
    const touchMap = page.locator('#countries-browser .ref-world');
    await touchMap.scrollIntoViewIfNeeded();
    const box = await touchMap.boundingBox(),
      cx = box.x + box.width / 2,
      cy = box.y + box.height / 2,
      cdp = await ctx.newCDPSession(page);
    const touch = async (type, points) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: points.map(([x, y, id]) => ({ x, y, id, radiusX: 2, radiusY: 2, force: 1 })),
      });
    await touch('touchStart', [
      [cx - 25, cy, 1],
      [cx + 25, cy, 2],
    ]);
    await touch('touchMove', [
      [cx - 50, cy, 1],
      [cx + 50, cy, 2],
    ]);
    await touch('touchEnd', []);
    assert.ok(
      Number((await touchMap.getAttribute('viewBox')).split(' ')[2]) < Number(before.split(' ')[2]),
    );
    assert.equal(await page.locator('#countries-query').inputValue(), 'CH');
    await cdp.detach();
    await page.setViewportSize({ width: 1440, height: 950 });
    await ready('airports');
    await page.locator('#airports-map-country').selectOption('CN');
    await completed('airports');
    assert.equal(await page.locator('#airports-region').inputValue(), 'CN');
    assert.ok((await page.locator('#airports-browser .ref-map-point').count()) > 0);
    await page.locator('#airports-query').fill('PEK');
    await run('airports');
    assert.equal(
      await page.locator('#airports-browser .ref-map-point').count(),
      await page.locator('#airports-results article').count(),
    );
    assert.equal(
      await page.locator('#airports-browser .ref-map-point[data-record="ZBAA"]').count(),
      1,
    );
    await page.locator('#airports-browser .ref-map-point[data-record="ZBAA"]').focus();
    await page.keyboard.press('Enter');
    assert.ok(
      await page
        .locator('#airports-results article')
        .first()
        .evaluate((n) => n.classList.contains('ref-result-focus')),
    );
    await ready('ports');
    await page.locator('#ports-map-country').selectOption('CN');
    await completed('ports');
    await page.locator('#ports-query').fill('CNSGH');
    await run('ports');
    assert.equal(await page.locator('#ports-browser .ref-map-point').count(), 1);
    await ready('currencies');
    await page.locator('#currencies-country-picker').selectOption('');
    await completed('currencies');
    await ready('airports');
    await completed('airports');
    assert.equal(await page.locator('#airports-map-country').inputValue(), '');
    assert.equal(await page.locator('#airports-region').inputValue(), '');
    await page.locator('#airports-query').fill('KJFK');
    await run('airports');
    assert.equal(await page.locator('#airports-results [data-record="KJFK"]').count(), 1);
    await ready('ports');
    await completed('ports');
    // The earlier port-only search intentionally excludes CNSHA (airport only).
    // This scenario tests country filtering across all transport functions.
    await page.locator('#ports-filter').selectOption('');
    for (const code of ['CNSHA', 'USNYC']) {
      await page.locator('#ports-query').fill(code);
      await run('ports');
      assert.equal(await page.locator('#ports-map-country').inputValue(), '');
      assert.equal(await page.locator('#ports-region').inputValue(), '');
      assert.equal(await page.locator('#ports-results [data-record="' + code + '"]').count(), 1);
    }
    await ready('iching');
    await page.locator('#iching-browser [data-trigram="1"]').click();
    await completed('iching');
    assert.match(await page.locator('#iching-browser .ref-visual-detail').textContent(), /乾/);
    assert.equal(await page.locator('#iching-mode').inputValue(), 'trigram');
    await page.locator('#iching-arrangement').selectOption('later');
    assert.equal(
      await page.locator('#iching-browser [data-trigram]').first().getAttribute('data-trigram'),
      '7',
    );
    await page.locator('#iching-visual-mode').selectOption('compose');
    await page.getByRole('button', { name: '上卦：乾', exact: true }).click();
    await page.locator('#iching-browser [data-trigram="4"]').click();
    await completed('iching');
    await page.getByRole('button', { name: '下卦：乾', exact: true }).click();
    await page.locator('#iching-browser [data-trigram="3"]').focus();
    await page.keyboard.press('Enter');
    await completed('iching');
    assert.match(await text('iching'), /屯/);
    assert.match(await text('iching'), /100010/);
    await page.locator('#iching-browser summary').click();
    await page.locator('#iching-browser .ref-hexagram-choice[data-choice="64"]').click();
    await completed('iching');
    assert.equal(await page.locator('#iching-results article').count(), 1);
    assert.match(await text('iching'), /未济|未濟/);
    await page.locator('.ref-lines-input summary').click();
    const visibleBits = () =>
      page.locator('#iching-lines button:visible').evaluateAll((buttons) =>
        buttons
          .reverse()
          .map((b) => (b.getAttribute('aria-pressed') === 'true' ? '1' : '0'))
          .join(''),
      );
    await page.locator('#iching-visual-mode').selectOption({ index: 0 });
    await page.locator('#iching-browser [data-trigram="8"]').click();
    await completed('iching');
    assert.equal(await visibleBits(), '110');
    await page.locator('#iching-lines [data-line="2"]').click();
    await run('iching');
    assert.match(await text('iching'), /乾/);
    await page.locator('#iching-mode').selectOption('hexagram');
    await page.locator('#iching-mode').selectOption('trigram');
    await page.locator('#iching-browser .ref-hexagram-choice[data-choice="63"]').click();
    await completed('iching');
    assert.equal(await visibleBits(), '101010');
    await page.locator('#iching-lines [data-line="0"]').click();
    await run('iching');
    assert.match(await text('iching'), /001010/);
    await ready('unicode');
    assert.equal(await page.locator('#unicode-browser .ref-character-choice').count(), 64);
    await page.locator('#unicode-browser [data-choice="2200"]').click();
    await completed('unicode');
    assert.match(await text('unicode'), /FOR ALL/);
    await page.getByRole('button', { name: '表情符号', exact: true }).click();
    await page.locator('#unicode-browser [data-choice="1F600"]').click();
    await completed('unicode');
    assert.match(await text('unicode'), /GRINNING FACE/);
    await page.getByRole('button', { name: '下一组', exact: true }).click();
    assert.equal(
      await page
        .locator('#unicode-browser .ref-character-choice')
        .first()
        .getAttribute('data-choice'),
      '1F640',
    );
    await ready('tarot');
    assert.equal(await page.locator('#tarot-deck').inputValue(), 'gearberry');
    assert.equal(await page.locator('#tarot-card option').count(), 22);
    assert.ok((await page.locator('#tarot-browser .ref-tarot-card').count()) <= 5);
    assert.equal(await page.locator('#tarot-card option').nth(8).textContent(), '8 · 正义');
    await page.locator('#tarot-card').selectOption('8');
    await completed('tarot');
    assert.match(await text('tarot'), /力量/);
    assert.match(await text('tarot'), /牌面编号11/);
    await page.waitForFunction(
      () => document.querySelector('#tarot-fan .is-selected img')?.naturalWidth === 848,
    );
    assert.match(
      await page.locator('#tarot-fan .is-selected img').getAttribute('src'),
      /m11\.webp$/,
    );
    assert.match(await page.locator('#tarot-results img').getAttribute('src'), /m11\.webp$/);
    assert.equal(await page.locator('#tarot-results article').count(), 1);
    assert.match(
      await page.locator('#panel-tarot .tool-provenance').textContent(),
      /Gearberry.*CC BY 4\.0/,
    );
    const retainedQuery = await page.locator('#tarot-query').inputValue();
    await page.locator('#tarot-deck').selectOption('rws');
    await completed('tarot');
    assert.equal(await page.locator('#tarot-query').inputValue(), retainedQuery);
    assert.equal(await page.locator('#tarot-card').inputValue(), '8');
    assert.match(await text('tarot'), /牌面编号8/);
    assert.equal(await page.locator('#tarot-card option').nth(8).textContent(), '8 · 力量');
    assert.match(
      await page.locator('#tarot-fan .is-selected img').getAttribute('src'),
      /08_Strength\.jpg$/,
    );
    assert.match(await page.locator('#tarot-results img').getAttribute('src'), /08_Strength\.jpg$/);
    assert.match(
      await page.locator('#panel-tarot .tool-provenance').textContent(),
      /Pamela Colman Smith/,
    );
    await page.locator('#tarot-deck').selectOption('gearberry');
    await completed('tarot');
    assert.equal(await page.locator('#tarot-card').inputValue(), '8');
    assert.match(await text('tarot'), /牌面编号11/);
    await page.locator('#tarot-card').selectOption('11');
    await completed('tarot');
    assert.match(await text('tarot'), /正义/);
    assert.match(await text('tarot'), /牌面编号8/);
    await page.getByRole('button', { name: '下一张', exact: true }).click();
    await completed('tarot');
    assert.match(await text('tarot'), /隐者/);
    await page.locator('#tarot-fan').focus();
    await page.keyboard.press('ArrowRight');
    await completed('tarot');
    assert.match(await text('tarot'), /命运之轮/);
    await page.waitForFunction(
      () =>
        !document
          .querySelector('#tarot-fan')
          .getAnimations({ subtree: true })
          .some((a) => a.playState === 'running' || a.pending),
    );
    const sideCard = await page.locator('#tarot-fan [data-choice="8"]').boundingBox();
    await page.mouse.click(sideCard.x + sideCard.width - 28, sideCard.y + sideCard.height / 2);
    await completed('tarot');
    assert.match(await text('tarot'), /力量/);
    assert.match(
      await page.locator('#tarot-fan .is-selected img').getAttribute('src'),
      /m11\.webp$/,
    );
    // Numeric lookup follows the selected deck; changing decks preserves input.
    await page.locator('#tarot-query').fill('8');
    await page.locator('#tarot-filter').selectOption('大阿尔卡那');
    await run('tarot');
    assert.match(await text('tarot'), /正义/);
    assert.equal(await page.locator('#tarot-results article').count(), 1);
    await page.locator('#tarot-deck').selectOption('rws');
    await completed('tarot');
    assert.equal(await page.locator('#tarot-query').inputValue(), '8');
    assert.match(await text('tarot'), /力量/);
    await page.locator('#tarot-deck').selectOption('gearberry');
    await completed('tarot');
    assert.match(await text('tarot'), /正义/);
    // Failed card images have a real retry and cannot corrupt the selected version.
    const cardURL = 'https://arg.test' + prefix + 'vendor/reference/tarot-gearberry/m21.webp';
    await ctx.route(cardURL, (r) => r.fulfill({ status: 503, body: 'Unavailable' }));
    await page.locator('#tarot-card').selectOption('21');
    await completed('tarot');
    await page.waitForSelector('#tarot-fan .is-selected .ref-tarot-image-error');
    await ctx.unroute(cardURL);
    await page.locator('#tarot-fan .is-selected').click();
    await completed('tarot');
    await page.waitForFunction(
      () => document.querySelector('#tarot-fan .is-selected img')?.naturalWidth === 848,
    );
    assert.equal(await page.locator('#tarot-fan .is-selected .ref-tarot-image-error').count(), 0);
    await page.locator('#tarot-suit').selectOption('圣杯');
    await completed('tarot');
    assert.equal(await page.locator('#tarot-card option').count(), 14);
    assert.match(await text('tarot'), /圣杯首牌/);
    await page.locator('#tarot-card').selectOption({ label: '圣杯国王' });
    await completed('tarot');
    assert.match(
      await page.locator('#tarot-fan .is-selected img').getAttribute('src'),
      /c14\.webp$/,
    );
    assert.equal(
      await page.getByRole('button', { name: '下一张', exact: true }).isDisabled(),
      true,
    );
    await page.locator('#tarot-query').fill('Queen of Swords');
    await page.locator('#tarot-filter').selectOption('');
    await run('tarot');
    assert.equal(await page.locator('#tarot-suit').inputValue(), '宝剑');
    assert.match(
      await page.locator('#tarot-fan .is-selected img').getAttribute('src'),
      /s13\.webp$/,
    );
    // Decode all 156 local images from both decks at their real native sizes.
    assert.equal(
      await page.evaluate(async () => {
        const cards = await fetch('./vendor/reference/tarot.json').then((r) => r.json()),
          { tarotCardArt } = await import('./reference/tarot-art.js');
        let decoded = 0;
        for (const deck of ['gearberry', 'rws'])
          for (let i = 0; i < cards.length; i += 8)
            await Promise.all(
              cards.slice(i, i + 8).map(async (c) => {
                const art = tarotCardArt(c, deck),
                  image = await createImageBitmap(
                    await fetch('./vendor/reference/' + art.file).then((r) => r.blob()),
                  );
                if (image.width !== art.width || image.height !== art.height) throw Error(art.file);
                image.close();
                decoded++;
              }),
            );
        return decoded;
      }),
      156,
    );
    trace('tarot versions and images complete');
    await ready('colors');
    for (const [query, hex] of [
      ['#123456', '#123456'],
      ['红色', '#FF0000'],
      ['Bee', '#F1BA55'],
      ['#Bee', '#BBEEEE'],
    ]) {
      await page.locator('#colors-query').fill(query);
      await run('colors');
      assert.equal(await page.locator('#colors-hex').inputValue(), hex);
      if (query === 'Bee')
        assert.equal(
          await page.locator('#colors-results article').first().getAttribute('data-record'),
          'Bee',
        );
      await page.getByRole('button', { name: '查找相近色名', exact: true }).click();
      await completed('colors');
      assert.equal(await page.locator('#colors-query').inputValue(), hex);
    }
    await page.locator('#colors-hex').fill('#ff0000');
    await page.getByRole('button', { name: '查找相近色名', exact: true }).click();
    await completed('colors');
    assert.match(
      await page.locator('#colors-browser .ref-color-values').textContent(),
      /100%, 50%/,
    );
    assert.match(await page.locator('#colors-results article').first().textContent(), /0\.000/);
    const wheel = page.locator('#colors-wheel');
    await wheel.scrollIntoViewIfNeeded();
    let wheelBox = await wheel.boundingBox();
    await page.mouse.move(wheelBox.x + wheelBox.width * 0.75, wheelBox.y + wheelBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(wheelBox.x + wheelBox.width / 2, wheelBox.y + wheelBox.height * 0.75, {
      steps: 5,
    });
    assert.equal(await page.locator('#colors-results article').count(), 0);
    const freeColor = await page.locator('#colors-hex').inputValue();
    assert.notEqual(freeColor, '#FF0000');
    assert.equal(await page.locator('#colors-query').inputValue(), freeColor);
    await page.mouse.up();
    await completed('colors');
    assert.ok((await page.locator('#colors-results article').count()) > 0);
    await wheel.focus();
    await page.keyboard.press('Home');
    await completed('colors');
    assert.equal(await page.locator('#colors-hex').inputValue(), '#FFFFFF');
    await page.locator('#colors-v').focus();
    await page.keyboard.press('Home');
    await completed('colors');
    assert.equal(await page.locator('#colors-hex').inputValue(), '#000000');
    await page.keyboard.press('End');
    await completed('colors');
    assert.equal(await page.locator('#colors-hex').inputValue(), '#FFFFFF');
    await page.locator('#colors-hex').fill('');
    await page.locator('#colors-hex').pressSequentially('#123abc');
    assert.equal(await page.locator('#colors-hex').inputValue(), '#123abc');
    await page.getByRole('button', { name: '查找相近色名', exact: true }).click();
    await completed('colors');
    assert.match(await page.locator('.ref-color-values').textContent(), /18, 58, 188/);
    await page.locator('#colors-hex').fill('#12zzzz');
    assert.equal(await page.locator('#colors-results article').count(), 0);
    await page.getByRole('button', { name: '查找相近色名', exact: true }).click();
    assert.equal(await page.locator('#colors-hex').getAttribute('aria-invalid'), 'true');
    assert.match(await page.locator('#colors-hex-error').textContent(), /格式/);
    await page.locator('#colors-query').fill('#f00');
    assert.equal(await page.locator('#colors-hex').inputValue(), '#FF0000');
    await run('colors');
    await ready('geology');
    await page.locator('#geology-browser [data-choice="Phanerozoic"]').click();
    await completed('geology');
    await page.locator('#geology-browser [data-choice="Mesozoic"]').click();
    await completed('geology');
    await page.locator('#geology-browser [data-choice="Jurassic"]').click();
    await completed('geology');
    assert.equal(await page.locator('#geology-results article').count(), 1);
    assert.match(
      await page.locator('#geology-browser .ref-visual-detail').textContent(),
      /Jurassic/,
    );
    assert.equal(await page.locator('#geology-browser .ref-geologic-band').count(), 3);
    await page.getByRole('button', { name: '全部年代', exact: true }).click();
    assert.equal(await page.locator('#geology-browser .ref-geologic-band').count(), 2);
    // Real touch dragging and swiping keep the compact controls in view.
    await page.setViewportSize({ width: 390, height: 844 });
    const mobileCDP = await ctx.newCDPSession(page);
    const finger = async (type, x, y) =>
      mobileCDP.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1, radiusX: 3, radiusY: 3, force: 1 }],
      });
    await ready('colors');
    await page.locator('#colors-wheel').scrollIntoViewIfNeeded();
    wheelBox = await wheel.boundingBox();
    await finger('touchStart', wheelBox.x + wheelBox.width * 0.8, wheelBox.y + wheelBox.height / 2);
    await finger('touchMove', wheelBox.x + wheelBox.width / 2, wheelBox.y + wheelBox.height * 0.8);
    await finger('touchEnd');
    await completed('colors');
    assert.ok(
      Number(await page.locator('#colors-h').inputValue()) > 85 &&
        Number(await page.locator('#colors-h').inputValue()) < 95,
    );
    assert.equal(
      await page.locator('#colors-query').inputValue(),
      await page.locator('#colors-hex').inputValue(),
    );
    await ready('tarot');
    await page.locator('#tarot-suit').selectOption('大阿尔卡那');
    await completed('tarot');
    await page.locator('#tarot-card').selectOption('11');
    await completed('tarot');
    const fan = page.locator('#tarot-fan');
    await fan.scrollIntoViewIfNeeded();
    const fanBox = await fan.boundingBox(),
      deckScroll = await page.evaluate(() => scrollY);
    await finger('touchStart', fanBox.x + fanBox.width * 0.7, fanBox.y + fanBox.height / 2);
    await finger('touchMove', fanBox.x + fanBox.width * 0.45, fanBox.y + fanBox.height / 2);
    await finger('touchMove', fanBox.x + fanBox.width * 0.3, fanBox.y + fanBox.height / 2);
    await finger('touchEnd');
    await completed('tarot');
    assert.equal(await page.locator('#tarot-card').inputValue(), '9');
    assert.match(await text('tarot'), /隐者/);
    assert.ok(
      Math.abs((await page.evaluate(() => scrollY)) - deckScroll) < 3,
      'Swiping must not jump to the details',
    );
    const secondFanBox = await fan.boundingBox();
    await finger(
      'touchStart',
      secondFanBox.x + secondFanBox.width * 0.3,
      secondFanBox.y + secondFanBox.height / 2,
    );
    await finger(
      'touchMove',
      secondFanBox.x + secondFanBox.width * 0.7,
      secondFanBox.y + secondFanBox.height / 2,
    );
    await finger('touchEnd');
    await completed('tarot');
    assert.equal(await page.locator('#tarot-card').inputValue(), '11');
    await page.locator('#tarot-deck').selectOption('rws');
    await completed('tarot');
    assert.match(await text('tarot'), /正义/);
    assert.match(await text('tarot'), /牌面编号11/);
    await page.locator('#tarot-deck').selectOption('gearberry');
    await completed('tarot');
    assert.match(await text('tarot'), /牌面编号8/);
    await mobileCDP.detach();
    // Existing mobile details scrolling is retained for other graphical browsers.
    await ready('unicode');
    await page.locator('#unicode-browser .ref-character-choice').first().click();
    await completed('unicode');
    await page.waitForFunction(() => {
      const y = document
        .querySelector('#unicode-browser .ref-visual-detail')
        .getBoundingClientRect().top;
      return y >= 64 && y < 160;
    });
    await page.getByRole('button', { name: '返回图形', exact: true }).click();
    await page.waitForFunction(() => {
      const y = document.querySelector('#unicode-browser').getBoundingClientRect().top;
      return y >= 64 && y < 160;
    });
    await page.getByRole('button', { name: '收起图形', exact: true }).click();
    assert.equal(await page.locator('#unicode-visual-body').isVisible(), false);
    await page.getByRole('button', { name: '展开图形', exact: true }).click();
    assert.equal(await page.locator('#unicode-visual-body').isVisible(), true);
    await page.setViewportSize({ width: 1440, height: 950 });
    // All new routes and science routes receive their own icon, not the grid fallback.
    const icons = await page.evaluate(async () => {
      const { uiIcon } = await import('./workbench-shell.js');
      const ids = [
        'countries',
        'airports',
        'ports',
        'unicode',
        'iching',
        'tarot',
        'colors',
        'geology',
        'astronomy',
        'chemistry',
        'sequence',
        'calendar',
      ];
      const fallback = uiIcon('grid').firstChild.getAttribute('d');
      return ids.map((id) => ({ id, path: uiIcon(id).firstChild.getAttribute('d'), fallback }));
    });
    assert.ok(icons.every((i) => i.path !== i.fallback));
    assert.equal(new Set(icons.map((i) => i.path)).size, 12);
    const ids = [
      'countries',
      'airports',
      'ports',
      'unicode',
      'iching',
      'tarot',
      'colors',
      'geology',
    ];
    await mkdir(resolve(tmpdir(), 'arg-reference-shots'), { recursive: true });
    trace('visual and touch actions complete');
    for (const width of [320, 390, 768, 1440, 1920]) {
      await page.setViewportSize({ width, height: 950 });
      for (const id of ids) {
        await go(id);
        assert.equal(await page.locator('#panel-' + id + ' .tool-help-button').count(), 1);
        assert.equal(
          await page
            .locator('#panel-' + id + ' .tool-provenance')
            .evaluate((n) => n === n.parentElement.lastElementChild),
          true,
        );
        assert.ok(
          await page.evaluate((w) => document.documentElement.scrollWidth <= w + 1, width),
          id + ' overflow ' + width,
        );
        if (width === 390 || width === 1440)
          await page.screenshot({
            path: resolve(tmpdir(), 'arg-reference-shots', `${scenario}-${id}-${width}.png`),
          });
      }
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
    for (const id of ids) {
      await go(id);
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= 391),
        id + ' text zoom',
      );
    }
    if (scenario !== 'native') assert.ok((await page.evaluate(() => window.__blobCount)) > 15);
    // A failed optional browser must leave the original query usable and be retryable.
    const worldURL = 'https://arg.test' + prefix + 'vendor/reference/world.json';
    await go('countries');
    await ctx.route(worldURL, (r) => r.fulfill({ status: 503, body: 'Unavailable' }));
    await page.reload();
    await page.waitForFunction(() => document.documentElement.dataset.startupState === 'ready');
    await page.waitForFunction(() =>
      document.querySelector('#countries-browser')?.textContent.includes('浏览资料载入失败'),
    );
    await page.locator('#countries-query').fill('中国');
    await run('countries');
    assert.match(await text('countries'), /CNY/);
    await ctx.unroute(worldURL);
    await page.getByRole('button', { name: '重新载入', exact: true }).click();
    await page.waitForSelector('#countries-browser[data-ready="true"]');
    assert.equal(ctx.pages().length, 1);
    assert.deepEqual({ errors, missing, external }, { errors: [], missing: [], external: [] });
    console.log(
      scenario +
        ' PASS: eight real datasets, filters/pagination/Unicode/hexagrams/color distances, retired sample tasks rejected by the actual Worker, all eight interactive browsers and distinct menu icons, 156 card images across both decks, preserved input and accurate version-specific numeric queries/rank mapping/thumbnails/image retry, dropdown/fan/keyboard/touch selection, continuous HSV wheel/HEX/invalid input/mobile dragging, map touch/pinch, failure retry/cancel, mobile layouts, no external requests.',
    );
    await ctx.close();
  }
} finally {
  await browser.close();
}
