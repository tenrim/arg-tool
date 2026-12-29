import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { createDevServer, closeDevServer } from './server.mjs';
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
    handle() {
      return false;
    },
    close() {},
  }),
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = 'http://127.0.0.1:' + server.address().port,
  output = process.env.STARTUP_ARTIFACTS || 'outputs/startup-20261025';
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--no-sandbox'],
});
const checks = [],
  errors = [];
const ready = (page) =>
  page.waitForFunction(
    () =>
      document.documentElement.dataset.startupState === 'ready' &&
      !document.getElementById('app-startup'),
  );
async function waitingScreen({ width = 1280, reduced = false, storedReduce = false } = {}) {
  const context = await browser.newContext({
    viewport: { width, height: 900 },
    reducedMotion: reduced ? 'reduce' : 'no-preference',
  });
  if (storedReduce)
    await context.addInitScript(() =>
      localStorage.setItem('arg.ui.preferences.v1', JSON.stringify({ motion: 'reduce' })),
    );
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  let release;
  const gate = new Promise((r) => (release = r));
  const heavyRequests = [];
  page.on('request', (request) => {
    if (
      /\/(?:opencc-js\/full|round2\/(?:geo|tonal-full)|cldr\/names|cubing\/puzzles\/index)\.js$/.test(
        new URL(request.url()).pathname,
      )
    )
      heavyRequests.push(request.url());
  });
  await page.route('**/{app.js,components.css}', async (route) => {
    await gate;
    await route.continue();
  });
  await page.goto(origin + '/index.html#home', { waitUntil: 'commit' });
  await page.waitForSelector('#app-startup[data-animate=true]');
  assert.equal(await page.locator('#startup-message').innerText(), '正在准备工具…');
  assert.equal(await page.locator('#main').count(), 0, 'app is still blocked');
  assert(
    await page.locator('#app-startup').evaluate((node) => {
      const style = getComputedStyle(node);
      return (
        style.position === 'fixed' && style.contain === 'strict' && style.isolation === 'isolate'
      );
    }),
    'the standalone loader paints even with workspace CSS blocked',
  );
  await page.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length);
  const state = await page.evaluate(() => ({
    animations: document
      .querySelector('#app-startup .startup-symbol')
      .getAnimations({ subtree: true }).length,
    overflow: document.documentElement.scrollWidth > innerWidth,
    paint: performance.getEntriesByType('paint').map((e) => ({ name: e.name, time: e.startTime })),
  }));
  assert(!state.overflow);
  assert.equal(
    state.animations,
    reduced || storedReduce ? 0 : 3,
    'loading respects system and stored motion settings',
  );
  await page.evaluate(() => {
    const startup = document.getElementById('app-startup'),
      symbol = startup.querySelector('.startup-symbol');
    const animations = symbol.getAnimations({ subtree: true });
    const probe = (window.startupMotionProbe = { moves: 0, continuity: null });
    const observer = new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.removedNodes)
          if (node === startup && startup.isConnected) probe.moves++;
      if (document.getElementById('main') && startup.isConnected) {
        probe.continuity = animations.every((animation) =>
          symbol.getAnimations({ subtree: true }).includes(animation),
        );
        observer.disconnect();
      }
    });
    observer.observe(document.body, { childList: true });
  });
  await page.screenshot({
    path: output + '/loading-' + width + (reduced || storedReduce ? '-reduced' : '') + '.png',
  });
  release();
  await ready(page);
  await page.waitForSelector('#panel-home:not([hidden])');
  assert.deepEqual(heavyRequests, [], 'unrelated engines stay off the home route');
  assert.equal(await page.locator('[data-startup-inert]').count(), 0);
  assert.equal(await page.locator('.layout').evaluate((n) => n.inert), false);
  const continuity = await page.evaluate(() => window.startupMotionProbe);
  assert.equal(continuity.moves, 0, 'shell creation never disconnects the playing loader');
  assert.equal(
    continuity.continuity,
    true,
    'loader keeps its original Animation objects and phase',
  );
  if (!reduced && !storedReduce) {
    await page.waitForFunction(() =>
      [...document.querySelectorAll('#panel-home [data-animate-ui=effect]')].some(
        (node) => Number(node.style.opacity) > 0 && Number(node.style.opacity) < 1,
      ),
    );
    assert.equal(
      await page.locator('#panel-home').evaluate((node) => node.style.opacity),
      '',
      'initial entrance animates actual visible surfaces instead of an inert page fallback',
    );
  }
  checks.push({ loaderAnimationContinuity: continuity });
  checks.push({ width, reduced, storedReduce, loadingBeforeApp: true, ...state });
  if (width === 1280 && !reduced && !storedReduce) {
    const preparation = await page.evaluate(async () => {
      const ui = await import('/ui/index.js');
      const frame = () =>
        new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const input = ui.Input({ type: 'checkbox' }),
        field = ui.Field({ label: '按需初始化', control: input });
      const panel = ui.ToolPanel({ hidden: true, children: [field] });
      document.getElementById('main').append(panel);
      await frame();
      const deferred = !input.dataset.animateUi && !field.querySelector('.ui-check-indicator');
      input.checked = true;
      input.indeterminate = true;
      panel.hidden = false;
      await frame();
      const revealed =
        input.dataset.animateUi === 'checkbox' &&
        input.checked &&
        input.indeterminate &&
        !!field.querySelector('.ui-check-indicator svg');
      input.indeterminate = false;
      input.click();
      await frame();
      const toggled = !input.checked && !!field.querySelector('.ui-check-indicator');
      panel.hidden = true;
      input.checked = true;
      panel.hidden = false;
      await frame();
      const retained = input.checked && field.querySelectorAll('.ui-check-indicator').length === 1;
      panel.remove();
      await frame();
      const cleaned = !input.dataset.animateUi && !field.querySelector('.ui-check-indicator');
      const visibilityDescriptor = Object.getOwnPropertyDescriptor(document, 'hidden');
      let settled = false;
      const pending = ui.prepareInitialPresence().then(() => {
        settled = true;
      });
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
      const backgroundImmediate = settled;
      await pending;
      await ui.prepareInitialPresence();
      if (visibilityDescriptor) Object.defineProperty(document, 'hidden', visibilityDescriptor);
      else delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
      const measured = [];
      for (const region of new Set(
        [...document.querySelectorAll('.workspace-outline button')].map((button) => button._region),
      )) {
        const original = region.getClientRects;
        region.getClientRects = function () {
          measured.push(this);
          return original.call(this);
        };
        region._restoreRects = () => {
          delete region.getClientRects;
          delete region._restoreRects;
        };
      }
      for (let i = 0; i < 2; i++)
        document.dispatchEvent(
          new CustomEvent('arg:panelchange', {
            detail: { name: 'home', group: '', capabilityId: null, topicKind: null },
          }),
        );
      await frame();
      const hiddenMeasurements = measured.filter((region) =>
        region.closest('.panel[hidden]'),
      ).length;
      for (const region of new Set(
        [...document.querySelectorAll('.workspace-outline button')].map((button) => button._region),
      ))
        region._restoreRects();
      return {
        deferred,
        revealed,
        toggled,
        retained,
        cleaned,
        backgroundImmediate,
        hiddenMeasurements,
      };
    });
    for (const key of [
      'deferred',
      'revealed',
      'toggled',
      'retained',
      'cleaned',
      'backgroundImmediate',
    ])
      assert(preparation[key], key + ' visual lifecycle');
    assert.equal(
      preparation.hiddenMeasurements,
      0,
      'outline synchronization never measures hidden workspaces',
    );
    checks.push(preparation);
    await page.goto(origin + '/index.html#classical-nihilist?task=native%3Aclassical-nihilist');
    await ready(page);
    await page.waitForSelector('#panel-classical-nihilist:not([hidden])');
    const input = page.locator('#panel-classical-nihilist textarea').first();
    await input.fill('保留当前输入');
    assert.equal(await input.inputValue(), '保留当前输入');
    checks.push('warm deep link activates real workspace and input is usable');
  }
  await context.close();
}
async function measureColdHome() {
  const samples = [];
  for (let i = 0; i < 5; i++) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    try {
      const page = await context.newPage();
      await page.addInitScript(() => {
        const tasks = [];
        const observer = new PerformanceObserver((list) => tasks.push(...list.getEntries()));
        observer.observe({ type: 'longtask', buffered: true });
        window.startupSample = () => {
          const ready = performance.getEntriesByName('arg:startup-ready')[0].startTime;
          const durations = tasks
            .concat(observer.takeRecords())
            .filter((task) => task.startTime < ready)
            .map((task) => task.duration);
          observer.disconnect();
          return {
            ready: Math.round(ready),
            firstPaint: performance.getEntriesByName('first-contentful-paint')[0]?.startTime,
            longest: Math.max(0, ...durations),
            longTasks: durations,
          };
        };
      });
      await page.goto(origin + '/index.html#home', { waitUntil: 'commit' });
      await ready(page);
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      );
      samples.push(await page.evaluate(() => window.startupSample()));
    } finally {
      await context.close();
    }
  }
  console.log(JSON.stringify(samples));
}
async function runChecks() {
  await waitingScreen();
  await waitingScreen({ width: 375 });
  await waitingScreen({ reduced: true });
  await waitingScreen({ storedReduce: true });
  const context = await browser.newContext(),
    page = await context.newPage();
  let fail = true;
  await page.route('**/app.js', (route) => (fail ? route.abort('failed') : route.continue()));
  await page.goto(origin + '/index.html#classical-nihilist?task=native%3Aclassical-nihilist', {
    waitUntil: 'commit',
  });
  await page.waitForSelector('#app-startup[data-state=error]');
  assert.match(await page.locator('#startup-message').innerText(), /未能加载/);
  assert(await page.locator('#startup-retry').isVisible());
  assert.equal(await page.locator('#app-startup').getAttribute('aria-busy'), 'false');
  fail = false;
  await page.locator('#startup-retry').click();
  await ready(page);
  await page.waitForSelector('#panel-classical-nihilist:not([hidden])');
  checks.push('failed application import shows error; retry preserves deep link and recovers');
  await page.route('**/ui/components.css', (route) => route.abort('failed'));
  await page.reload({ waitUntil: 'commit' });
  await page.waitForSelector('#app-startup[data-state=error]');
  // Mounting may still be finishing after a stylesheet failed.
  await page.evaluate(async () => (await import('/app.js')).startupReady);
  assert.match(await page.locator('#startup-message').innerText(), /未能加载/);
  await page.unroute('**/ui/components.css');
  await page.locator('#startup-retry').click();
  await ready(page);
  await page.waitForSelector('#panel-classical-nihilist:not([hidden])');
  checks.push('workspace stylesheet failure retains error and retry restores the route');
  await context.close();
  for (const missing of [
    ['startup-guard.js', 'app.js'],
    ['startup-guard.js', 'startup.js'],
    ['ui-theme.css'],
  ]) {
    const fresh = await browser.newContext({ viewport: { width: 1290, height: 880 } });
    let retryPage = await fresh.newPage();
    const route = '#byte-codecs?task=native%3Abyte-codecs';
    const blocked = (url) => missing.includes(url.pathname.slice(1));
    await fresh.route(blocked, (request) => request.abort('internetdisconnected'));
    await retryPage.goto(origin + '/index.html' + route);
    // With both scripts missing the only possible fallback is the HTML itself.
    if (!missing.includes('startup.js'))
      await retryPage.waitForSelector('#app-startup[data-state=error]');
    assert.match(await retryPage.locator('body').innerText(), /请检查网络/);
    assert(await retryPage.locator('#startup-retry').isVisible());
    assert.equal(await retryPage.locator('#byte-codecs-input:visible').count(), 0);
    const retry = async () => {
      const button = retryPage.locator('#startup-retry');
      if (missing.includes('startup.js')) {
        assert.match(await button.innerText(), /新标签页/);
        const opened = fresh.waitForEvent('page');
        await button.click();
        retryPage = await opened;
        await retryPage.waitForLoadState('load');
        assert.equal(await retryPage.evaluate(() => window.opener === null), true);
      } else {
        assert.equal(await button.innerText(), '重新加载');
        const loaded = retryPage.waitForEvent('load');
        await button.click();
        await loaded;
        assert.equal(fresh.pages().length, 1);
      }
      assert.equal(new URL(retryPage.url()).hash, route);
    };
    // The first retry may still be offline. Repeating a GET may otherwise
    // change just the fragment and never request the missing scripts again.
    await retry();
    assert(await retryPage.locator('#startup-retry').isVisible());
    await fresh.unroute(blocked);
    await retry();
    await ready(retryPage);
    assert.equal(new URL(retryPage.url()).hash, route);
    const input = retryPage.locator('#byte-codecs-input');
    await input.scrollIntoViewIfNeeded();
    const box = await input.boundingBox();
    await retryPage.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await retryPage.keyboard.type('abc');
    assert.equal(await input.inputValue(), 'abc');
    checks.push(missing.join(' + ') + ' failure preserves a usable deep link and input');
    await fresh.close();
  }
  const nojs = await browser.newContext({ javaScriptEnabled: false }),
    staticPage = await nojs.newPage();
  await staticPage.goto(origin + '/');
  assert(!(await staticPage.locator('#app-startup').isVisible()));
  assert.match(await staticPage.locator('body').innerText(), /请启用 JavaScript/);
  checks.push('disabled JavaScript shows explanation instead of endless loading');
  await nojs.close();
  assert.deepEqual(errors, []);
  await writeFile(output + '/checks.json', JSON.stringify({ checks, errors }, null, 2));
  console.log(JSON.stringify({ checks, errors }, null, 2));
}
try {
  if (process.argv.includes('--measure')) await measureColdHome();
  else await runChecks();
} finally {
  await browser.close();
  await closeDevServer(server);
}
