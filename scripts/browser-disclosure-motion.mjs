import assert from 'node:assert/strict';
import { chromium } from '../test-tools/node_modules/playwright/index.mjs';
import { startBrowserTestSite } from './browser-test-site.mjs';
import { chooseNativeTask } from './browser-navigation.mjs';

const site = await startBrowserTestSite();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(site.base + '/?layout=chronicle#home');
  await page.waitForFunction(() => document.documentElement.dataset.startupState === 'ready');
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const index of [0, 3]) {
      const details = page.locator('#home-help details').nth(index);
      await details.scrollIntoViewIfNeeded();
      const measured = await details.evaluate(async (node) => {
        const frames = [];
        const closedHeight = node.getBoundingClientRect().height;
        const duration = Math.max(
          ...getComputedStyle(node, '::details-content')
            .transitionDuration.split(',')
            .map((s) => parseFloat(s) * 1000),
        );
        const sample = () =>
          new Promise((resolve) => {
            const end = performance.now() + duration + 100;
            const tick = () => {
              frames.push({
                height: node.getBoundingClientRect().height,
                content: parseFloat(getComputedStyle(node, '::details-content').blockSize),
              });
              if (performance.now() < end) requestAnimationFrame(tick);
              else resolve();
            };
            requestAnimationFrame(tick);
          });
        node.querySelector('summary').click();
        await sample();
        const openHeight = node.getBoundingClientRect().height;
        node.querySelector('summary').click();
        await sample();
        return { frames, closedHeight, openHeight, endHeight: node.getBoundingClientRect().height };
      });
      assert.ok(measured.openHeight > measured.closedHeight + 20, 'Real content expands');
      assert.ok(
        measured.frames.filter(
          (frame) => frame.content > 1 && frame.height < measured.openHeight - 1,
        ).length >= 3,
        'Opening and closing retain intermediate animation frames',
      );
      // A first/last paragraph margin escaping the animated pseudo-element
      // changes this offset by 8/16px even while the content size is continuous.
      assert.ok(
        measured.frames.every(
          (frame) => Math.abs(frame.height - frame.content - measured.closedHeight) < 1,
        ),
        'Margins must travel with the content throughout the transition',
      );
      assert.ok(
        Math.abs(measured.endHeight - measured.closedHeight) < 1,
        'Closed size restores exactly',
      );
      console.log(`PASS continuous disclosure height at ${width}px, item ${index + 1}`);
    }
  }
  const first = page.locator('#home-help details').first();
  await first.locator('summary').focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(90);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(70);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(800);
  assert.equal(await first.getAttribute('open'), '');
  assert.equal(await first.locator('p').isVisible(), true);
  assert.equal(await page.evaluate(() => document.activeElement.tagName), 'SUMMARY');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await first.locator('summary').click();
  assert.equal(await first.getAttribute('open'), null);
  await first.locator('summary').click();
  assert.equal(await first.locator('p').isVisible(), true);
  assert.equal(
    await first.evaluate((node) => getComputedStyle(node, '::details-content').transitionDuration),
    '0s',
  );
  console.log('PASS rapid keyboard reversal, final content, focus and reduced motion');

  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await chooseNativeTask(page, 'native:cyberchef');
  await page.locator('#cyberchef-stage[data-ready=true]').waitFor();
  const input = page.locator('#chef-input');
  const output = page.locator('#chef-output');
  const details = page.locator('.chef-saved-tools');
  const summary = details.locator('summary');
  const display = () =>
    details.evaluate((node) => getComputedStyle(node, '::details-content').display);
  const text = '中文🙂xyz\n条目\n'.repeat(6000);
  const selectAll = async (box) => {
    await box.focus();
    assert.equal(await display(), 'none');
    assert.ok(await summary.isVisible());
    const start = Date.now();
    await page.keyboard.press('Control+a');
    console.log('Select all', await box.getAttribute('id'), Date.now() - start, 'ms');
    assert.deepEqual(await box.evaluate((node) => [node.selectionStart, node.selectionEnd]), [
      0,
      text.length,
    ]);
  };
  await page.locator('#chef-file').setInputFiles({
    name: 'lines.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from(text),
  });
  await page.locator('#chef-run:enabled').waitFor();
  assert.equal(await input.inputValue(), text);
  await selectAll(input);
  await page.keyboard.press('x');
  assert.equal(await input.inputValue(), 'x');
  await page.keyboard.press('Control+z');
  assert.equal(await input.inputValue(), text);
  await page.locator('#chef-run').click();
  await page.locator('#chef-download:enabled').waitFor();
  assert.equal(await output.inputValue(), text);
  await selectAll(output);
  // Clicking the summary must restore its own native content box before opening.
  await summary.click();
  assert.equal(await details.getAttribute('open'), '');
  assert.notEqual(await display(), 'none');
  await page.locator('#chef-save-name').waitFor();
  assert.ok(await page.evaluate(() => window.find('保存到本机', false, false, true)));
  await summary.focus();
  await page.keyboard.press('Enter');
  assert.equal(await details.getAttribute('open'), null);
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'chef-file');
  assert.notEqual(await display(), 'none');
  assert.deepEqual(errors, []);
  console.log(
    'PASS long input and output selection, undo, summary click, search and closed Tab order',
  );
} finally {
  await browser.close();
  await site.close();
}
