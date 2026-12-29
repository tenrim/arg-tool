import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createDevServer, closeDevServer } from './server.mjs';
import { STYLE_OPTIONS, THEMES } from '../public/preferences.js';
const { chromium } = createRequire(import.meta.url)('playwright');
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
  executablePath: process.env.CHROMIUM_PATH || undefined,
  headless: true,
});
const errors = [],
  checks = [];
async function ready(page) {
  await page.waitForFunction(() => document.documentElement.dataset.startupState === 'ready');
}
async function checkThemes(page) {
  const choose = (theme) => page.locator('#setting-theme-' + theme).click();
  const mode = (value) => page.locator('#setting-colorMode-' + value).click();
  const select = (key, value) => page.locator('#setting-style-' + key).selectOption(value);
  const root = page.locator('html');
  assert.equal(await root.getAttribute('data-ui-theme'), 'chronicle');
  assert.equal(await root.getAttribute('data-ui-mode'), 'dark');
  // The storage summary and the interactive select controls mount separately.
  // Require every real trigger before measuring its font and contrast.
  await page.waitForFunction(
    (count) => {
      const triggers = document.querySelectorAll('.settings-style-fields .ui-select-trigger');
      return (
        triggers.length === count && Array.from(triggers).every((n) => n.getClientRects().length)
      );
    },
    Object.keys(STYLE_OPTIONS).length,
    { timeout: 5000 },
  );
  const palettes = new Set();
  for (const value of ['dark', 'light']) {
    await mode(value);
    for (const theme of Object.keys(THEMES)) {
      await choose(theme);
      assert.equal(
        await page.locator('#setting-theme-' + theme).getAttribute('aria-label'),
        THEMES[theme],
      );
      const [bg, accent] = await page.evaluate(
        ({ theme, value }) => {
          const html = document.documentElement;
          const css = getComputedStyle(html);
          const preview = getComputedStyle(
            document.querySelector('#setting-theme-' + theme + ' .theme-preview'),
          );
          const read = (key) => css.getPropertyValue('--' + key).trim();
          if (
            css.colorScheme !== value ||
            html.dataset.uiTheme !== theme ||
            document.querySelector('meta[name=theme-color]').content !== read('bg') ||
            preview.getPropertyValue('--accent').trim() !== read('accent')
          )
            throw Error(theme + ' palette mismatch');
          const card = getComputedStyle(document.querySelector('.settings-appearance'));
          const sample = getComputedStyle(
            document.querySelector('#setting-theme-' + theme + ' .theme-sample'),
          );
          const trigger = getComputedStyle(
            document.querySelector('.settings-style-fields .ui-select-trigger'),
          );
          const body = getComputedStyle(document.body);
          const check = (condition, field) => {
            if (!condition) throw Error([theme, value, field].join(' '));
          };
          for (const key of [
            'backgroundColor',
            'borderTopColor',
            'borderLeftColor',
            'boxShadow',
            'backdropFilter',
          ])
            check(card[key] === sample[key], 'preview ' + key);
          check(
            (getComputedStyle(document.body, '::before').display === 'none') === (theme === 'tide'),
            'scanlines',
          );
          check(
            trigger.fontFamily.includes(
              ['tide', 'iris'].includes(theme) ? 'Inter' : 'JetBrains Mono',
            ),
            'control font',
          );
          check(
            card.borderRadius ===
              { square: '0px', soft: '8px', round: '16px' }[html.dataset.uiCorners],
            'card radius',
          );
          check(
            trigger.borderRadius ===
              { square: '0px', soft: '6px', round: '14px' }[html.dataset.uiCorners],
            'control radius',
          );
          check((card.boxShadow === 'none') === ['chronicle', 'cobalt'].includes(theme), 'depth');
          if (theme === 'tide' || theme === 'iris')
            check(body.backgroundImage.split('radial-gradient').length === 3, 'dual glow');
          if (theme === 'tide') check(card.backdropFilter === 'blur(16px)', 'glass');
          if (theme === 'pine')
            check(
              card.borderLeftWidth === '3px' && body.backgroundSize === '13px 13px',
              'bookmark and paper',
            );
          if (theme === 'iris')
            check(read('edge') === '1.5px' && read('primary-fill') === 'transparent', 'neon');
          if (theme === 'rose')
            check(
              card.borderTopWidth === '2px' && card.fontFamily.includes('Noto Serif'),
              'editorial',
            );
          if (theme === 'cobalt') {
            check(
              card.backgroundImage.split('linear-gradient').length === 9 &&
                card.fontFamily.includes('JetBrains Mono'),
              'drawing corners',
            );
            check(
              body.backgroundSize === '80px 80px, 80px 80px, 20px 20px, 20px 20px',
              'blueprint grid',
            );
          }
          function lum(key) {
            const rgb = read(key)
              .slice(1)
              .match(/../g)
              .map((pair) => parseInt(pair, 16) / 255)
              .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
            return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2] + 0.05;
          }
          if (lum('bg') > lum('ink') !== (value === 'light')) throw Error('wrong surface polarity');
          for (const surface of ['bg', 'bg-deep', 'surface', 'surface-raised']) {
            for (const foreground of ['ink', 'muted', 'accent', 'cyan']) {
              const ratio = lum(foreground) / lum(surface);
              if (Math.max(ratio, 1 / ratio) < 4.5)
                throw Error([theme, value, surface, foreground].join(' '));
            }
          }
          return [read('bg'), read('accent')];
        },
        { theme, value },
      );
      palettes.add(bg + accent);
    }
  }
  assert.equal(palettes.size, 2 * Object.keys(THEMES).length);
  await choose('tide');
  const scanlines = page.locator('#setting-scanlines');
  await scanlines.click();
  assert.equal(await root.getAttribute('data-ui-scanlines'), 'true');
  await choose('chronicle');
  await scanlines.click();
  await choose('tide');
  assert.equal(await scanlines.getAttribute('aria-checked'), 'true');
  await scanlines.click();
  await choose('chronicle');
  assert.equal(await scanlines.getAttribute('aria-checked'), 'false');
  await scanlines.click();
  await choose('chronicle');
  for (const [key, value] of Object.entries({
    font: 'sans',
    corners: 'round',
    depth: 'raised',
    borders: 'clear',
    backdrop: 'grid',
    buttons: 'outline',
  }))
    await select(key, value);
  await choose('tide');
  await select('corners', 'square');
  await choose('chronicle');
  await page.reload();
  await ready(page);
  const card = page.locator('.settings-appearance');
  const style = await card.evaluate((n) => {
    const css = getComputedStyle(n);
    return [
      css.borderRadius,
      css.fontFamily,
      css.boxShadow,
      getComputedStyle(document.body).backgroundImage,
      css.getPropertyValue('--primary-fill').trim(),
    ];
  });
  assert.equal(style[0], '16px');
  assert.match(style[1], /Inter/);
  assert.notEqual(style[2], 'none');
  assert.match(style[3], /linear-gradient/);
  assert.equal(style[4], 'transparent');
  const sample = page.locator('#setting-theme-chronicle .theme-preview');
  assert.equal(await sample.getAttribute('data-ui-backdrop'), 'grid');
  assert.equal(await sample.getAttribute('data-ui-font'), 'sans');
  await go(page, 'encoding/base?task=topic%3Abase-family', 'encoding');
  const panel = page.locator('#panel-encoding');
  await panel.locator('.ct-input').first().waitFor();
  for (const selector of [
    '.ui-conversion-run button',
    '.ui-select-trigger',
    '[data-ui=field-label]',
  ]) {
    const font = await panel
      .locator(selector)
      .first()
      .evaluate((n) => getComputedStyle(n).fontFamily);
    assert.match(font, /Inter/);
    assert.match(font, /Noto Sans SC/);
  }
  assert.match(
    await panel
      .locator('.ct-input')
      .first()
      .evaluate((n) => getComputedStyle(n).fontFamily),
    /JetBrains Mono/,
  );
  assert.equal(
    await panel
      .locator('.ui-conversion-run button')
      .first()
      .evaluate((n) => getComputedStyle(n).borderRadius),
    '999px',
  );
  await go(page, 'settings', 'settings');
  assert.equal(await root.getAttribute('data-ui-mode'), 'light');
  await page.locator('#setting-reset-style').click();
  assert.equal(await card.evaluate((n) => getComputedStyle(n).borderRadius), '0px');
  await choose('tide');
  assert.equal(await page.locator('#setting-style-corners').inputValue(), 'square');
  await page.locator('#setting-reset-style').click();
  assert.equal(await page.locator('#setting-style-corners').inputValue(), 'round');
  await mode('system');
  for (const colorScheme of ['dark', 'light']) {
    await page.emulateMedia({ colorScheme });
    await page.waitForFunction(
      (value) => document.documentElement.dataset.uiMode === value,
      colorScheme,
    );
  }
  await page.setViewportSize({ width: 320, height: 600 });
  assert(
    await card.evaluate(
      (n) =>
        n.scrollWidth <= n.clientWidth + 1 &&
        document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  );
  await page.setViewportSize({ width: 1440, height: 1000 });
  await mode('dark');
  await choose('chronicle');
  await page.emulateMedia({ colorScheme: 'no-preference' });
  checks.push(
    'theme palettes, contrast, custom styles, persistence, per-theme reset, system mode and narrow screens',
  );
}
async function go(page, route, panel) {
  await page.evaluate((route) => (location.hash = route), route);
  await page.waitForFunction((id) => {
    const n = document.getElementById('panel-' + id);
    return n && !n.hidden && !n.dataset.motionPending;
  }, panel);
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
}
try {
  if (process.env.SETTINGS_SCOPE !== 'integration') {
    const context = await browser.newContext({
        viewport: { width: 1440, height: 1000 },
        reducedMotion: 'reduce',
      }),
      page = await context.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(base + '/#settings');
    await ready(page);
    await page.locator('#settings-storage dl').waitFor();
    await checkThemes(page);
    for (const title of ['调整收藏顺序', '查看快捷键', '重置与清理'])
      assert.equal(
        await page.locator('#panel-settings summary').filter({ hasText: title }).count(),
        1,
      );
    await page.locator('#setting-editorSize').selectOption('20');
    await page.locator('#setting-inputWrap').selectOption('scroll');
    await page.locator('#setting-resultWrap').selectOption('scroll');
    await page.locator('#setting-rememberParameters').click();
    await page.locator('#setting-recentLimit').selectOption('12');
    await go(page, 'byte-codecs?task=native%3Abyte-codecs', 'byte-codecs');
    const input = page.locator('#byte-codecs-input');
    await input.fill('abc '.repeat(300));
    assert.equal(await input.evaluate((n) => getComputedStyle(n).fontSize), '20px');
    assert.equal(await input.evaluate((n) => getComputedStyle(n).whiteSpace), 'pre');
    assert(await input.evaluate((n) => n.scrollWidth > n.clientWidth));
    assert.equal((await input.inputValue()).length, 1200);
    await page.locator('#byte-codecs-codec').selectOption('crockford32');
    await input.fill('foobar');
    await input.press('Control+Enter');
    await page.waitForFunction(
      () => document.getElementById('byte-codecs-output').value.length > 0,
    );
    assert.equal(
      await page.locator('#byte-codecs-output').evaluate((n) => getComputedStyle(n).whiteSpace),
      'pre',
    );
    await page.locator('#byte-codecs-direction').selectOption('decode');
    await go(page, 'settings', 'settings');
    await page.locator('#setting-runShortcut').click();
    await go(page, 'byte-codecs?task=native%3Abyte-codecs', 'byte-codecs');
    await input.fill('test');
    await page.locator('#byte-codecs-run').evaluate((n) => {
      window.settingsRuns = 0;
      n.addEventListener('click', () => window.settingsRuns++);
    });
    await input.press('Control+Enter');
    assert.equal(
      await page.evaluate(() => window.settingsRuns),
      0,
      'disabled shortcut never dispatches execution',
    );
    await page.reload();
    await ready(page);
    assert.equal(
      await page.locator('#byte-codecs-codec').inputValue(),
      'crockford32',
      'safe native parameter restores after reload',
    );
    assert.equal(await input.inputValue(), '', 'tool input is never restored from preferences');
    // A bare legacy route restores the saved codec and its direction together.
    await page.goto(base + '/#byte-codecs?task=native%3Abyte-codecs');
    await ready(page);
    assert.equal(await page.locator('#byte-codecs-direction').inputValue(), 'decode');
    await page.locator('#byte-codecs-direction').selectOption('encode');
    await go(page, 'settings', 'settings');
    await page.locator('#setting-runShortcut').click();
    await go(page, 'byte-codecs?task=native%3Abyte-codecs', 'byte-codecs');
    await input.fill('foobar');
    await input.dispatchEvent('keydown', { key: 'Enter', ctrlKey: true, isComposing: true });
    assert.equal(
      await page.locator('#byte-codecs-output').inputValue(),
      '',
      'IME composition does not execute',
    );
    await input.press('Control+Enter');
    await page.waitForFunction(
      () => document.getElementById('byte-codecs-output').value.length > 0,
    );
    await go(page, 'encoding/base?task=topic%3Abase-family&op=To+Base64', 'encoding');
    const arg = page.locator('#panel-encoding .chef-check input').first();
    if (await arg.count()) {
      await arg.check();
      const state = await arg.isChecked();
      await page.reload();
      await ready(page);
      assert.equal(
        await page.locator('#panel-encoding .chef-check input').first().isChecked(),
        state,
      );
    }
    await page.locator('#panel-encoding .ct-direction').selectOption('From Base64');
    await page.goto(base + '/#encoding/base?task=topic%3Abase-family');
    await ready(page);
    assert.equal(await page.locator('#panel-encoding .ct-direction').inputValue(), 'From Base64');
    await page.goto(base + '/#encoding/base?task=topic%3Abase-family&op=To+Base64');
    await ready(page);
    assert.equal(
      await page.locator('#panel-encoding .ct-direction').inputValue(),
      'To Base64',
      'explicit registered operation wins over remembered selection',
    );
    await go(page, 'crypto/symmetric?task=pair%3AAES%2520Encrypt&op=AES+Encrypt', 'crypto');
    const key = page.locator('#panel-crypto .ct-parameters [data-arg="0"] input').first();
    await key.fill('do-not-persist-secret');
    await key.dispatchEvent('change');
    const stored = await page.evaluate(() =>
      Object.entries(localStorage)
        .filter(([k]) => k.startsWith('arg.ui.'))
        .map(([, v]) => v)
        .join('\n'),
    );
    assert(!stored.includes('do-not-persist-secret'));
    assert(!stored.includes('foobar'));
    checks.push(
      'editor display, shortcut, native/Chef parameter persistence and input/secret exclusion',
    );
    await go(page, 'settings', 'settings');
    await page.evaluate(async () => {
      const p = await import('/preferences.js');
      p.setFavorites(['byte-codecs', 'keyboard-extra', 'nato']);
    });
    await page.locator('summary').filter({ hasText: '调整收藏顺序' }).click();
    const initial = await page.locator('.settings-favorite>span').allTextContents();
    await page.locator('.settings-favorite').nth(1).getByRole('button', { name: /上移/ }).click();
    assert.deepEqual(await page.locator('.settings-favorite>span').allTextContents(), [
      initial[1],
      initial[0],
      initial[2],
    ]);
    await page.locator('#setting-favoriteSort').selectOption('name');
    const names = await page.locator('.settings-favorite>span').allTextContents();
    assert.deepEqual(
      names,
      [...names].sort((a, b) => a.localeCompare(b, 'zh-CN')),
    );
    await page.evaluate(async () => {
      const p = await import('/preferences.js');
      for (const name of [
        'byte-codecs',
        'keyboard-extra',
        'nato',
        't9',
        'morse',
        'timezones',
        'score',
        'image',
        'audio',
        'file',
        'symbols',
        'substitution',
        'qalculate',
      ])
        p.recordTool(name);
    });
    assert.equal(
      await page.evaluate(async () => (await import('/preferences.js')).getRecentEntries().length),
      12,
    );
    await page.locator('#setting-recordRecent').click();
    assert.equal(
      await page.evaluate(async () => {
        const p = await import('/preferences.js');
        p.recordTool('byte-codecs');
        return p.getRecentEntries().length;
      }),
      0,
    );
    assert(await page.locator('#setting-recentLimit').isDisabled());
    checks.push('manual/name favorite ordering and configurable/disabled recent history');
    await page.locator('#setting-masterVolume').fill('40');
    assert(Math.abs((await page.locator('#audio-player').evaluate((n) => n.volume)) - 0.4) < 1e-8);
    await page.locator('#setting-audioMuted').click();
    assert(await page.locator('#audio-player').evaluate((n) => n.muted));
    await page.evaluate(async () => {
      const { element } = await import('/ui/index.js');
      const audio = element('audio', { id: 'settings-test-player' });
      document.body.append(audio);
    });
    assert(
      await page
        .locator('#settings-test-player')
        .evaluate((n) => n.muted && Math.abs(n.volume - 0.4) < 1e-8),
    );
    await page.locator('#setting-audioMuted').click();
    assert.equal(await page.locator('#audio-player').evaluate((n) => n.muted), false);
    await page.locator('#audio-player').evaluate(
      (n) =>
        new Promise((resolve) => {
          n.addEventListener('volumechange', resolve, { once: true });
          n.volume = 0.2;
        }),
    );
    await page.locator('#setting-masterVolume').fill('80');
    assert(
      Math.abs((await page.locator('#audio-player').evaluate((n) => n.volume)) - 0.4) < 1e-8,
      'per-player gain remains multiplicative',
    );
    await go(page, 'audio/play?task=native%3Aaudio-play', 'audio');
    await page.locator('#music-keyboard button').first().click();
    await page.waitForFunction(() => Boolean(window.Tone?.Destination));
    assert(
      Math.abs(
        (await page.evaluate(() => window.Tone.Destination.volume.value)) - 20 * Math.log10(0.8),
      ) < 0.01,
    );
    await go(page, 'settings', 'settings');
    await page.locator('#setting-audioMuted').click();
    assert(await page.evaluate(() => window.Tone.Destination.mute));
    checks.push('master playback volume and mute for existing/new media and Tone synth');
    await page.evaluate(async () => {
      const { createNotebookStore } = await import('/notebook/store.js');
      const { newNote } = await import('/notebook/model.js');
      const store = createNotebookStore();
      const note = newNote('设置页测试');
      note.markdown = 'test';
      await store.save(note);
      await store.close();
    });
    await page.locator('#settings-refresh-storage').click();
    await page.waitForFunction(() =>
      document.querySelector('#settings-storage').textContent.includes('1 篇'),
    );
    await page.locator('#settings-notebook-backup').click();
    await page.locator('#notebook-actions-dialog').waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    await go(page, 'settings', 'settings');
    await page.locator('#settings-notebook-trash').click();
    await page.locator('#notebook-trash').waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    await go(page, 'settings', 'settings');
    const data = await page.evaluate(async () =>
      (await import('/preferences.js')).exportPreferences(),
    );
    await page.locator('#settings-import').setInputFiles({
      name: 'settings.json',
      mimeType: 'application/json',
      buffer: Buffer.from(data),
    });
    await page.waitForFunction(() =>
      document.getElementById('settings-status').textContent.includes('已导入'),
    );
    await page.locator('summary').filter({ hasText: '重置与清理' }).click();
    await page.getByRole('button', { name: '清除已记住的工具参数' }).click();
    assert.equal(
      await page.evaluate(() => localStorage.getItem('arg.ui.tool-parameters.v1')),
      null,
    );
    checks.push(
      'real notebook usage/backup/trash entry points, preference backup and parameter cleanup',
    );
    await context.close();
    const mobile = await browser.newContext({
        viewport: { width: 390, height: 844 },
        reducedMotion: 'reduce',
      }),
      phone = await mobile.newPage();
    phone.on('pageerror', (e) => errors.push(e.message));
    await phone.goto(base + '/#settings');
    await ready(phone);
    assert(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await phone.locator('#setting-audioMuted').focus();
    await phone.keyboard.press('Space');
    assert.equal(await phone.locator('#setting-audioMuted').getAttribute('aria-checked'), 'true');
    await phone.locator('#setting-editorSize').selectOption('24');
    assert(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await mobile.close();
    assert.deepEqual(errors, []);
    checks.push('390px layout and keyboard switch operation');
    console.log(JSON.stringify({ checks, errors }, null, 2));
  }
  if (process.env.SETTINGS_SCOPE !== 'basic') {
    const context = await browser.newContext({
        viewport: { width: 1440, height: 1000 },
        reducedMotion: 'reduce',
      }),
      page = await context.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(base + '/#settings');
    await ready(page);
    await page.evaluate(async () => {
      (await import('/preferences.js')).setPreferences({ rememberParameters: true });
    });
    await go(page, 'integer-codecs?task=native%3Ainteger-codecs', 'integer-codecs');
    await page.locator('#integer-codecs-codec').selectOption('hamming');
    await page.locator('#integer-codecs-extended').selectOption('yes');
    await page.locator('#integer-codecs-parityPosition').selectOption('last');
    await page.reload();
    await ready(page);
    assert.equal(await page.locator('#integer-codecs-codec').inputValue(), 'hamming');
    assert.equal(await page.locator('#integer-codecs-extended').inputValue(), 'yes');
    assert.equal(
      await page.locator('#integer-codecs-parityPosition').inputValue(),
      'last',
      'newly revealed parameters restore after their parent selection',
    );
    await go(page, 'encoding/base?task=topic%3Abase-family&op=To+Base64', 'encoding');
    await page.locator('#panel-encoding .ct-source').selectOption('hex');
    await page.reload();
    await ready(page);
    assert.equal(await page.locator('#panel-encoding .ct-source').inputValue(), 'hex');
    checks.push('dependent parameter restoration and stable source preference identity');
    await go(page, 'roman', 'roman');
    const roman = page.locator('#roman-input');
    await roman.fill('10');
    await roman.press('Control+Enter');
    await page.waitForFunction(() => document.getElementById('roman-output').value === 'X');
    await page.evaluate(async () => {
      (await import('/preferences.js')).setPreferences({ runShortcut: false });
    });
    await roman.fill('11');
    await roman.press('Control+Enter');
    assert.equal(await page.locator('#roman-output').inputValue(), '');
    assert.equal(await page.locator('#roman-run').isDisabled(), false);
    for (const [route, panel, inputId, runId] of [
      [
        'encoding/base?task=topic%3Abase-family&op=To+Base64',
        'encoding',
        '#panel-encoding .ct-input',
        '#panel-encoding .ct-run',
      ],
      ['code', 'code', '#code-source', '#code-run'],
      ['cyberchef', 'cyberchef', '#chef-input', '#chef-run'],
      ['qalculate', 'qalculate', '#qalculate-expression', '#qalculate-run'],
      [
        'date-difference',
        'date-difference',
        '#panel-date-difference input',
        '#date-difference-run',
      ],
      ['timezones', 'timezones', '#timezones-datetime', '#timezones-run'],
    ]) {
      await go(page, route, panel);
      const input = page.locator(inputId).first(),
        button = page.locator(runId);
      await page.waitForFunction((id) => {
        const n = document.querySelector(id);
        return n && !n.disabled;
      }, runId);
      await button.evaluate((n) => {
        window.settingsShortcutClicks = 0;
        n.addEventListener(
          'click',
          (e) => {
            e.preventDefault();
            e.stopImmediatePropagation();
            window.settingsShortcutClicks++;
          },
          true,
        );
      });
      await input.press('Control+Enter');
      assert.equal(
        await page.evaluate(() => window.settingsShortcutClicks),
        0,
        route + ' disabled',
      );
      await page.evaluate(async () => {
        (await import('/preferences.js')).setPreferences({ runShortcut: true });
      });
      await input.dispatchEvent('keydown', { key: 'Enter', ctrlKey: true, isComposing: true });
      assert.equal(await page.evaluate(() => window.settingsShortcutClicks), 0, route + ' IME');
      await input.dispatchEvent('keydown', { key: 'Enter', ctrlKey: true, repeat: true });
      await input.press('Control+Shift+Enter');
      assert.equal(
        await page.evaluate(() => window.settingsShortcutClicks),
        0,
        route + ' repeat or Shift',
      );
      await input.press('Control+Enter');
      assert.equal(
        await page.evaluate(() => window.settingsShortcutClicks),
        1,
        route + ' one execution',
      );
      if (route === 'code') {
        await input.fill('abc');
        await input.press('End');
        await input.press('Tab');
        assert.equal(await input.inputValue(), 'abc\t');
      }
      await page.evaluate(async () => {
        (await import('/preferences.js')).setPreferences({ runShortcut: false });
      });
    }
    checks.push(
      'basic conversion output and disabled/enabled/IME shortcuts across code, recipes, calculator, dates and timezones',
    );
    await page.evaluate(async () => {
      const p = await import('/preferences.js');
      p.setPreferences({ recordRecent: true, recentLimit: 20, startPage: 'last' });
      for (const id of [
        'byte-codecs',
        'keyboard-extra',
        'nato',
        't9',
        'morse',
        'timezones',
        'score',
        'image',
        'audio',
        'file',
        'symbols',
        'substitution',
        'qalculate',
      ])
        p.recordTool(id);
    });
    const second = await context.newPage();
    await second.goto(base + '/#settings');
    await ready(second);
    await second.locator('#setting-recordRecent').click();
    await page.waitForFunction(
      () =>
        document.documentElement.dataset.uiRunShortcut === 'false' &&
        JSON.parse(localStorage.getItem('arg.ui.preferences.v1')).recordRecent === false,
    );
    await page.waitForFunction(
      async () => !(await import('/preferences.js')).getRecentEntries().length,
    );
    assert.equal(
      await page.evaluate(async () => (await import('/preferences.js')).initialRoute()),
      'home',
    );
    await second.close();
    await go(page, 'settings', 'settings');
    const evidence = join(tmpdir(), 'mist-settings');
    await mkdir(evidence, { recursive: true });
    await page.screenshot({ path: join(evidence, 'settings-desktop.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.screenshot({ path: join(evidence, 'settings-mobile.png'), fullPage: true });
    checks.push('cross-tab history disable and settings visual checks');
    await context.close();
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ checks, errors }, null, 2));
  }
} finally {
  await browser.close();
  await closeDevServer(server);
}
