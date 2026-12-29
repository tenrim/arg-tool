import test from 'node:test';
import assert from 'node:assert/strict';
import { canRememberSource } from '../public/tool-preferences.js';

async function withRestrictedStorage(name, run) {
  const original = {
    document: globalThis.document,
    window: globalThis.window,
    localStorage: globalThis.localStorage,
  };
  const p = await import('../public/preferences.js?' + name);
  const last = 'arg.ui.last-tool.v1';
  const state = new Map([
    [p.FAVORITES_KEY, JSON.stringify(['calendar', 'timezones'])],
    [
      p.PREFERENCES_KEY,
      JSON.stringify({ theme: 'rose', showParameterPresets: true, startPage: 'last' }),
    ],
    [last, 'calendar'],
  ]);
  const blocked = new Set(),
    writes = [];
  globalThis.document = { documentElement: { dataset: {} }, dispatchEvent() {} };
  globalThis.window = new EventTarget();
  globalThis.localStorage = {
    getItem(key) {
      if (blocked.has(key)) throw Error('read denied');
      return state.get(key) ?? null;
    },
    setItem(key, value) {
      writes.push(key);
      state.set(key, value);
    },
    removeItem(key) {
      writes.push(key);
      state.delete(key);
    },
  };
  const notify = (key) =>
    window.dispatchEvent(
      Object.assign(new Event('storage'), { key, newValue: state.get(key) ?? null }),
    );
  try {
    await run({ p, state, blocked, writes, last, notify });
  } finally {
    Object.assign(globalThis, original);
  }
}

test('收藏键只拒读仍可写时不覆盖磁盘，恢复后补存本页新增并尊重其他标签的删除', () =>
  withRestrictedStorage('deny-favorite-read', ({ p, state, blocked, writes, notify }) => {
    p.initPreferences();
    assert.deepEqual([...p.favorites()], ['calendar', 'timezones']);
    blocked.add(p.FAVORITES_KEY);
    assert.equal(p.setFavorite('roman', true), false);
    assert.deepEqual(writes, []);
    assert.deepEqual([...p.favorites()], ['calendar', 'timezones', 'roman']);
    assert.deepEqual(JSON.parse(state.get(p.FAVORITES_KEY)), ['calendar', 'timezones']);
    assert.ok(p.setPreferences({ textSize: 'large' }));
    state.set(p.FAVORITES_KEY, JSON.stringify(['timezones', 'image']));
    notify(p.FAVORITES_KEY);
    assert.deepEqual([...p.favorites()], ['calendar', 'timezones', 'roman']);
    blocked.clear();
    assert.ok(p.setFavorite('audio', true));
    assert.deepEqual(JSON.parse(state.get(p.FAVORITES_KEY)), [
      'timezones',
      'image',
      'roman',
      'audio',
    ]);
    state.delete(p.FAVORITES_KEY);
    notify(p.FAVORITES_KEY);
    assert.deepEqual([...p.favorites()], []);
    assert.ok(p.setFavorite('roman', true));
    assert.deepEqual([...p.getFavorites()], ['roman']);
  }));

test('设置拒读时保留已加载的外观与本页修改，恢复后合并远端设置，不覆盖启动工具', () =>
  withRestrictedStorage('deny-preference-read', ({ p, state, blocked, writes, last, notify }) => {
    p.initPreferences();
    assert.equal(p.initialRoute(), 'calendar');
    blocked.add(p.PREFERENCES_KEY);
    assert.equal(p.setPreferences({ textSize: 'large' }), false);
    p.recordTool('roman');
    p.configurePreferenceTargets(null);
    assert.deepEqual(writes, []);
    assert.equal(p.getPreferences().theme, 'rose');
    assert.equal(p.getPreferences().showParameterPresets, true);
    assert.equal(p.getPreferences().textSize, 'large');
    assert.equal(state.get(last), 'calendar');
    state.set(
      p.PREFERENCES_KEY,
      JSON.stringify({ theme: 'pine', startPage: 'last', masterVolume: 53 }),
    );
    state.set(last, 'audio');
    blocked.clear();
    notify(p.PREFERENCES_KEY);
    assert.equal(p.getPreferences().textSize, 'large');
    assert.equal(p.getPreferences().theme, 'pine');
    assert.ok(p.setPreferences({ colorMode: 'light' }));
    const stored = JSON.parse(state.get(p.PREFERENCES_KEY));
    assert.equal(stored.textSize, 'large');
    assert.equal(stored.masterVolume, 53);
    assert.equal(stored.showParameterPresets, false);
    assert.equal(stored.colorMode, 'light');
    assert.equal(p.initialRoute(), 'audio');
    state.delete(p.PREFERENCES_KEY);
    notify(p.PREFERENCES_KEY);
    assert.deepEqual(p.getPreferences(), p.DEFAULT_PREFERENCES);
    assert.equal(p.initialRoute(), 'home');
  }));

test('冷启动拒读后只补存实际调整的样式，保留同主题其他选项和其他主题', () =>
  withRestrictedStorage('deny-cold-styles', ({ p, state, blocked, writes }) => {
    const previous = {
      theme: 'pine',
      themeStyles: { pine: { font: 'mono' }, chronicle: { corners: 'round', depth: 'low' } },
    };
    state.set(p.PREFERENCES_KEY, JSON.stringify(previous));
    blocked.add(p.PREFERENCES_KEY);
    p.initPreferences();
    assert.equal(p.setThemeStyle('chronicle', { font: 'sans' }), false);
    assert.equal(p.setThemeStyle('chronicle', { depth: 'raised' }), false);
    assert.equal(p.setThemeStyle('chronicle', { depth: 'flat' }), false);
    assert.deepEqual(writes, []);
    assert.deepEqual(p.getPreferences().themeStyles, { chronicle: { font: 'sans' } });
    blocked.clear();
    assert.ok(p.setPreferences({ density: 'comfortable' }));
    const stored = JSON.parse(state.get(p.PREFERENCES_KEY));
    assert.equal(stored.theme, 'pine');
    assert.deepEqual(stored.themeStyles, {
      pine: { font: 'mono' },
      chronicle: { corners: 'round', font: 'sans' },
    });
  }));

test('恢复本主题、全部重置和导入均覆盖先前待存的样式，其他标签的新字段按需保留', () =>
  withRestrictedStorage('pending-style-resets', ({ p, state, blocked, notify }) => {
    const remote = {
      theme: 'rose',
      themeStyles: { rose: { font: 'sans', corners: 'square' }, tide: { font: 'mono' } },
    };
    const read = () => JSON.parse(state.get(p.PREFERENCES_KEY)).themeStyles;
    p.initPreferences();
    // The remote edit is readable before the storage event is delivered.
    state.set(p.PREFERENCES_KEY, JSON.stringify(remote));
    assert.ok(p.setThemeStyle('rose', { depth: 'flat' }));
    assert.deepEqual(read().rose, { ...remote.themeStyles.rose, depth: 'flat' });
    const backup = p.exportPreferences();
    blocked.add(p.PREFERENCES_KEY);
    assert.equal(p.setThemeStyle('rose', { buttons: 'outline' }), false);
    assert.equal(p.setThemeStyle('rose', null), false);
    assert.equal(p.setThemeStyle('rose', { backdrop: 'grid' }), false);
    remote.themeStyles.tide.corners = 'square';
    state.set(p.PREFERENCES_KEY, JSON.stringify(remote));
    blocked.clear();
    notify(p.PREFERENCES_KEY);
    assert.ok(p.setPreferences({ textSize: 'large' }));
    assert.deepEqual(read(), { rose: { backdrop: 'grid' }, tide: remote.themeStyles.tide });
    blocked.add(p.PREFERENCES_KEY);
    assert.equal(p.setThemeStyle('rose', { depth: 'raised' }), false);
    assert.equal(p.resetPreferences(), false);
    blocked.clear();
    p.configurePreferenceTargets(null);
    assert.ok(p.setPreferences({ audioMuted: true }));
    assert.deepEqual(read(), {});
    blocked.add(p.PREFERENCES_KEY);
    assert.equal(p.setThemeStyle('chronicle', { font: 'mono' }), false);
    blocked.clear();
    assert.ok(p.importPreferences(backup));
    p.configurePreferenceTargets(null);
    assert.deepEqual(p.getPreferences().themeStyles, JSON.parse(backup).preferences.themeStyles);
  }));

test('备份导入首次拒读时保留已有的上次工具，重试仍可正常导入', () =>
  withRestrictedStorage('deny-import-once', ({ p, state, last, writes }) => {
    const backup = p.exportPreferences();
    const read = localStorage.getItem;
    localStorage.getItem = (key) => {
      if (key !== p.PREFERENCES_KEY) return read(key);
      localStorage.getItem = read;
      throw Error('one failed read');
    };
    assert.throws(() => p.importPreferences(backup), /已保留原有内容/);
    assert.deepEqual(writes, []);
    assert.equal(state.get(last), 'calendar');
    assert.ok(p.importPreferences(backup));
    assert.equal(p.initialRoute(), 'calendar');
  }));

test('冷启动首次拒读不写空默认值，不把新增收藏当作完整列表', () =>
  withRestrictedStorage('deny-cold-read', ({ p, state, blocked, writes, last }) => {
    for (const key of state.keys()) blocked.add(key);
    p.initPreferences();
    assert.equal(p.initialRoute(), 'home');
    assert.deepEqual([...p.favorites()], []);
    assert.equal(p.setFavorite('roman', true), false);
    assert.equal(p.setPreferences({ textSize: 'large' }), false);
    p.configurePreferenceTargets(null);
    p.recordTool('image');
    assert.deepEqual(writes, []);
    assert.deepEqual([...p.favorites()], ['roman']);
    assert.equal(p.getPreferences().textSize, 'large');
    blocked.clear();
    assert.ok(p.setFavorite('audio', true));
    assert.ok(p.setPreferences({ colorMode: 'light' }));
    assert.deepEqual([...p.getFavorites()], ['calendar', 'timezones', 'roman', 'audio']);
    assert.equal(p.getPreferences().theme, 'rose');
    assert.equal(p.getPreferences().showParameterPresets, true);
    assert.equal(p.getPreferences().textSize, 'large');
    assert.equal(state.get(last), 'calendar');
  }));

test('拒读期间移除与排序保留本页意图，恢复时不移除其他标签页新增项', () =>
  withRestrictedStorage('deny-reorder-read', ({ p, state, blocked, writes }) => {
    state.set(p.FAVORITES_KEY, JSON.stringify(['calendar', 'timezones', 'image']));
    assert.equal(p.favorites().size, 3);
    blocked.add(p.FAVORITES_KEY);
    assert.equal(p.setFavorite('calendar', false), false);
    assert.equal(p.moveFavorite('image', -1), false);
    assert.equal(p.setFavorite('roman', true), false);
    assert.deepEqual(writes, []);
    assert.deepEqual([...p.favorites()], ['image', 'timezones', 'roman']);
    state.set(p.FAVORITES_KEY, JSON.stringify(['audio', 'timezones', 'calendar', 'image', 'file']));
    blocked.clear();
    assert.ok(p.setFavorite('score', true));
    assert.deepEqual(
      [...p.getFavorites()],
      ['audio', 'image', 'timezones', 'file', 'roman', 'score'],
    );
  }));

test('启动目标拒读时保留最近可信目标，仅本页启用上次工具不写入启动记录', () =>
  withRestrictedStorage('deny-last-read', ({ p, state, blocked, writes, last }) => {
    assert.equal(p.initialRoute(), 'calendar');
    blocked.add(last);
    p.recordTool('roman');
    assert.equal(p.initialRoute(), 'calendar');
    assert.deepEqual(writes, []);
    blocked.clear();
    state.delete(last);
    assert.equal(p.initialRoute(), 'home');
    assert.ok(p.setPreferences({ startPage: 'home' }));
    blocked.add(p.PREFERENCES_KEY);
    assert.equal(p.setPreferences({ startPage: 'last' }), false);
    blocked.clear();
    p.recordTool('audio');
    assert.equal(state.has(last), false);
    assert.equal(JSON.parse(state.get(p.PREFERENCES_KEY)).startPage, 'home');
    assert.ok(p.setPreferences({ colorMode: 'light' }));
    assert.equal(p.initialRoute(), 'audio');
    assert.equal(state.get(last), 'audio');
  }));

test('跨页收藏的变更早于存储通知到达时，星标和排序都保留新条目，拒写仍可在本页连续编辑', async () => {
  const original = { document: globalThis.document, localStorage: globalThis.localStorage };
  const state = new Map();
  let denied = false;
  globalThis.document = { documentElement: { dataset: {} }, dispatchEvent() {} };
  globalThis.localStorage = {
    getItem: (key) => state.get(key) ?? null,
    setItem(key, value) {
      if (denied) throw Error('quota');
      state.set(key, value);
    },
    removeItem(key) {
      if (denied) throw Error('denied');
      state.delete(key);
    },
  };
  try {
    const p = await import('../public/preferences.js?collections');
    assert.deepEqual([...p.favorites()], []);
    state.set(p.FAVORITES_KEY, JSON.stringify(['calendar']));
    assert.ok(p.setFavorite('roman', true));
    assert.deepEqual([...p.favorites()], ['calendar', 'roman']);
    state.set(p.FAVORITES_KEY, JSON.stringify(['calendar', 'roman', 'timezones']));
    assert.ok(p.moveFavorite('roman', -1));
    assert.deepEqual([...p.favorites()], ['roman', 'calendar', 'timezones']);
    state.set(p.FAVORITES_KEY, JSON.stringify(['calendar', 'timezones']));
    assert.ok(p.setFavorite('roman', false));
    assert.deepEqual([...p.favorites()], ['calendar', 'timezones']);
    p.setPreferences({ startPage: 'last' });
    p.recordTool('calendar');
    denied = true;
    assert.equal(p.setFavorite('calendar', false), false);
    assert.equal(p.setFavorite('roman', true), false);
    assert.deepEqual([...p.favorites()], ['timezones', 'roman']);
    assert.deepEqual([...p.getFavorites()], ['calendar', 'timezones']);
    assert.equal(p.clearRecent(), false);
    assert.deepEqual(p.getRecent(), []);
    assert.equal(p.initialRoute(), 'calendar');
    denied = false;
    assert.ok(p.clearRecent());
    assert.equal(p.initialRoute(), 'home');
    assert.equal(state.has('arg.ui.recent.v1'), false);
  } finally {
    Object.assign(globalThis, original);
  }
});
test('设置导入失败回滚已写入的键，保留页面收藏和最近工具，跨窗口切主题不复活上次访问', async () => {
  const original = { document: globalThis.document, localStorage: globalThis.localStorage };
  const storage = new Map();
  let blocked;
  globalThis.localStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem(key, value) {
      if (key === blocked) throw Error('quota');
      storage.set(key, value);
    },
    removeItem(key) {
      if (key === blocked) throw Error('denied');
      storage.delete(key);
    },
  };
  globalThis.document = { documentElement: { dataset: {} }, dispatchEvent() {} };
  try {
    const p = await import('../public/preferences.js?transaction');
    const last = 'arg.ui.last-tool.v1';
    p.setPreferences({ startPage: 'last', theme: 'tide' });
    p.setFavorites(['image', 'audio']);
    p.recordTool('image');
    const current = p.exportPreferences();
    const target = JSON.parse(current);
    target.preferences.theme = 'pine';
    target.preferences.recordRecent = false;
    target.favorites = ['file'];
    const before = [...storage];
    for (blocked of [p.PREFERENCES_KEY, p.FAVORITES_KEY, last]) {
      assert.throws(() => p.importPreferences(JSON.stringify(target)), /已保留原有内容/);
      assert.equal(p.exportPreferences(), current);
      assert.deepEqual([...storage], before);
      assert.deepEqual(p.getRecent(), ['image']);
    }
    // An ordinary settings change can also write more than one key. A
    // denied preferences write must not persist a deletion of the last route.
    blocked = p.PREFERENCES_KEY;
    assert.equal(p.setPreferences({ recordRecent: false }), false);
    assert.deepEqual([...storage], before);
    assert.equal(p.getPreferences().recordRecent, false);
    blocked = null;
    assert.equal(p.setPreferences({ recordRecent: true }), true);
    p.recordTool('image');
    assert.equal(p.setPreferences({ startPage: 'home' }), true);
    assert.equal(storage.has(last), false);
    assert.deepEqual(p.getRecent(), ['image']);
    const beforeLast = [...storage];
    blocked = last;
    assert.equal(p.setPreferences({ startPage: 'last' }), false);
    assert.deepEqual([...storage], beforeLast);
    blocked = null;
    assert.equal(p.setPreferences({ startPage: 'last' }), true);
    assert.equal(storage.get(last), 'image');
    storage.set(last, 'audio');
    p.setPreferences({ theme: 'rose' });
    assert.equal(p.initialRoute(), 'audio');
    storage.delete(last);
    storage.set(p.PREFERENCES_KEY, JSON.stringify({ ...p.getPreferences(), masterVolume: 27 }));
    p.setPreferences({ theme: 'iris' });
    assert.equal(p.initialRoute(), 'home');
    assert.equal(p.getPreferences().masterVolume, 27);
    p.recordTool('audio');
    assert.equal(p.setPreferences({ startPage: 'file' }), true);
    assert.equal(storage.has(last), false);
    p.recordTool('image');
    assert.equal(storage.has(last), false);
    assert.equal(p.setPreferences({ startPage: 'last' }), true);
    assert.equal(p.initialRoute(), 'image');
    assert.equal(p.resetPreferences(), true);
    assert.equal(storage.has(last), false);
    assert.equal(p.setPreferences({ startPage: 'last' }), true);
    const home = JSON.parse(current);
    home.preferences.startPage = 'home';
    assert.ok(p.importPreferences(JSON.stringify(home)));
    assert.equal(storage.has(last), false);
    assert.deepEqual(p.getRecent(), ['image', 'audio']);
    const fresh = await import('../public/preferences.js?fresh-session');
    storage.set(last, 'audio');
    assert.equal(fresh.setPreferences({ startPage: 'last' }), true);
    assert.equal(fresh.initialRoute(), 'home');
    assert.equal(storage.has(last), false);
    assert.ok(p.importPreferences(JSON.stringify(target)));
    assert.equal(p.getPreferences().theme, 'pine');
    assert.deepEqual([...p.favorites()], ['file']);
    assert.deepEqual(p.getRecent(), []);
  } finally {
    Object.assign(globalThis, original);
  }
});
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
