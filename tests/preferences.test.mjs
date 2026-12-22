import test from 'node:test';
import assert from 'node:assert/strict';
import { canRememberSource } from '../public/tool-preferences.js';
import {
  DEFAULT_PREFERENCES,
  THEMES,
  STYLE_OPTIONS,
  themeStyle,
  applyThemeStyle,
  validatePreferences,
  parsePreferencesBackup,
  recordTool,
  getRecentEntries,
  getRecent,
  clearRecent,
} from '../public/preferences.js';
test('文件输入只属于当前页面；文字、字节表现形式及普通选项仍能记忆', () => {
  const codec = { id: 'base2048-source', matches: () => false };
  const chef = { id: '', matches: (s) => s === '.ct-source' };
  for (const source of [codec, chef]) {
    assert.equal(canRememberSource(source, 'file'), false);
    for (const mode of ['text', 'hex', 'base64']) assert.ok(canRememberSource(source, mode));
  }
  assert.equal(canRememberSource(chef, 'result'), false);
  assert.equal(canRememberSource(codec, 'bits'), true);
  assert.equal(canRememberSource({ ...codec, id: 'another-option' }, 'file'), true);
});
test('theme labels preserve backup keys, custom styles and scanline defaults', () => {
  assert.deepEqual(THEMES, {
    chronicle: '迷雾',
    tide: '沧澜',
    pine: '松笺',
    iris: '星云',
    rose: '绯页',
    cobalt: '蓝图',
  });
  for (const theme of Object.keys(THEMES)) {
    const { preferences } = parsePreferencesBackup(
      JSON.stringify({
        format: 'arg-tool-preferences',
        version: 2,
        favorites: [],
        preferences: { theme, themeStyles: { [theme]: { buttons: 'outline' } } },
      }),
    );
    assert.equal(preferences.theme, theme);
    const node = { dataset: {} };
    applyThemeStyle(node, preferences);
    assert.equal(node.dataset.uiButtons, 'outline');
    assert.equal(node.dataset.uiScanlines, String(theme !== 'tide'));
    applyThemeStyle(node, { ...preferences, tideScanlines: true, scanlines: false });
    assert.equal(node.dataset.uiScanlines, String(theme === 'tide'));
  }
  assert.equal(themeStyle(validatePreferences({ theme: 'iris' })).borders, 'clear');
});

test('legacy preferences keep Chronicle dark and style overrides stay scoped and bounded', () => {
  const old = parsePreferencesBackup(
    JSON.stringify({
      format: 'arg-tool-preferences',
      version: 2,
      preferences: { scanlines: false },
      favorites: [],
    }),
  ).preferences;
  assert.equal(old.theme, 'chronicle');
  assert.equal(old.colorMode, 'dark');
  assert.equal(old.scanlines, false);
  assert.deepEqual(old.themeStyles, {});
  for (const theme of Object.keys(THEMES)) {
    const defaults = themeStyle(validatePreferences({ theme }));
    for (const [key, [, options]] of Object.entries(STYLE_OPTIONS)) {
      assert.ok(Object.hasOwn(options, defaults[key]));
      for (const value of Object.keys(options)) {
        const p = validatePreferences(
          { theme, themeStyles: { [theme]: { [key]: value } } },
          { strict: true },
        );
        assert.equal(themeStyle(p)[key], value);
        assert.ok(Object.isFrozen(p.themeStyles));
        if (value === defaults[key]) assert.deepEqual(p.themeStyles, {});
      }
    }
  }
  for (const patch of [
    { theme: 'unknown' },
    { colorMode: 'auto' },
    { themeStyles: [] },
    { themeStyles: null },
    { themeStyles: { other: {} } },
    { themeStyles: { pine: { font: 'url(test)' } } },
    { themeStyles: { pine: { corners: ['round'] } } },
    { themeStyles: { pine: { constructor: 'serif' } } },
  ]) {
    assert.throws(() => validatePreferences(patch, { strict: true }));
    assert.deepEqual(validatePreferences(patch), DEFAULT_PREFERENCES);
  }
});
test('search knowledge defaults off, accepts only booleans and restores old backups safely', () => {
  assert.equal(DEFAULT_PREFERENCES.searchKnowledge, false);
  assert.equal(validatePreferences({}).searchKnowledge, false);
  assert.equal(
    validatePreferences({ searchKnowledge: true }, { strict: true }).searchKnowledge,
    true,
  );
  for (const searchKnowledge of ['true', 'false', 0, 1, null])
    assert.throws(() => validatePreferences({ searchKnowledge }, { strict: true }));
  for (const version of [1, 2]) {
    const backup = { format: 'arg-tool-preferences', version, preferences: {}, favorites: [] };
    assert.equal(parsePreferencesBackup(JSON.stringify(backup)).preferences.searchKnowledge, false);
    backup.preferences.searchKnowledge = true;
    assert.equal(parsePreferencesBackup(JSON.stringify(backup)).preferences.searchKnowledge, true);
  }
});
test('advanced parameters and presets default off and old backups retain the simpler interface', () => {
  for (const key of ['showAdvancedParameters', 'showParameterPresets']) {
    assert.equal(DEFAULT_PREFERENCES[key], false);
    assert.equal(validatePreferences({})[key], false);
    assert.equal(validatePreferences({ [key]: true }, { strict: true })[key], true);
    for (const value of ['true', 'false', 0, 1, null]) {
      assert.throws(() => validatePreferences({ [key]: value }, { strict: true }));
      assert.equal(validatePreferences({ [key]: value })[key], false);
    }
    for (const version of [1, 2]) {
      const backup = { format: 'arg-tool-preferences', version, preferences: {}, favorites: [] };
      assert.equal(parsePreferencesBackup(JSON.stringify(backup)).preferences[key], false);
      backup.preferences[key] = true;
      assert.equal(parsePreferencesBackup(JSON.stringify(backup)).preferences[key], true);
    }
  }
});
test('display options apply immediately and survive export, import and reset', async () => {
  const original = { document: globalThis.document, localStorage: globalThis.localStorage },
    storage = new Map(),
    events = [];
  globalThis.document = {
    documentElement: { dataset: {} },
    dispatchEvent: (event) => events.push(event.type),
  };
  globalThis.localStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
  };
  try {
    const preferences = await import('../public/preferences.js?display-options');
    assert.equal(
      preferences.setPreferences({
        showAdvancedParameters: true,
        showParameterPresets: true,
        theme: 'pine',
        colorMode: 'light',
        themeStyles: { pine: { corners: 'round' }, tide: { font: 'mono' } },
      }),
      true,
    );
    assert.equal(document.documentElement.dataset.uiAdvancedParameters, 'true');
    assert.equal(document.documentElement.dataset.uiParameterPresets, 'true');
    assert.equal(events.filter((name) => name === 'arg:preferenceschange').length, 1);
    const backup = preferences.exportPreferences();
    preferences.resetPreferences();
    assert.equal(document.documentElement.dataset.uiTheme, 'chronicle');
    assert.equal(document.documentElement.dataset.uiMode, 'dark');
    assert.equal(document.documentElement.dataset.uiCorners, 'square');
    assert.equal(document.documentElement.dataset.uiAdvancedParameters, 'false');
    assert.equal(document.documentElement.dataset.uiParameterPresets, 'false');
    preferences.importPreferences(backup);
    assert.equal(document.documentElement.dataset.uiTheme, 'pine');
    assert.equal(document.documentElement.dataset.uiMode, 'light');
    assert.equal(document.documentElement.dataset.uiCorners, 'round');
    assert.equal(preferences.getPreferences().themeStyles.tide.font, 'mono');
    assert.equal(preferences.getPreferences().showAdvancedParameters, true);
    assert.equal(preferences.getPreferences().showParameterPresets, true);
    const saved = JSON.parse(storage.get(preferences.PREFERENCES_KEY));
    assert.equal(saved.showAdvancedParameters, true);
    assert.equal(saved.showParameterPresets, true);
  } finally {
    Object.assign(globalThis, original);
  }
});
test('session recents replace the latest member of one workspace without merging other tools on the same panel', () => {
  const oldDocument = globalThis.document;
  globalThis.document = { dispatchEvent() {} };
  try {
    clearRecent();
    recordTool('symbols', {
      id: 'topic:braille',
      title: '盲文工具',
      route: 'symbols?task=topic%3Abraille&view=native%3Abraille',
    });
    recordTool('braille-languages', {
      id: 'topic:braille',
      title: '盲文工具',
      route: 'braille-languages?task=topic%3Abraille&view=native%3Abraille-languages',
    });
    assert.equal(getRecentEntries().length, 1);
    assert.deepEqual(getRecent(), ['braille-languages']);
    assert.match(getRecentEntries()[0].route, /view=native%3Abraille-languages/);
    recordTool('symbols', {
      id: 'native:pigpen',
      title: '猪圈密码',
      route: 'symbols?task=native%3Apigpen',
    });
    assert.equal(getRecentEntries().length, 2);
    assert.equal(getRecentEntries()[1].title, '盲文工具');
  } finally {
    clearRecent();
    globalThis.document = oldDocument;
  }
});

test('preferences recover invalid stored fields without applying unsafe values', () => {
  const p = validatePreferences({
    motion: 'always',
    density: 'comfortable',
    scanlines: 'false',
    startPage: 'missing',
    textSize: 'large',
  });
  assert.equal(p.motion, 'system');
  assert.equal(p.scanlines, true);
  assert.equal(p.startPage, 'home');
  assert.equal(p.density, 'comfortable');
  assert.equal(p.textSize, 'large');
});
test('strict preference imports reject unknown keys and invalid types', () => {
  for (const value of [
    { constructor: 'x' },
    { scanlines: 0 },
    { startPage: 'resources' },
    { textSize: '999' },
    { motion: 'always' },
    JSON.parse('{"__proto__":{"polluted":true}}'),
  ])
    assert.throws(() => validatePreferences(value, { strict: true }));
  assert.equal({}.polluted, undefined);
});
test('preference defaults are immutable and callers cannot change the schema', () => {
  assert.ok(Object.isFrozen(DEFAULT_PREFERENCES));
  const p = validatePreferences({});
  p.motion = 'reduce';
  assert.equal(DEFAULT_PREFERENCES.motion, 'system');
  assert.equal(validatePreferences({}).startPage, 'home');
});
test('versioned preference backups preserve only supported settings and tool IDs', () => {
  const text = JSON.stringify({
    format: 'arg-tool-preferences',
    version: 1,
    preferences: { ...DEFAULT_PREFERENCES, motion: 'reduce' },
    favorites: ['crypto', 'image', 'crypto'],
  });
  assert.deepEqual(parsePreferencesBackup(text), {
    preferences: { ...DEFAULT_PREFERENCES, motion: 'reduce' },
    favorites: ['crypto', 'image'],
  });
});
test('invalid backup payloads are rejected before any preferences can apply', () => {
  for (const value of [
    '{',
    'x'.repeat(65537),
    JSON.stringify({ version: 2 }),
    JSON.stringify({
      format: 'arg-tool-preferences',
      version: 1,
      preferences: { motion: 'reduce' },
      favorites: ['settings'],
    }),
    JSON.stringify({
      format: 'arg-tool-preferences',
      version: 1,
      preferences: { code: 'secret' },
      favorites: [],
    }),
  ])
    assert.throws(() => parsePreferencesBackup(value));
});

test('new preference bounds reject malformed imports and keep old backup defaults', () => {
  for (const patch of [
    { masterVolume: -1 },
    { masterVolume: 101 },
    { masterVolume: 0.5 },
    { masterVolume: '40' },
    { masterVolume: NaN },
    { editorSize: 99 },
    { recentLimit: 0 },
    { recentLimit: '12' },
    { inputWrap: 'truncate' },
    { favoriteSort: 'recent' },
    { recordRecent: 0 },
    { runShortcut: 'false' },
    { audioMuted: 1 },
    { rememberParameters: 'yes' },
  ]) {
    assert.throws(() => validatePreferences(patch, { strict: true }));
    const key = Object.keys(patch)[0];
    assert.equal(validatePreferences(patch)[key], DEFAULT_PREFERENCES[key]);
  }
  for (const masterVolume of [0, 40, 100])
    assert.equal(
      validatePreferences({ masterVolume }, { strict: true }).masterVolume,
      masterVolume,
    );
  const old = parsePreferencesBackup(
    JSON.stringify({
      format: 'arg-tool-preferences',
      version: 1,
      preferences: { motion: 'reduce' },
      favorites: [],
    }),
  );
  assert.equal(old.preferences.editorSize, 14);
  assert.equal(old.preferences.rememberParameters, false);
  assert.equal(old.preferences.runShortcut, true);
});
