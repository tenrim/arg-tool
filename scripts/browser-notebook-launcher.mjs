import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { createDevServer, closeDevServer } from './server.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const screenshots = await mkdtemp(join(tmpdir(), 'arg-notebook-launcher-'));
const server = createDevServer({
  env: {},
  feedbackStarter: async () => ({ state: 'unconfigured', close: async () => {} }),
  onlineQueryFactory: () => ({
    handle() {
      return false;
    },
    close() {},
  }),
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROMIUM_PATH || undefined,
  }),
  checks = [];
try {
  for (const width of process.env.LAUNCHER_WIDTH
    ? [Number(process.env.LAUNCHER_WIDTH)]
    : [1440, 800, 320]) {
    const context = await browser.newContext({
        viewport: { width, height: 900 },
        isMobile: width === 320,
        hasTouch: width === 320,
        reducedMotion: width === 1440 ? 'no-preference' : 'reduce',
      }),
      page = await context.newPage(),
      errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(base + '/#byte-codecs?task=native%3Abyte-codecs');
    await page.waitForFunction(() => document.documentElement.dataset.startupState === 'ready');
    const launcher = page.locator('#notebook-launcher'),
      input = page.locator('#byte-codecs-input');
    await input.waitFor({ state: 'visible' });
    await launcher.waitFor({ state: 'visible' });
    assert.equal(await page.locator('#workbench-sidebar [data-route=notebook]').count(), 0);
    assert.equal(await page.locator('[data-ui=floating-actions]').count(), 1);
    const placed = await launcher.boundingBox();
    assert(placed.width >= 44 && placed.height >= 44);
    const narrow = width <= 600;
    assert(placed.x >= 0 && placed.x + placed.width <= width - (narrow ? 12 : 16));
    assert(placed.y + placed.height <= 900 - (narrow ? 8 : 16));
    if (width === 320) {
      for (const phone of [320, 390, 600]) {
        await page.setViewportSize({ width: phone, height: 530 });
        const point = await page.evaluate(async () => {
          const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
          window.scrollTo({ top: 0, behavior: 'instant' });
          await frame();
          await frame();
          const bar = document.querySelector('[data-ui=floating-actions]'),
            rect = bar.getBoundingClientRect(),
            y = rect.top + rect.height / 2;
          const field = [...document.querySelectorAll('#panel-byte-codecs textarea')].find(
            (node) => {
              const box = node.getBoundingClientRect();
              return box.left < 100 && box.top + box.height / 2 >= y && !node.disabled;
            },
          );
          const box = field.getBoundingClientRect(),
            x = box.left + 20;
          window.scrollBy({ top: box.top + box.height / 2 - y, behavior: 'instant' });
          await frame();
          await frame();
          const stack = document.elementsFromPoint(x, y);
          return { x, y, covered: stack.includes(field), shielded: stack[0] === bar };
        });
        assert(point.covered, phone + 'px: a real editor is behind the blank part of the bar');
        await page.touchscreen.tap(point.x, point.y);
        assert(point.shielded, phone + 'px: taps land on the opaque bar');
        assert.equal(await page.locator('#panel-byte-codecs textarea:focus').count(), 0);
      }
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    }
    await input.fill('ABC');
    await input.evaluate((node) => node.setSelectionRange(1, 2));
    const keyboard = page.locator('.completion-keyboard-trigger');
    await keyboard.waitFor({ state: 'visible' });
    const keyBox = await keyboard.boundingBox(),
      noteBox = await launcher.boundingBox();
    assert(
      narrow ? keyBox.x + keyBox.width <= noteBox.x - 7 : keyBox.y + keyBox.height <= noteBox.y - 7,
      'floating actions have separate hit targets',
    );
    if (!narrow) {
      const point = {
        x: noteBox.x + noteBox.width / 2,
        y: (keyBox.y + keyBox.height + noteBox.y) / 2,
      };
      assert(
        await page.evaluate(
          ({ x, y }) => !document.elementFromPoint(x, y).closest('[data-ui=floating-actions]'),
          point,
        ),
        'the transparent desktop gap remains clickable underneath',
      );
    }
    assert.equal(
      await keyboard.evaluate(
        (node) => node.parentElement === document.querySelector('#notebook-launcher').parentElement,
      ),
      true,
    );
    assert(
      await keyboard.evaluate((node) =>
        Boolean(
          node.compareDocumentPosition(document.querySelector('#notebook-launcher')) &
          Node.DOCUMENT_POSITION_FOLLOWING,
        ),
      ),
      'DOM focus order follows the visible floating stack',
    );
    await keyboard.click();
    await page.locator('dialog[open] .hg-button').first().waitFor();
    if (width === 320) {
      const text = page.locator('#virtual-keyboard-input'),
        board = page.locator('dialog[open] .completion-keyboard');
      await text.fill('MIST');
      await text.press('End');
      const touch = await context.newCDPSession(page);
      await board.evaluate((node) => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
      const pan = async (key, dx) => {
        const box = await board
          .locator('[data-skbtn="' + key + '"]')
          .first()
          .boundingBox();
        const point = (i) => ({
          x: box.x + box.width / 2 + (dx * i) / 10,
          y: box.y + box.height / 2,
        });
        const left = await board.evaluate((node) => node.scrollLeft);
        await touch.send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [point(0)],
        });
        for (let i = 1; i <= 10; i++)
          await touch.send('Input.dispatchTouchEvent', {
            type: 'touchMove',
            touchPoints: [point(i)],
          });
        await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await page.waitForFunction(
          (left) => document.querySelector('dialog[open] .completion-keyboard').scrollLeft !== left,
          left,
        );
        assert.equal(
          await text.inputValue(),
          'MIST',
          'scrolling over ' + key + ' must not edit text',
        );
      };
      await pan('e', -56);
      await board.evaluate((node) => {
        node.scrollLeft = node.scrollWidth;
      });
      await pan('{bksp}', 55);
      await touch.detach();
      await board.locator('[data-skbtn="e"]').first().tap();
      assert.equal(await text.inputValue(), 'MISTe');
      await board.locator('[data-skbtn="{bksp}"]').first().tap();
      assert.equal(await text.inputValue(), 'MIST');
    }
    await page.locator('#virtual-keyboard-input').fill('字');
    await page.getByRole('button', { name: '插入所选输入框', exact: true }).click();
    assert.equal(await input.inputValue(), 'A字C');
    const hash = await page.evaluate(() => location.hash);
    await page.evaluate(() => {
      window.launcherInput = document.querySelector('#byte-codecs-input');
      window.launcherPanelEvents = 0;
      document.addEventListener('arg:panelchange', () => window.launcherPanelEvents++);
    });
    await launcher.focus();
    await page.keyboard.press('Enter');
    await page.locator('.ui-dock:not([hidden])').waitFor();
    assert.equal(await page.evaluate(() => location.hash), hash);
    assert.equal(await page.evaluate(() => window.launcherPanelEvents), 0);
    assert(await input.evaluate((node) => node === window.launcherInput));
    assert.equal(await input.inputValue(), 'A字C');
    if (width !== 1440) assert(await page.locator('.ui-dock-sheet').evaluate((n) => n.open));
    await page.locator('#notebook-new').click();
    await page.locator('#notebook-title').fill('悬浮入口测试');
    await page.waitForFunction(
      () => document.querySelector('#notebook-status')?.textContent === '已保存到本机',
    );
    assert.equal(await page.locator('#notebook-editor').count(), 1);
    if (width !== 1440) {
      const editor = page.locator('#notebook-editor .vditor-ir [contenteditable=true]');
      await editor.fill('MIST');
      await editor.press('End');
      for (const height of [899, 480, 900]) {
        await page.setViewportSize({ width, height });
        await page.evaluate(
          () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
        );
        assert(
          await editor.evaluate(
            (el) => el === document.activeElement && el.contains(getSelection().anchorNode),
          ),
        );
        await page.keyboard.type('42');
      }
      assert.equal((await editor.textContent()).trim(), 'MIST424242');
    }
    await page.evaluate(() => (window.launcherEditor = document.querySelector('#notebook-editor')));
    await page.getByRole('button', { name: '关闭笔记本侧栏', exact: true }).click();
    await page.locator('.ui-dock').waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => document.activeElement.id), 'notebook-launcher');
    await launcher.click();
    await page.locator('.ui-dock:not([hidden])').waitFor();
    assert(
      await page.locator('#notebook-editor').evaluate((node) => node === window.launcherEditor),
    );
    assert.equal(await page.locator('#notebook-title').inputValue(), '悬浮入口测试');
    await page.waitForFunction(() => {
      const pane = document.querySelector('.ui-dock:not([hidden])');
      const bounds = pane?.getBoundingClientRect();
      return (
        bounds &&
        bounds.left >= 0 &&
        bounds.right <= innerWidth + 1 &&
        pane.getAnimations().every((animation) => animation.playState === 'finished')
      );
    });
    assert(await page.getByRole('button', { name: '关闭笔记本侧栏', exact: true }).isVisible());
    assert(await page.locator('#notebook-editor .vditor-toolbar').evaluate((node) => node.hidden));
    await page.getByRole('button', { name: '格式工具', exact: true }).click();
    assert.equal(
      await page.locator('#notebook-editor .vditor-toolbar').evaluate((node) => node.hidden),
      false,
    );
    await page.getByRole('button', { name: '格式工具', exact: true }).click();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const scrolled = await launcher.boundingBox();
    assert(
      Math.abs(scrolled.y + scrolled.height - (noteBox.y + noteBox.height)) <= 1,
      'launcher stays anchored while scrolling',
    );
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.screenshot({ path: join(screenshots, width + '.png') });
    assert.deepEqual(errors, []);
    checks.push({
      width,
      checks: [
        'single floating stack',
        'no sidebar duplicate',
        'keyboard bridge and no overlap',
        'keyboard opening',
        'existing notebook/editor/save retained',
        'fixed position and no overflow',
      ],
    });
    await context.close();
  }
  console.log(JSON.stringify({ checks, screenshots }, null, 2));
} finally {
  await browser.close();
  await closeDevServer(server);
}
