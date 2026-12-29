import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { startBrowserTestSite } from './browser-test-site.mjs';
import { chooseNativeTask, go } from './browser-navigation.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const site = await startBrowserTestSite();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const errors = [];
try {
  await restrictedStorage();
  if (!process.argv.includes('--restricted-storage')) await continuity();
} finally {
  await browser.close();
  await site.close();
}
async function restrictedStorage() {
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  page.setDefaultTimeout(18000);
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/*', (r) =>
    new URL(r.request().url()).origin === site.base ? r.continue() : r.abort(),
  );
  await page.addInitScript(() => {
    const read = Storage.prototype.getItem;
    window.denied = new Set(['arg.ui.preferences.v1']);
    window.saved = (key) => JSON.parse(read.call(localStorage, key));
    Storage.prototype.getItem = function (key) {
      if (key === window.denyOnce) {
        window.denyOnce = null;
        throw new DOMException('One failed read', 'SecurityError');
      }
      if (window.denied.has(key)) throw new DOMException('Test denial', 'SecurityError');
      return read.call(this, key);
    };
    localStorage.setItem(
      'arg.ui.preferences.v1',
      JSON.stringify({ themeStyles: { pine: { font: 'mono' }, chronicle: { corners: 'round' } } }),
    );
  });
  await page.goto(site.base + '/#settings');
  await page.waitForFunction(() => document.documentElement.dataset.startupState === 'ready');
  await page.locator('#setting-style-font').selectOption('sans');
  await page.evaluate(() => window.denied.clear());
  await page.locator('#setting-rememberParameters').click();
  assert.deepEqual(await page.evaluate(() => window.saved('arg.ui.preferences.v1').themeStyles), {
    pine: { font: 'mono' },
    chronicle: { corners: 'round', font: 'sans' },
  });
  await page.locator('#setting-reset-style').click();
  assert.deepEqual(await page.evaluate(() => window.saved('arg.ui.preferences.v1').themeStyles), {
    pine: { font: 'mono' },
  });
  const keys = ['arg.ui.tool-parameters.v1', 'arg.ui.tool-selections.v1'];
  const snapshot = () => page.evaluate((keys) => keys.map(window.saved), keys);
  await page.evaluate((key) => {
    localStorage.setItem(
      key,
      JSON.stringify({
        'native:byte-codecs|': {
          'byte-codecs-codec': 'base65536',
          'byte-codecs-direction': 'decode',
        },
      }),
    );
  }, keys[0]);
  await go(page, 'byte-codecs?task=native%3Abyte-codecs', 'byte-codecs');
  const codec = page.locator('#byte-codecs-codec');
  await codec.waitFor();
  assert.equal(await codec.inputValue(), 'base65536');
  assert.equal(await page.locator('#byte-codecs-direction').inputValue(), 'decode');
  await codec.selectOption('crockford32');
  await chooseNativeTask(page, 'native:codepoint');
  const base = page.locator('#basics-base');
  await base.selectOption('16');
  const before = await snapshot();
  assert.equal(before[0]['topic:character-codes|native:codepoint']['basics-base'], '16');
  assert.equal(before[1]['native:byte-codecs'].direction, 'crockford32-decode');
  await page.evaluate((keys) => (window.denied = new Set(keys)), keys);
  await base.selectOption('10');
  await chooseNativeTask(page, 'native:a1z26');
  await page.locator('#basics-direction').selectOption('decode');
  assert.deepEqual(await snapshot(), before);
  await page.evaluate(() => window.denied.clear());
  await page.locator('#basics-direction').selectOption('encode');
  await chooseNativeTask(page, 'native:codepoint');
  await base.selectOption('10');
  const after = await snapshot();
  assert.deepEqual(after[0]['native:byte-codecs|'], before[0]['native:byte-codecs|']);
  assert.equal(after[0]['topic:character-codes|native:codepoint']['basics-base'], '10');
  assert.equal(after[1]['native:byte-codecs'].direction, 'crockford32-decode');
  assert.equal(after[1]['native:a1z26'].op, 'A1Z26 Cipher Encode');
  // Only the initial lookup fails. Automatic mounting cannot then persist a
  // fallback, but an explicit edit on that same visit still takes priority.
  await page.evaluate((key) => (window.denyOnce = key), keys[1]);
  await go(page, 'byte-codecs?task=native%3Abyte-codecs', 'byte-codecs');
  await codec.waitFor();
  assert.equal(await page.evaluate(() => window.denyOnce), null);
  assert.deepEqual(await snapshot(), after);
  await codec.selectOption('base65536');
  assert.equal((await snapshot())[1]['native:byte-codecs'].direction, 'base65536-decode');
  assert.deepEqual(errors, []);
  await page.close();
  console.log(
    'PASS: denied reads, theme edits and resets, legacy codec, parameter and selection recovery',
  );
}
async function continuity() {
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  context.setDefaultTimeout(18000);
  await context.route('**/*', (r) =>
    new URL(r.request().url()).origin === site.base ? r.continue() : r.abort(),
  );
  const ready = (p) =>
    p.waitForFunction(() => document.documentElement.dataset.startupState === 'ready');
  const open = async (path, { broadcast = true } = {}) => {
    const p = await context.newPage();
    p.on('pageerror', (err) => errors.push(err.message));
    if (!broadcast)
      await p.addInitScript(() =>
        Object.defineProperty(window, 'BroadcastChannel', { value: undefined }),
      );
    await p.goto(site.base + '/#' + path);
    await ready(p);
    return p;
  };
  const page = await open('settings');
  const button = (scope, name) => scope.getByRole('button', { name, exact: true });
  const upload = async (data) =>
    page.locator('#settings-import').setInputFiles({
      name: 'preferences.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(data)),
    });
  const prefs = (p) =>
    p.evaluate(async () => {
      const api = await import('/preferences.js');
      return { startup: api.initialRoute(), ...JSON.parse(api.exportPreferences()) };
    });
  const start = await prefs(page);
  const hidden = 'analysis?task=native%3Acipher-detect';
  const data = {
    format: start.format,
    version: start.version,
    preferences: { ...start.preferences, theme: 'pine', startPage: hidden },
    favorites: ['image', hidden],
  };
  const skip = button(page, '跳过未解锁工具，导入其他设置与收藏');
  await upload(data);
  await skip.waitFor();
  assert.deepEqual(await prefs(page), start);
  await button(page, '取消导入').click();
  assert.deepEqual(await prefs(page), start);
  await upload(data);
  await skip.click();
  const restored = await prefs(page);
  assert.equal(restored.startup, 'home');
  assert.equal(restored.preferences.theme, 'pine');
  assert.equal(restored.favorites.length, 1);
  assert.ok(!restored.favorites.includes(hidden));
  assert.equal(await page.locator('#setting-startPage option[value*=cipher-detect]').count(), 0);
  await upload({ ...data, favorites: [hidden + '&extra=ignored'] });
  await page.locator('#settings-status').filter({ hasText: '无效工具' }).waitFor();
  assert.deepEqual(await prefs(page), restored);
  // Delay a real file read until after a newer edit. Its old settings and
  // saved favorites must not be applied, even when the JSON is valid.
  await page.getByText('重置与清理', { exact: true }).click();
  await page.evaluate(() => {
    const read = File.prototype.text;
    File.prototype.text = function () {
      File.prototype.text = read;
      return new Promise((resolve) => {
        window.finishBackupRead = async () => resolve(await read.call(this));
      });
    };
  });
  await upload({
    format: start.format,
    version: start.version,
    preferences: { theme: 'cobalt' },
    favorites: ['calendar'],
  });
  await page.waitForFunction(() => !!window.finishBackupRead);
  await button(page, '清空收藏').click();
  await page.evaluate(() => window.finishBackupRead());
  assert.deepEqual(await prefs(page), { ...restored, favorites: [] });
  assert.equal(await page.locator('#settings-status').textContent(), '收藏已清空');
  await page.locator('#setting-startPage').selectOption('last');
  const query = async (term, id, selector, value) => {
    const input = page.locator('#workspace-search-input');
    await input.fill(term);
    const item = page.locator('#workspace-search-results [role=option]').first();
    await page.waitForFunction(
      (id) =>
        document.querySelector('#workspace-search-results [role=option]')?.dataset.capability ===
        id,
      id,
    );
    await item.click();
    await page.waitForFunction(
      ({ selector, value }) => {
        const node = document.querySelector(selector);
        return !!node && !node.closest('.panel[hidden]') && node.value === value;
      },
      { selector, value },
    );
  };
  await query('解码Base64', 'topic:base-family', '#panel-encoding .ct-direction', 'From Base64');
  await page.locator('#panel-encoding [data-favorite]:visible').first().click();
  const favorite = new URL(page.url()).hash.slice(1);
  for (const [term, direction, source, expected] of [
    ['To Base64', 'To Base64', 'R9-mist', 'UjktbWlzdA=='],
    ['', 'From Base64', 'UjktbWlzdA==', 'R9-mist'],
  ]) {
    await go(page, 'home');
    await page.locator('.rail-directory-button').click();
    await page.locator('.directory-filters [data-filter="favorites"]').click();
    await page.locator('.directory-search input').fill(term);
    await page.locator('.directory-grid [data-capability="topic:base-family"]').click();
    const tool = page.locator('#panel-encoding .ct-tool:visible');
    await tool.waitFor();
    assert.equal(await tool.locator('.ct-direction').inputValue(), direction);
    await tool.locator('.ct-input').fill(source);
    await tool.locator('.ct-run').click();
    await tool.locator('.ct-output:visible').waitFor();
    assert.equal(await tool.locator('.ct-output').inputValue(), expected);
    assert.ok((await prefs(page)).favorites.includes(favorite));
  }
  await query('sha256', 'native:file-batch', '#file-batch-operation', 'sha256');
  await query('提取音频', 'topic:video', '#video-mode', 'audio');
  await query('PDF提取文字', 'native:forensics-pdfinfo', '#pdfinfo-operation', 'extract');
  assert.equal(await page.locator('#pdfinfo-location').inputValue(), 'local');
  await chooseNativeTask(page, 'native:a1z26');
  const dir = page.locator('#basics-direction'),
    input = page.locator('#basics-input');
  await dir.selectOption('decode');
  await input.fill('1 2 3');
  const run = async (text) => {
    await page.locator('#basics-run').click();
    await page.waitForFunction((v) => document.getElementById('basics-output').value === v, text);
  };
  await run('abc');
  const star = page.locator('#panel-basics [data-favorite]:visible').first();
  await star.click();
  const route = new URL(page.url()).hash.slice(1);
  assert.equal(new URLSearchParams(route.split('?')[1]).get('op'), 'A1Z26 Cipher Decode');
  assert.ok((await prefs(page)).favorites.includes(route));
  await go(page, 'home');
  await page.locator('#panel-home .home-quick-links a[href*=a1z26]').first().click();
  await input.waitFor();
  assert.equal(await dir.inputValue(), 'decode');
  assert.equal(await page.locator('#basics-output').inputValue(), 'abc');
  await go(page, 'settings');
  const second = await open('home');
  await chooseNativeTask(second, 'native:calendar');
  const fresh = (await prefs(second)).startup;
  assert.match(fresh, /calendar/);
  await page.locator('#setting-theme-tide').click();
  assert.equal((await prefs(page)).startup, fresh);
  await page.locator('#setting-startPage').selectOption('home');
  await second.waitForFunction(
    async () => (await import('/preferences.js')).getPreferences().startPage === 'home',
  );
  assert.equal(await second.evaluate(() => localStorage.getItem('arg.ui.last-tool.v1')), null);
  assert.ok(
    await second.evaluate(async () =>
      (await import('/preferences.js')).getRecent().includes('calendar'),
    ),
    'changing the start page must preserve per-tab session history',
  );
  const empty = await open('settings');
  await empty.locator('#setting-startPage').selectOption('last');
  assert.equal((await prefs(empty)).startup, 'home', 'a fresh tab has no last tool to restore');
  await empty.close();
  await second.evaluate(async () => (await import('/preferences.js')).clearRecent());
  await page.waitForFunction(async () => !(await import('/preferences.js')).getRecent().length);
  await page.locator('#setting-theme-rose').click();
  assert.equal((await prefs(page)).startup, 'home');
  await second.close();
  // Explicit clear must reach other sessions even with the ordinary homepage
  // (no saved last-tool key), including browsers without BroadcastChannel.
  await page.locator('#setting-startPage').selectOption('home');
  await chooseNativeTask(page, 'native:roman');
  const fallback = await open('settings', { broadcast: false });
  await fallback.getByText('重置与清理', { exact: true }).click();
  const clear = button(fallback, '清空最近使用');
  assert.ok(await page.evaluate(async () => (await import('/preferences.js')).getRecent().length));
  await clear.click();
  await page.waitForFunction(async () => !(await import('/preferences.js')).getRecent().length);
  assert.equal(await fallback.evaluate(() => localStorage.getItem('arg.ui.recent.v1')), null);
  await fallback.locator('#setting-startPage').selectOption('last');
  await chooseNativeTask(fallback, 'native:calendar');
  await go(fallback, 'settings');
  await fallback.evaluate(() => {
    const remove = Storage.prototype.removeItem;
    Storage.prototype.removeItem = function (key) {
      if (key === 'arg.ui.last-tool.v1') throw new DOMException('Test denial', 'SecurityError');
      return remove.call(this, key);
    };
  });
  await clear.click();
  await fallback.locator('#settings-status').filter({ hasText: '可能仍有记录' }).waitFor();
  assert.match((await prefs(fallback)).startup, /calendar/);
  await fallback.close();
  await go(page, 'settings');
  await page.locator('#setting-startPage').selectOption('home');
  for (const key of ['showParameterPresets', 'rememberParameters'])
    await page.locator('#setting-' + key).click();
  await query('Base256Emoji decode', 'native:base256emoji', '#base256emoji-direction', 'decode');
  await query('Base16 decode', 'topic:byte-numerals', '#panel-encoding .ct-direction', 'From Hex');
  await query('Base65536', 'native:byte-codecs', '#byte-codecs-codec', 'base65536');
  const byte = (name) => page.locator('#byte-codecs-' + name);
  const sample = '迷雾工具箱 🎯 Hello';
  assert.equal(await byte('codec').locator('option').count(), 17);
  assert.equal(await byte('direction').inputValue(), 'encode');
  await byte('input').fill(sample);
  await byte('run').click();
  await page.waitForFunction(() => document.querySelector('#byte-codecs-output').value.length > 0);
  const encoded = await byte('output').inputValue();
  await query('Base65536解码', 'native:byte-codecs', '#byte-codecs-direction', 'decode');
  assert.equal(await byte('codec').inputValue(), 'base65536');
  assert.equal(await byte('output').inputValue(), '');
  assert.equal(await byte('input').inputValue(), sample);
  await byte('input').fill(encoded);
  await byte('run').click();
  await page.waitForFunction(
    (v) => document.querySelector('#byte-codecs-output').value === v,
    sample,
  );
  await page.locator('#panel-byte-codecs [data-favorite]:visible').first().click();
  const byteRoute = new URL(page.url()).hash.slice(1);
  assert.match(byteRoute, /dir=base65536-decode/);
  assert.ok((await prefs(page)).favorites.includes(byteRoute));
  await byte('codec').selectOption('crockford32');
  assert.match(page.url(), /dir=crockford32-decode/);
  assert.equal(await byte('output').inputValue(), '');
  await go(page, 'home');
  await page.locator('#panel-home a[href*=base65536-decode]').first().click();
  await byte('input').waitFor();
  assert.equal(await byte('codec').inputValue(), 'base65536');
  assert.equal(await byte('direction').inputValue(), 'decode');
  await page.reload();
  await ready(page);
  assert.equal(await byte('codec').inputValue(), 'base65536');
  assert.equal(await byte('direction').inputValue(), 'decode');
  assert.equal(await byte('input').inputValue(), '');
  await chooseNativeTask(page, 'native:codepoint');
  const base = page.locator('#basics-base'),
    form = page.locator('#panel-basics [data-parameter-presets]');
  const expand = async () => {
    if (!(await form.locator('summary').evaluate((n) => n.parentElement.open)))
      await form.locator('summary').click();
  };
  await dir.selectOption('encode');
  await input.fill('AB');
  await base.selectOption('16');
  await expand();
  await form.getByLabel('预设名称', { exact: true }).fill('十六进制');
  await button(form, '保存当前参数').click();
  await base.selectOption('10');
  await button(form, '应用').click();
  await run('41 42');
  await go(page, 'home');
  await page.locator('#panel-home .home-quick-links a[href*=codepoint]').first().click();
  await base.waitFor();
  assert.equal(await base.inputValue(), '16');
  assert.equal(await page.locator('#basics-output').inputValue(), '41 42');
  assert.ok(await page.locator('#basics-save').isEnabled());
  await dir.selectOption('decode');
  await input.fill('41 42');
  // Simulate a saved preset from before direction fields were excluded.
  await page.evaluate(async () => {
    const { PRESETS_KEY } = await import('/parameter-presets.js');
    const presets = JSON.parse(localStorage.getItem(PRESETS_KEY));
    if (Object.hasOwn(presets[0].values, 'basics-direction'))
      throw Error('direction leaked into preset');
    presets[0].values['basics-direction'] = 'encode';
    localStorage.setItem(PRESETS_KEY, JSON.stringify(presets));
  });
  await expand();
  await form.locator('select').selectOption({ label: '十六进制' });
  await button(form, '应用').click();
  assert.equal(await dir.inputValue(), 'decode');
  await run('AB');
  await page.setViewportSize({ width: 320, height: 640 });
  await page.evaluate(() => {
    location.hash = 'browse/knowledge';
  });
  const overview = page.locator('#overview-search');
  await overview.waitFor();
  for (const term of ['SM4', '', 'SHA1']) {
    await overview.fill(term);
    assert.equal(
      await page
        .locator('.capability-categories:visible [aria-pressed=true]')
        .getAttribute('data-category'),
      'knowledge',
    );
    if (term) {
      const ids = await page
        .locator('.capability-search-row:visible [data-capability]')
        .evaluateAll((nodes) => nodes.map((n) => n.dataset.capability));
      assert.ok(ids.length && ids.every((id) => id.startsWith('learn:')));
    }
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  // Deny writes only within this isolated browser profile. Real backups
  // must remain unchanged after the second write fails.
  const blockFavorites = () => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'arg.ui.favorites.v1') throw new DOMException('Test quota', 'QuotaExceededError');
      return write.call(this, key, value);
    };
  };
  await page.evaluate(blockFavorites);
  await chooseNativeTask(page, 'native:roman');
  await page.locator('[data-favorite]:visible').first().click();
  await page.getByRole('alert').filter({ hasText: '收藏更改仅在本页有效' }).waitFor();
  await page.reload();
  await ready(page);
  await go(page, 'settings');
  const before = await prefs(page);
  await page.evaluate(blockFavorites);
  await upload({
    format: start.format,
    version: start.version,
    preferences: { theme: 'cobalt' },
    favorites: [],
  });
  await page.locator('#settings-status').filter({ hasText: '已保留原有内容' }).waitFor();
  assert.deepEqual(await prefs(page), before);
  await page.reload();
  await ready(page);
  assert.deepEqual(await prefs(page), before);
  assert.deepEqual(errors, []);
  console.log(
    'PASS: locked migration, search to controls, direction/favorites, cross-window history, presets, scoped knowledge and quota rollback',
  );
}
