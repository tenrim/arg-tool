import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, mkdir, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { createDevServer, closeDevServer } from './server.mjs';
import { chooseNativeTask } from './browser-navigation.mjs';
import { PRACTICAL_TASKS } from '../public/practical/catalog.js';
import { TASK_PROJECT_SOURCES } from '../public/project-source-contracts.js';
const { chromium } = createRequire(import.meta.url)('playwright');
const server = createDevServer({
  env: {},
  feedbackStarter: async () => ({
    state: 'unconfigured',
    url: null,
    code: 'TEST',
    close: async () => {},
  }),
  onlineQueryFactory: () => ({
    handle(_req, res) {
      res.writeHead(503);
      res.end();
    },
    close() {},
  }),
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const output =
  process.env.PRACTICAL_ARTIFACTS || (await mkdtemp(resolve(tmpdir(), 'mist-practical-')));
await mkdir(output, { recursive: true });
try {
  for (const [width, motion] of [
    [1440, 'no-preference'],
    [390, 'reduce'],
  ]) {
    const context = await browser.newContext({
        viewport: { width, height: 1000 },
        reducedMotion: motion,
      }),
      page = await context.newPage(),
      errors = [],
      external = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await context.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.origin === origin || ['blob:', 'data:'].includes(url.protocol))
        return route.continue();
      external.push(url.href);
      return route.abort();
    });
    await page.goto(origin + '/index.html#date-shift?task=native%3Adate-shift');
    await page.locator('#panel-date-shift:not([hidden])').waitFor();
    const task = async (id) => {
      await chooseNativeTask(page, 'native:' + id);
    };
    const empty = async (id) => {
      assert.equal(await page.locator('#' + id + '-text').textContent(), '');
      assert.equal(await page.locator('#' + id + '-result [data-ui=empty-state]').count(), 1);
      assert.equal(await page.locator('#' + id + '-copy').isDisabled(), true);
      return '';
    };
    const run = async (id, pattern) => {
      await page.locator('#' + id + '-run').click();
      await page.waitForFunction(
        ({ id, source, flags }) =>
          new RegExp(source, flags).test(document.getElementById(id + '-result').textContent),
        { id, source: pattern.source, flags: pattern.flags },
        { timeout: 60000 },
      );
      return page.locator('#' + id + '-result').textContent();
    };
    await page.locator('#date-shift-date').fill('2024-01-31');
    await page.locator('#date-shift-months').fill('1');
    await page.locator('#date-shift-days').fill('0');
    await page.locator('#date-shift-run').focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() =>
      document.getElementById('date-shift-result').textContent.includes('2024-02-29'),
    );
    await page.evaluate(async () => {
      const { connectNotebook } = await import('./handoff/button.js');
      connectNotebook((request) => {
        window.practicalTicket = request;
        window.practicalSnapshot = request.read();
      });
    });
    await page.locator('#date-shift-record-notebook').click();
    assert.match(await page.evaluate(async () => (await practicalSnapshot).text), /2024-02-29/);
    assert.match(await page.evaluate(() => practicalSnapshot.text), /1 月/);
    await page.locator('#date-shift-days').fill('1');
    assert.equal(await empty('date-shift'), '');
    assert.equal(await page.evaluate(() => practicalTicket.isCurrent()), false);
    assert.equal(await page.locator('#date-shift-status').isVisible(), false);
    await page
      .locator('#date-shift-days')
      .dispatchEvent('keydown', { key: 'Enter', isComposing: true });
    assert.equal(
      await empty('date-shift'),
      '',
      'confirming an IME composition must not submit a calculation',
    );
    await page.locator('#date-shift-date').fill('2024-03-01');
    await page.locator('#date-shift-months').fill('0');
    for (const field of ['days', 'weeks', 'months', 'years']) {
      const input = page.locator('#date-shift-' + field);
      await input.fill('');
      await input.pressSequentially('1e');
      assert.ok(await input.evaluate((n) => n.validity.badInput));
      await page.locator('#date-shift-run').click();
      assert.match(await page.locator('#date-shift-status').innerText(), /请补全/);
      await empty('date-shift');
      await input.fill('0');
    }
    await page.locator('#date-shift-days').fill('-1');
    await run('date-shift', /2024-02-29/);
    const picker = await page.evaluate(async () => {
      const { zonePicker } = await import('./practical/timezone-picker.js');
      const p = zonePicker('review-zone');
      document.body.append(p.node);
      const search = p.node.querySelector('input');
      search.value = '上海';
      search.dispatchEvent(new Event('input', { bubbles: true }));
      const before = p.select.value;
      await p.load([
        {
          id: 'Asia/Shanghai',
          canonical: 'Asia/Shanghai',
          chineseName: '上海',
          countryNames: ['中国'],
          chineseAliases: [],
        },
      ]);
      const after = p.select.value;
      p.node.remove();
      return { before, after };
    });
    assert.deepEqual(
      picker,
      { before: 'Asia/Shanghai', after: 'Asia/Shanghai' },
      'searching before timezone labels finish loading must retain the selected zone',
    );
    await task('date-difference');
    await page.locator('#date-difference-start').fill('2024-02-28');
    await page.locator('#date-difference-end').fill('2024-03-01');
    assert.match(await run('date-difference', /2 天/), /周一至周五/);
    await page.locator('#date-difference-inclusive').check();
    assert.match(await run('date-difference', /3 天/), /含结束当天/);
    await page.locator('#date-difference-start').fill('2026-01-01');
    await page.locator('#date-difference-end').fill('2026-01-31');
    assert.match(await run('date-difference', /31 天（含结束当天/), /0 年 1 月 0 天/);
    await page.locator('#date-difference-end').fill('2026-01-01');
    assert.match(await run('date-difference', /1 天（含结束当天/), /0 年 0 月 1 天/);
    await task('age');
    await page.locator('#age-birth').fill('2000-02-29');
    await page.locator('#age-at').fill('2025-02-28');
    await page.locator('#age-leap').selectOption('mar1');
    assert.match(await run('age', /24 岁/), /2025-03-01/);
    assert.match(await page.locator('#age-result').textContent(), /2000-02-29/);
    assert.match(await page.locator('#age-result').textContent(), /2025-02-28/);
    await task('iso-week');
    await page.locator('#iso-week-date').fill('2021-01-01');
    assert.match(await run('iso-week', /2020-W53-5/), /2020-12-28/);
    await page.locator('#iso-week-mode').selectOption('week');
    await page.locator('#iso-week-year').fill('2021');
    await page.locator('#iso-week-number').fill('53');
    await page.locator('#iso-week-run').click();
    await page.locator('#iso-week-status').filter({ hasText: '没有第 53 周' }).waitFor();
    assert.equal(await empty('iso-week'), '');
    await task('geometry');
    await page.locator('#geometry-shape').selectOption('triangle');
    assert.match(await run('geometry', /6 cm²/), /12 cm/);
    await page.locator('#geometry-a').fill('0.1');
    await page.locator('#geometry-b').fill('0.2');
    await page.locator('#geometry-c').fill('0.3');
    await page.locator('#geometry-run').click();
    await page.locator('#geometry-status').filter({ hasText: '两边之和' }).waitFor();
    assert.equal(await empty('geometry'), '');
    await page.locator('#geometry-a').fill('3');
    await page.locator('#geometry-b').fill('4');
    await page.locator('#geometry-c').fill('7');
    await page.locator('#geometry-run').click();
    await page.locator('#geometry-status').filter({ hasText: '两边之和' }).waitFor();
    assert.equal(await empty('geometry'), '');
    await page.locator('#geometry-shape').selectOption('cylinder');
    assert.match(await run('geometry', /36π/), /42π/);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: resolve(output, 'geometry-' + width + '.png'), fullPage: true });
    await page.locator('#geometry-shape').selectOption('triangle');
    assert.equal(await page.locator('#geometry-c').inputValue(), '7');
    // Synchronous invalidation owns the entire result and rejects the old worker.
    await page.locator('#geometry-c').fill('5');
    await page.evaluate(() => {
      document.getElementById('geometry-run').click();
      const input = document.getElementById('geometry-a');
      input.value = '4';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    assert.equal(await empty('geometry'), '');
    assert.equal(await page.locator('#geometry-copy').isDisabled(), true);
    await task('bmi');
    assert.match(await run('bmi', /22.86/), /kg\/m²/);
    await page.locator('#bmi-height').fill('0');
    await page.locator('#bmi-run').click();
    await page.locator('#bmi-status').filter({ hasText: '大于 0' }).waitFor();
    assert.equal(await empty('bmi'), '');
    await task('geo-distance');
    await page.locator('#geo-distance-lat1').fill('0');
    await page.locator('#geo-distance-lon1').fill('0');
    await page.locator('#geo-distance-lat2').fill('0');
    await page.locator('#geo-distance-lon2').fill('1');
    assert.match(await run('geo-distance', /111.195080/), /终到方位角90.000000°/);
    await page.locator('#geo-distance-swap').click();
    assert.equal(await empty('geo-distance'), '');
    assert.match(await run('geo-distance', /270.000000°/), /球面/);
    await task('chemistry-formula');
    assert.equal(await page.locator('#chemistry-run').textContent(), '计算摩尔质量');
    await page.locator('#chem-input').fill('K4[Fe(CN)6]');
    await page.locator('#chemistry-run').click();
    await page.waitForFunction(
      () => document.getElementById('chemistry-output').textContent.includes('g/mol'),
      null,
      { timeout: 30000 },
    );
    assert.match(await page.locator('#chemistry-output').textContent(), /质量占比/);
    assert.equal(
      await page
        .locator('#panel-chemistry>.tool-provenance a[href="https://github.com/rdkit/rdkit"]')
        .count(),
      0,
    );
    await task('meeting');
    await page.waitForFunction(
      () => document.getElementById('meeting-zone').options.length === 598,
    );
    await page.locator('#meeting-zone').selectOption('America/New_York');
    await page.locator('#meeting-datetime').fill('9999-12-31T23:00:43');
    await run('meeting', /\+010000-01-01 04:00:43Z/);
    await page.locator('#meeting-datetime').fill('2026-03-08T02:30');
    await page.locator('#meeting-run').click();
    await page.locator('#meeting-status').filter({ hasText: '不存在' }).waitFor();
    await page.locator('#meeting-datetime').fill('2026-11-01T01:30');
    await run('meeting', /出现两次/);
    assert.equal(await page.locator('#meeting-copy').isDisabled(), true);
    await page.locator('#meeting-choice').selectOption('later');
    await page.locator('#meeting-datetime').fill('2026-01-15T08:00');
    await run('meeting', /2026-01-15 08:00:00/);
    assert.match(await page.locator('#meeting-result').textContent(), /UTC\+08:00/);
    await page.locator('#meeting-zone').selectOption('Asia/Shanghai');
    await page.locator('#meeting-datetime').fill('2026-01-15T08:00');
    assert.match(await run('meeting', /2026-01-14 19:00:00/), /纽约/);
    await page.locator('#meeting-place-2-zone-search').fill('倫敦');
    assert.ok((await page.locator('#meeting-place-2-zone option').count()) > 1);
    await page.locator('#meeting-place-2-zone').selectOption('Europe/London');
    await page.locator('#meeting-find').check();
    await run('meeting', /共同空档/);
    assert.match(await page.locator('#meeting-result').textContent(), /伦敦/);
    if (width === 1440) {
      const bounds = await page
        .locator('#panel-meeting .practical-layout')
        .evaluate((n) => [...n.children].map((c) => c.getBoundingClientRect().height));
      assert.ok(bounds[1] < bounds[0] - 50, 'meeting results have natural content height');
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: resolve(output, 'meeting-' + width + '.png'), fullPage: true });
    // Leaving rejects an asynchronous plan and does not discard draft places.
    await page.locator('#meeting-run').click();
    await task('date-shift');
    assert.equal(await empty('meeting'), '');
    await task('meeting');
    assert.equal(await page.locator('#meeting-place-2-zone').inputValue(), 'Europe/London');
    await task('countdown');
    await page.waitForFunction(
      () => document.getElementById('countdown-zone').options.length === 598,
    );
    await page.locator('#countdown-zone').selectOption('UTC');
    await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
    await page.locator('#countdown-datetime').fill('2026-01-01T00:01');
    await run('countdown', /距离目标还有/);
    await page.clock.pauseAt(new Date('2026-01-01T00:00:10Z'));
    await page.clock.runFor(2000);
    assert.match(await page.locator('#countdown-result').textContent(), /48 秒/);
    await page.clock.runFor(60000);
    assert.match(await page.locator('#countdown-result').textContent(), /目标已经过去/);
    await page.clock.resume();
    await page.locator('#countdown-action-stop').click();
    assert.equal(await empty('countdown'), '');
    await page.clock.fastForward(5000);
    assert.equal(await empty('countdown'), '');
    await task('date-shift');
    await page.clock.resume();
    for (const meta of PRACTICAL_TASKS) {
      await task(meta.id);
      const panel = page.locator('#panel-' + meta.id),
        urls = TASK_PROJECT_SOURCES['native:' + meta.id].urls,
        footer = panel.locator(':scope>.tool-provenance');
      if (urls.length) {
        assert.equal(await footer.isVisible(), true, meta.id);
        assert.equal(await footer.evaluate((n) => n === n.parentElement.lastElementChild), true);
        assert.deepEqual(
          await footer
            .locator(':scope>ul>li>a:first-child')
            .evaluateAll((a) => a.map((n) => n.href)),
          urls,
        );
      } else assert.equal(await footer.count(), 0, meta.id);
      assert.equal(await panel.locator('h1').count(), 1);
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        meta.id + ' fits viewport',
      );
    }
    await task('geometry');
    await page.setViewportSize({ width: 320, height: 844 });
    await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      '320 px and 200% type fit',
    );
    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
    await context.close();
  }
  // Real existing Worker protocol from a Blob and subdirectory base, plus failure/retry.
  const context = await browser.newContext(),
    page = await context.newPage();
  await context.route(origin + '/toolbox/**', async (route) => {
    const path = new URL(route.request().url()).pathname.slice('/toolbox/'.length),
      ext = path.split('.').at(-1);
    await route.fulfill({
      body: await readFile(resolve('public', path)),
      contentType:
        {
          js: 'text/javascript',
          mjs: 'text/javascript',
          json: 'application/json',
          wasm: 'application/wasm',
        }[ext] || 'application/octet-stream',
    });
  });
  await page.goto(origin + '/index.html#home');
  const protocol = await page.evaluate(async () => {
    const url = new URL('./timezones/worker.js', location),
      code = await fetch(url).then((r) => r.text());
    async function call(base, blob = false) {
      const object = blob
          ? URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
          : null,
        worker = new Worker(object || url);
      try {
        return await new Promise((resolve, reject) => {
          worker.onmessage = (e) => resolve(e.data);
          worker.onerror = (e) => reject(Error(e.message));
          worker.postMessage({
            id: 1,
            type: 'instant',
            resourceBase: base,
            zone: 'America/New_York',
            dateTime: '2026-11-01T01:30',
            choice: 'later',
          });
        });
      } finally {
        worker.terminate();
        if (object) URL.revokeObjectURL(object);
      }
    }
    const normal = await call(new URL('./', location).href),
      blob = await call(new URL('./', location).href, true),
      subdirectory = await call(new URL('./toolbox/', location).href, true),
      bad = await call(new URL('./missing/', location).href),
      retry = await call(new URL('./', location).href);
    return { normal, blob, subdirectory, bad, retry };
  });
  assert.equal(protocol.normal.result.instant, protocol.blob.result.instant);
  assert.equal(protocol.normal.result.instant, protocol.subdirectory.result.instant);
  assert.match(protocol.bad.error, /载入失败/);
  assert.equal(protocol.normal.result.instant, protocol.retry.result.instant);
  await context.close();
  console.log(
    'practical browser: real Qalculate/TZif, dedicated tasks, dates, molar mass, notes, stale workers/timers, offline sources, PC/phone/keyboard/motion passed',
  );
} finally {
  await browser.close();
  await closeDevServer(server);
}
