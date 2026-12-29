import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import assert from 'node:assert/strict';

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
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
};
try {
  for (const width of [390, 1440])
    for (const reducedMotion of ['reduce', 'no-preference']) {
      const context = await browser.newContext({
        viewport: { width, height: 950 },
        hasTouch: width < 1100,
        reducedMotion,
      });
      const errors = [],
        missing = [],
        external = [];
      await context.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        if (['blob:', 'data:'].includes(url.protocol)) return route.continue();
        if (url.hostname !== 'arg.test') {
          external.push(url.href);
          return route.abort();
        }
        try {
          const path = resolve('public', url.pathname.slice(1) || 'index.html');
          await route.fulfill({
            body: await readFile(path),
            contentType: mime[extname(path)] || 'application/octet-stream',
          });
        } catch {
          missing.push(url.pathname);
          await route.abort();
        }
      });
      const page = await context.newPage();
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto('https://arg.test/#home');
      // The registry may resolve before the time-sliced workbench mounts its
      // sidebar. Check the finished UI as well as the catalogue count.
      await page.waitForFunction(() => document.documentElement.dataset.startupState === 'ready');
      await page.waitForFunction(async () => {
        const { loadRegistry } = await import('./capabilities/registry.js');
        const registry = await loadRegistry();
        return (
          Number(document.querySelector('.rail-badge')?.textContent) ===
          registry.coverage.visibleToolCount
        );
      });
      const openRail = async () => {
        if (width < 1100 && (await page.locator('.workbench-drawer').getAttribute('open')) === null)
          await page.locator('.workbench-menu').click();
      };
      await openRail();
      // A one-tool group is a direct link even when its parent category is folded.
      const pipeline = page.locator('.rail-groups [data-capability="native:cyberchef"]');
      assert.equal(await pipeline.count(), 1);
      const showCategory = async (category) => {
        const toggle = page.locator(
          '.rail-group[data-group="' + category + '"] .rail-category-toggle',
        );
        if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
      };
      await showCategory('other');
      await pipeline.click();
      await page.locator('#panel-cyberchef:not([hidden])').waitFor();
      assert.equal(await page.locator('#panel-browse').isVisible(), false);
      assert.equal(
        new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('task'),
        'native:cyberchef',
      );
      await openRail();
      await page.locator('.rail-groups [data-route="browse/reference"]').click();
      await page.locator('#panel-browse:not([hidden])').waitFor();
      assert.equal(
        new URL(page.url()).hash,
        '#browse/reference',
        'only the category link opens its overview',
      );
      await openRail();
      const encoding = page.locator('[data-rail-expand="encoding"]');
      await showCategory('codec');
      await encoding.focus();
      await page.keyboard.press('Enter');
      assert.equal(await encoding.getAttribute('aria-expanded'), 'true');
      assert.equal(
        new URL(page.url()).hash,
        '#browse/reference',
        'expanding a sidebar group never navigates',
      );
      await page.locator('.rail-groups [data-capability="topic:base-family"]:visible').click();
      await page.waitForFunction(
        () => document.querySelector('#ct-encoding')?.dataset.operation === 'To Base32',
      );
      await page.locator('#ct-encoding .ct-direction').selectOption('To Base64');
      await page.waitForFunction(
        () => document.querySelector('#ct-encoding')?.dataset.operation === 'To Base64',
      );
      await page.locator('#ct-encoding .ct-input').fill('谜题');
      await page.locator('#ct-encoding .ct-run').click();
      await page.waitForFunction(
        () => document.querySelector('#ct-encoding .ct-status')?.textContent.includes('处理完成'),
        null,
        { timeout: 45000 },
      );
      assert.equal(
        await page.locator('#ct-encoding .ct-output').inputValue(),
        Buffer.from('谜题').toString('base64'),
      );
      await openRail();
      assert.equal(
        await page
          .locator('.rail-groups [data-capability="topic:base-family"]')
          .getAttribute('aria-current'),
        'page',
      );
      await page.locator('.rail-directory-button').click();
      await page.locator('.directory-search input').fill('From Base64');
      const inverse = page.locator('.directory-grid [data-capability="topic:base-family"]:visible');
      await inverse.waitFor();
      await inverse.click();
      await page.waitForFunction(
        () => document.querySelector('#ct-encoding')?.dataset.operation === 'From Base64',
      );
      assert.equal(
        await page.locator('#ct-encoding .ct-input').inputValue(),
        '谜题',
        'navigation preserves the source input',
      );
      assert.equal(
        await page.locator('#ct-encoding .ct-output').count(),
        0,
        'direction change removes the stale result',
      );
      if (width < 1100)
        assert.equal(await page.locator('.workbench-drawer').getAttribute('open'), null);
      await openRail();
      await page.evaluate(async () => {
        const { setPreferences } = await import('./preferences.js');
        setPreferences({ searchKnowledge: true });
      });
      await page.locator('.rail-directory-button').click();
      await page.locator('.directory-search input').fill('SM4');
      await page
        .locator('.directory-grid [data-capability="learn:function-pair:SM4%20Encrypt"]:visible')
        .click();
      await page
        .locator('#knowledge-detail [data-knowledge-detail="function-pair:SM4%20Encrypt"]')
        .waitFor();
      assert.equal(
        await page.locator('#panel-browse').isVisible(),
        false,
        'knowledge directory entries open the actual article',
      );
      await openRail();
      assert.equal(
        await page.locator('[data-rail-expand="encoding"]').getAttribute('aria-expanded'),
        'true',
        'search preserves browsing expansion',
      );
      assert.equal(
        await page
          .locator('.rail-groups a[href^="#browse/"]')
          .evaluateAll((nodes) =>
            nodes.every((node) => node.getAttribute('href').split('/').length === 2),
          ),
        true,
        'no sidebar link opens a group overview',
      );
      const collection = await page.evaluate(async () => {
        const section = [...document.querySelectorAll('.rail-collection')].find(
          (n) => n.querySelector('h2')?.textContent === '最近使用',
        );
        const links = [...section.querySelectorAll('a[data-route]')],
          identities = new Map(links.map((n) => [n.dataset.route, n]));
        document.dispatchEvent(new CustomEvent('arg:collectionschange'));
        const stable = [...section.querySelectorAll('a[data-route]')].every(
          (n, i) => n === links[i],
        );
        const { recordTool, getRecentEntries } = await import('/preferences.js');
        const target = links.at(-1).dataset.route,
          selection = getRecentEntries().find((entry) => entry.route === target);
        recordTool(selection.toolRoute, selection);
        const next = [...section.querySelectorAll('a[data-route]')];
        return {
          stable,
          reordered: next[0].dataset.route === target,
          preserved: next.every((n) => n === identities.get(n.dataset.route)),
        };
      });
      assert.deepEqual(
        collection,
        { stable: true, reordered: true, preserved: true },
        'sidebar recents retain real link identity through repeated events and reordered history',
      );
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      assert.deepEqual({ errors, missing, external }, { errors: [], missing: [], external: [] });
      await context.close();
      console.log(
        `PASS sidebar ${width}/${reducedMotion}: direct native/engine/article routes, category overview, keyboard, direction and preserved input.`,
      );
    }
} finally {
  await browser.close();
}
