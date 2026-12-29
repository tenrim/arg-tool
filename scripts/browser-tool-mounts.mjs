import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { startBrowserTestSite } from './browser-test-site.mjs';
import { chooseNativeTask } from './browser-navigation.mjs';
import { NATIVE_TASKS } from '../public/capabilities/native-catalog.js';

// Inspect the actual shells in one startup. Loading every engine just to
// count panels would also activate tools that intentionally need the network.
async function inspectMounts(tasks) {
  const { toolPages } = await import('./navigation.js');
  const { loadRegistry, resolveCapability } = await import('./capabilities/registry.js');
  const registry = await loadRegistry();
  const targets = tasks.map((id) => {
    const { entry } = resolveCapability(registry, 'native:' + id);
    return { id, panel: entry.open.panel, controls: entry.open.controls };
  });
  function inspect() {
    const errors = [];
    const roots = [...document.querySelectorAll('.panel:not(.site-page)')];
    const routes = new Set(toolPages.map(({ route }) => route));
    const panels = new Map();
    for (const root of roots) {
      const id = root.id.slice('panel-'.length);
      if (!root.id.startsWith('panel-') || !routes.has(id))
        errors.push(root.id + ' 没有对应工具页面');
    }
    for (const id of routes) {
      const key = 'panel-' + id;
      const nodes = document.querySelectorAll('#' + CSS.escape(key));
      if (nodes.length !== 1) {
        errors.push(key + ' 应只挂载一次，实际 ' + nodes.length);
        continue;
      }
      const root = nodes[0];
      if (!root.matches('#main > .panel[data-ui="tool-panel"]:not(.site-page)'))
        errors.push(key + ' 缺少工具面板');
      const buttons = root.querySelectorAll('.page-heading .heading-actions .tool-help-button');
      const help = root.querySelectorAll('.tool-help-panel');
      const helpId = 'tool-help-' + id;
      if (
        buttons.length !== 1 ||
        buttons[0].getAttribute('aria-controls') !== helpId ||
        help.length !== 1 ||
        help[0].id !== helpId ||
        !help[0].querySelector('ol li')?.textContent.trim()
      )
        errors.push(key + ' 缺少与页头按钮关联的使用说明 ' + helpId);
      panels.set(id, root);
    }
    for (const { id, panel, controls } of targets) {
      const root = panels.get(panel);
      if (!root) {
        errors.push('native:' + id + ' 打开目标无唯一面板 panel-' + panel);
        continue;
      }
      // Direction-specific controls and dependent options can be lazy.
      // Only the base selectors are part of the initially mounted shell.
      for (const { selector } of controls) {
        if (root.querySelectorAll(selector).length !== 1)
          errors.push('native:' + id + ' 在 panel-' + panel + ' 找不到唯一控件 ' + selector);
      }
    }
    return errors;
  }
  const errors = inspect();
  if (errors.length) return { errors };

  // Simulate bad wiring synchronously in the isolated page. Restore the real
  // nodes before the next event loop turn, without cloning inputs or engines.
  function rename(selector, id) {
    const node = document.querySelector(selector);
    const original = node.id;
    try {
      node.id = id;
      return inspect();
    } finally {
      node.id = original;
    }
  }
  return {
    errors,
    pages: toolPages.length,
    tasks: targets.length,
    missing: rename('#panel-roman', 'panel-typo'),
    duplicate: rename('#panel-roman', 'panel-tapcode'),
    help: rename('#tool-help-roman', 'tool-help-typo'),
    control: rename('#tapcode-mode', 'mode-typo'),
  };
}

const { chromium } = createRequire(import.meta.url)('playwright');
const site = await startBrowserTestSite();
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  const page = await browser.newPage({ reducedMotion: 'reduce', serviceWorkers: 'block' });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    return url.origin === site.base || ['blob:', 'data:'].includes(url.protocol)
      ? route.continue()
      : route.abort();
  });
  await page.goto(site.base + '/#home');
  await page.waitForFunction(() =>
    ['ready', 'error'].includes(document.documentElement.dataset.startupState),
  );
  assert.deepEqual(errors, [], 'tool-mount: 页面启动异常');
  assert.equal(
    await page.locator('html').getAttribute('data-startup-state'),
    'ready',
    'tool-mount: ' + (await page.locator('#app-startup').allTextContents()).join(' '),
  );
  const report = await page.evaluate(
    inspectMounts,
    NATIVE_TASKS.map(({ id }) => id),
  );
  assert.deepEqual(report.errors, [], 'tool-mount: ' + report.errors.join('\n'));
  assert.match(report.missing.join('\n'), /native:roman .*panel-roman/);
  assert.match(report.duplicate.join('\n'), /panel-tapcode .*实际 2/);
  assert.match(report.help.join('\n'), /panel-roman .*使用说明/);
  assert.match(report.control.join('\n'), /native:polybius .*panel-tapcode .*#tapcode-mode/);
  console.log(
    `PASS tool-mount: ${report.pages} 个页面、${report.tasks} 条原生声明，漏挂、重复、说明和控件反例均检出`,
  );

  const tasks = ['native:roman', 'native:tapcode', 'native:polybius', ...process.argv.slice(2)];
  for (const id of new Set(tasks)) {
    const task = NATIVE_TASKS.find((item) => 'native:' + item.id === id);
    assert.ok(task, 'tool-mount: 原生任务未登记 ' + id);
    const { open } = task;
    const selected = await chooseNativeTask(page, id);
    const root = page.locator('.panel:not([hidden])');
    await root.waitFor({ state: 'visible' });
    assert.equal(await root.getAttribute('id'), 'panel-' + selected.panel, id);
    const button = root.locator('.heading-actions .tool-help-button');
    await button.click();
    await root.locator('.tool-help-panel').waitFor({ state: 'visible' });
    await button.click();
    assert.equal(selected.panel, open.route.split('/')[0], id);
    const direction = open.nativeDirections?.find((entry) => entry.id === selected.direction);
    for (const { selector, value, event } of direction?.controls || open.controls || []) {
      if (event === 'click') continue;
      const actual = await root
        .locator(selector)
        .evaluate((node) => (node.type === 'checkbox' ? node.checked : node.value));
      assert.equal(String(actual), String(value), id + ' / ' + selector);
    }
    console.log(`PASS tool-mount: ${id} → panel-${selected.panel}，使用说明可展开`);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await site.close();
}
