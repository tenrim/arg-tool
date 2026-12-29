import { toolPages } from './navigation.js';

export const PREFERENCES_KEY = 'arg.ui.preferences.v1';
export const FAVORITES_KEY = 'arg.ui.favorites.v1';
export const THEMES = Object.freeze({
  chronicle: '迷雾',
  tide: '沧澜',
  pine: '松笺',
  iris: '星云',
  rose: '绯页',
  cobalt: '蓝图',
});
export const COLOR_MODES = Object.freeze({ dark: '深色', light: '浅色', system: '跟随系统' });
export const STYLE_OPTIONS = {
  font: ['界面字体', { serif: '宋体', sans: '黑体', mono: '等宽' }],
  corners: ['圆角', { square: '直角', soft: '小圆角', round: '大圆角' }],
  borders: ['边框', { subtle: '柔和', normal: '标准', clear: '清晰' }],
  depth: ['卡片阴影', { flat: '无', low: '轻微', raised: '浮起' }],
  buttons: ['主按钮', { solid: '实色', tint: '浅填充', outline: '描边' }],
  backdrop: ['页面背景', { plain: '纯色', glow: '柔光', dots: '点阵', grid: '网格' }],
};
const presets = {
  chronicle: {
    font: 'serif',
    corners: 'square',
    borders: 'normal',
    depth: 'flat',
    buttons: 'solid',
    backdrop: 'plain',
  },
  tide: {
    font: 'sans',
    corners: 'round',
    borders: 'subtle',
    depth: 'raised',
    buttons: 'solid',
    backdrop: 'glow',
  },
  pine: {
    font: 'serif',
    corners: 'soft',
    borders: 'normal',
    depth: 'low',
    buttons: 'tint',
    backdrop: 'dots',
  },
  iris: {
    font: 'sans',
    corners: 'soft',
    borders: 'clear',
    depth: 'raised',
    buttons: 'outline',
    backdrop: 'glow',
  },
  rose: {
    font: 'serif',
    corners: 'round',
    borders: 'subtle',
    depth: 'low',
    buttons: 'solid',
    backdrop: 'plain',
  },
  cobalt: {
    font: 'mono',
    corners: 'square',
    borders: 'clear',
    depth: 'flat',
    buttons: 'outline',
    backdrop: 'grid',
  },
};
export function themeStyle({ theme, themeStyles }) {
  return { ...presets[theme], ...themeStyles[theme] };
}

// Backups carry only explicit deviations from a preset. Never accept CSS as input.
function validateThemeStyles(value, strict) {
  const result = {};
  const isRecord = (v) => v && typeof v === 'object' && !Array.isArray(v);
  const reject = () => {
    if (strict) throw Error('主题样式选项无效。');
  };
  if (!isRecord(value)) reject();
  else
    for (const [theme, styles] of Object.entries(value)) {
      if (!Object.hasOwn(THEMES, theme) || !isRecord(styles)) {
        reject();
        continue;
      }
      const patch = {};
      for (const [key, option] of Object.entries(styles)) {
        if (
          !Object.hasOwn(STYLE_OPTIONS, key) ||
          typeof option !== 'string' ||
          !Object.hasOwn(STYLE_OPTIONS[key][1], option)
        )
          reject();
        else if (option !== presets[theme][key]) patch[key] = option;
      }
      if (Object.keys(patch).length) result[theme] = Object.freeze(patch);
    }
  return Object.freeze(result);
}
const LAST_KEY = 'arg.ui.last-tool.v1',
  RECENT_CHANNEL = 'arg.ui.recent.v1',
  validTools = new Set(toolPages.map((p) => p.route));
export const DEFAULT_PREFERENCES = Object.freeze({
  theme: 'chronicle',
  colorMode: 'dark',
  themeStyles: Object.freeze({}),
  motion: 'system',
  scanlines: true,
  tideScanlines: false,
  textSize: 'standard',
  density: 'compact',
  startPage: 'home',
  showRecent: true,
  showFavorites: true,
  sidebarCollapsed: false,
  inputWrap: 'wrap',
  resultWrap: 'wrap',
  editorSize: 14,
  showAdvancedParameters: false,
  showParameterPresets: false,
  rememberParameters: false,
  recordRecent: true,
  recentLimit: 6,
  favoriteSort: 'manual',
  runShortcut: true,
  masterVolume: 100,
  audioMuted: false,
  searchKnowledge: false,
});
const choices = {
  theme: Object.keys(THEMES),
  colorMode: Object.keys(COLOR_MODES),
  motion: ['system', 'reduce'],
  textSize: ['standard', 'large'],
  density: ['compact', 'comfortable'],
  startPage: ['home', 'last', ...validTools],
  inputWrap: ['wrap', 'scroll'],
  resultWrap: ['wrap', 'scroll'],
  editorSize: [12, 14, 16, 18, 20, 24],
  recentLimit: [6, 12, 20],
  favoriteSort: ['manual', 'name'],
};
let preferences,
  storedPreferences,
  storedLastTool,
  pendingPreferences = {},
  pendingStyleEdits,
  recentChannel,
  installed = false,
  recent = [],
  targets = null;
export function preferenceTarget(value) {
  return targets ? targets.resolve(value) : toolPages.find((page) => page.route === value);
}
export function startupTargets() {
  return targets?.options || [];
}
export function configurePreferenceTargets(value) {
  targets = value;
  refreshPreferences(true);
  refreshFavorites(true);
  apply();
  emit('arg:collectionschange');
}
const validTarget = (value) => Boolean(preferenceTarget(value));
const normalizedTarget = (value) => preferenceTarget(value)?.route;
function normalizeFavorites(ids) {
  const unique = new Map();
  for (const value of ids) {
    const target = preferenceTarget(value);
    if (target) unique.set(target.id || target.route, target.route);
  }
  return [...unique.values()];
}
function read(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    // null is a successful read of a missing key. A denied read says
    // nothing about the stored value, even if writes are still allowed.
    return undefined;
  }
}
function write(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}
function emit(name) {
  document.dispatchEvent(new Event(name));
}
export function validatePreferences(value, { strict = false } = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('设置格式无效。');
  const result = { ...DEFAULT_PREFERENCES };
  if (strict && Object.keys(value).some((key) => !Object.hasOwn(DEFAULT_PREFERENCES, key)))
    throw Error('设置包含无法识别的选项。');
  for (const key of Object.keys(DEFAULT_PREFERENCES)) {
    if (!Object.hasOwn(value, key)) continue;
    if (key === 'themeStyles') {
      result.themeStyles = validateThemeStyles(value[key], strict);
      continue;
    }
    const valid =
      key === 'startPage'
        ? ['home', 'last'].includes(value[key]) || validTarget(value[key])
        : key === 'masterVolume'
          ? Number.isInteger(value[key]) && value[key] >= 0 && value[key] <= 100
          : choices[key]
            ? choices[key].includes(value[key])
            : typeof value[key] === 'boolean';
    if (!valid) {
      if (strict) throw Error('设置选项无效：' + key);
      continue;
    }
    result[key] =
      key === 'startPage' && validTarget(value[key]) ? normalizedTarget(value[key]) : value[key];
  }
  return result;
}
function mergeStyles(styles, edits) {
  const merged = { ...styles };
  for (const [theme, fields] of Object.entries(edits))
    merged[theme] = { ...merged[theme], ...fields };
  return merged;
}
function patchedPreferences(base, patch, edits) {
  const next = { ...base, ...patch };
  if (edits) next.themeStyles = mergeStyles(next.themeStyles, edits);
  return next;
}
function refreshPreferences(revalidate = false) {
  const latest = read(PREFERENCES_KEY);
  if (!preferences || revalidate || (latest !== undefined && latest !== storedPreferences)) {
    if (latest !== undefined) storedPreferences = latest;
    let base;
    try {
      base = validatePreferences(JSON.parse(storedPreferences || '{}'));
    } catch {
      base = DEFAULT_PREFERENCES;
    }
    preferences = validatePreferences(
      patchedPreferences(base, pendingPreferences, pendingStyleEdits),
    );
  }
  return latest !== undefined;
}
export function getPreferences() {
  if (!preferences || storedPreferences === undefined) refreshPreferences();
  return { ...preferences };
}
let lightScheme;
export function applyThemeStyle(root, p) {
  root.dataset.uiScanlines = String(p[scanlinePreference(p.theme)]);
  for (const [key, option] of Object.entries(themeStyle(p))) {
    root.dataset['ui' + key[0].toUpperCase() + key.slice(1)] = option;
  }
}
export function scanlinePreference(theme) {
  return theme === 'tide' ? 'tideScanlines' : 'scanlines';
}
function applyAppearance(p, root) {
  applyThemeStyle(root, p);
  const mode = p.colorMode === 'system' ? (lightScheme?.matches ? 'light' : 'dark') : p.colorMode;
  if (root.dataset.uiMode === mode && root.dataset.uiTheme === p.theme) return;
  root.dataset.uiTheme = p.theme;
  root.dataset.uiMode = mode;
  const meta = document.querySelector?.('meta[name="theme-color"]');
  if (meta) meta.content = getComputedStyle(root).getPropertyValue('--bg').trim() || meta.content;
}
function apply() {
  const p = getPreferences(),
    root = document.documentElement;
  applyAppearance(p, root);
  root.dataset.uiMotion = p.motion;
  root.dataset.uiText = p.textSize;
  root.dataset.uiDensity = p.density;
  root.dataset.uiRunShortcut = String(p.runShortcut);
  root.dataset.uiAdvancedParameters = String(p.showAdvancedParameters);
  root.dataset.uiParameterPresets = String(p.showParameterPresets);
  root.dataset.inputWrap = p.inputWrap;
  root.dataset.resultWrap = p.resultWrap;
  root.style?.setProperty('--ui-editor-size', p.editorSize + 'px');
  emit('arg:preferenceschange');
}
function applyPreferences() {
  if (!preferences.recordRecent) recent = [];
  else recent = recent.slice(0, preferences.recentLimit);
  apply();
  emit('arg:collectionschange');
}
function remembersLastTool(stored) {
  try {
    const value = JSON.parse(stored || '{}');
    return value?.startPage === 'last' && value.recordRecent !== false;
  } catch {
    return false;
  }
}
function recentChange(next, stored) {
  if (!next.recordRecent || next.startPage !== 'last') return null;
  // A failed write may already have changed the current tab's preference.
  // Only a transition in persisted settings should initialize the last route.
  if (remembersLastTool(stored)) return;
  return recent[0] ? normalizedTarget(recent[0].route) || recent[0].toolRoute : null;
}
export function setThemeStyle(theme, fields) {
  // Preserve explicit choices of preset values, including a whole-theme
  // reset. Normalization strips those values from the persisted overrides.
  return savePreferences({}, { [theme]: fields ?? presets[theme] });
}
export function setPreferences(patch) {
  return savePreferences(patch);
}
function savePreferences(patch, edits) {
  // A storage event can still be queued when the other tab's value is
  // already visible. Merge only the changed settings into the latest version.
  const readable = refreshPreferences();
  preferences = validatePreferences(patchedPreferences(preferences, patch, edits), {
    strict: true,
  });
  const encoded = JSON.stringify(preferences);
  const last = recentChange(preferences, storedPreferences);
  // Merely switching theme must never republish this tab's older last route.
  const saved =
    readable &&
    persistTogether([
      [PREFERENCES_KEY, encoded],
      [LAST_KEY, last],
    ]) === 'saved';
  if (saved) {
    storedPreferences = encoded;
    if (last !== undefined) storedLastTool = last;
    pendingPreferences = {};
    pendingStyleEdits = undefined;
  } else {
    for (const key of Object.keys(patch)) pendingPreferences[key] = preferences[key];
    if (Object.hasOwn(patch, 'themeStyles')) pendingStyleEdits = undefined;
    if (edits) pendingStyleEdits = mergeStyles(pendingStyleEdits, edits);
  }
  applyPreferences();
  return saved;
}
export function resetPreferences() {
  return setPreferences({ ...DEFAULT_PREFERENCES });
}
function parseFavorites(value) {
  try {
    const raw = value ?? '[]';
    if (raw.length > 65536) return new Set();
    const list = JSON.parse(raw);
    return new Set(Array.isArray(list) ? normalizeFavorites(list) : []);
  } catch {
    return new Set();
  }
}
let sessionFavorites,
  storedFavorites,
  unsavedFavorites = false;
const favoriteId = (route) => preferenceTarget(route)?.id || route;
function mergeFavorites(latest) {
  // Replay only local changes on the current list. Keep additions, deletions
  // and updated target directions from other tabs, including a cold start
  // where we had no initial list to compare against.
  const byId = (rows) => new Map([...rows].map((route) => [favoriteId(route), route]));
  const base = byId(parseFavorites(storedFavorites));
  const draft = byId(sessionFavorites);
  const merged = byId(latest);
  for (const id of base.keys()) if (!draft.has(id)) merged.delete(id);
  for (const [id, route] of draft) {
    if (!base.has(id) && !merged.has(id)) merged.set(id, route);
    else if (merged.has(id) && base.has(id) && base.get(id) !== route) merged.set(id, route);
  }
  // Only an explicit local reorder should rearrange surviving items. Other
  // tabs' new entries retain their positions.
  const originalOrder = [...base.keys()].filter((id) => draft.has(id));
  const localOrder = [...draft.keys()];
  if (originalOrder.every((id, index) => id === localOrder[index])) return new Set(merged.values());
  const reordered = localOrder.filter((id) => merged.has(id));
  let index = 0;
  return new Set(
    [...merged].map(([id, route]) => (draft.has(id) ? merged.get(reordered[index++]) : route)),
  );
}
function refreshFavorites(revalidate = false) {
  const latest = read(FAVORITES_KEY);
  if (!sessionFavorites || revalidate || (latest !== undefined && latest !== storedFavorites)) {
    const current = parseFavorites(latest === undefined ? storedFavorites : latest);
    sessionFavorites = unsavedFavorites ? mergeFavorites(current) : current;
    if (latest !== undefined) storedFavorites = latest;
  }
  return latest !== undefined;
}
export function getFavorites(value) {
  if (value != null) return parseFavorites(value);
  refreshFavorites();
  return parseFavorites(storedFavorites);
}
export function favorites() {
  if (!sessionFavorites || storedFavorites === undefined) refreshFavorites();
  return new Set(sessionFavorites);
}
function saveFavorites(ids, readable) {
  sessionFavorites = new Set(normalizeFavorites(ids));
  const encoded = JSON.stringify([...sessionFavorites]);
  const saved = readable && write(FAVORITES_KEY, encoded);
  unsavedFavorites = !saved;
  if (saved) storedFavorites = encoded;
  emit('arg:collectionschange');
  return saved;
}
export function setFavorites(ids) {
  return saveFavorites(ids, refreshFavorites());
}
export function setFavorite(value, selected) {
  const target = preferenceTarget(value);
  if (!target) return false;
  const readable = refreshFavorites();
  const entries = new Set(sessionFavorites);
  const previous = [...entries].find((route) => favoriteId(route) === (target.id || target.route));
  if (selected && !previous) entries.add(target.route);
  if (!selected && previous) entries.delete(previous);
  return saveFavorites(entries, readable);
}
export function favoriteEntries() {
  const entries = [...favorites()].map(preferenceTarget).filter(Boolean);
  return getPreferences().favoriteSort === 'name'
    ? entries.sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'))
    : entries;
}
export function moveFavorite(route, offset) {
  const readable = refreshFavorites();
  const entries = [...sessionFavorites],
    index = entries.indexOf(route),
    next = index + offset;
  if (index < 0 || next < 0 || next >= entries.length) return false;
  [entries[index], entries[next]] = [entries[next], entries[index]];
  return saveFavorites(entries, readable);
}
export function isFavorite(value) {
  const target = preferenceTarget(value);
  return Boolean(
    target &&
    favoriteEntries().some((entry) => (entry.id || entry.route) === (target.id || target.route)),
  );
}
export function getRecent() {
  return recent.map((entry) => entry.toolRoute);
}
export function getRecentEntries() {
  return recent.map((entry) => ({ ...entry }));
}
export function clearRecent() {
  recent = [];
  let saved = true;
  try {
    localStorage.removeItem(LAST_KEY);
    storedLastTool = null;
  } catch {
    saved = false;
  }
  try {
    if (recentChannel) recentChannel.postMessage('clear');
    else {
      // Most sessions have no saved last tool. Signal an explicit clear
      // separately from changes to the startup preference, without saving a route.
      localStorage.setItem(RECENT_CHANNEL, 'clear');
      localStorage.removeItem(RECENT_CHANNEL);
    }
  } catch {
    saved = false;
  }
  emit('arg:collectionschange');
  return saved;
}
export function recordTool(route, selection) {
  const readable = refreshPreferences();
  const p = preferences;
  if (!p.recordRecent || !validTools.has(route)) return;
  const entry = selection
    ? { ...selection, toolRoute: route }
    : {
        id: 'page:' + route,
        title: toolPages.find((page) => page.route === route).title,
        route,
        toolRoute: route,
      };
  recent = [entry, ...recent.filter((old) => old.id !== entry.id)].slice(0, p.recentLimit);
  if (readable && p.startPage === 'last' && remembersLastTool(storedPreferences)) {
    const before = read(LAST_KEY);
    const next = normalizedTarget(entry.route) || route;
    if (before !== undefined) storedLastTool = write(LAST_KEY, next) ? next : before;
  }
  emit('arg:collectionschange');
}
export function initialRoute() {
  const p = getPreferences();
  if (p.startPage !== 'last') return p.startPage;
  if (!p.recordRecent) return 'home';
  const latest = read(LAST_KEY);
  if (latest !== undefined) storedLastTool = latest;
  return normalizedTarget(storedLastTool) || 'home';
}
export function exportPreferences() {
  return JSON.stringify(
    {
      format: 'arg-tool-preferences',
      version: 2,
      preferences: getPreferences(),
      favorites: [...favorites()],
    },
    null,
    2,
  );
}
export function parsePreferencesBackup(text) {
  if (typeof text !== 'string' || text.length > 65536) throw Error('设置文件超过 64 KB。');
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw Error('设置文件不是有效 JSON。');
  }
  if (data?.format !== 'arg-tool-preferences' || ![1, 2].includes(data.version))
    throw Error('不是支持的工具箱设置文件。');
  const skipStart = targets?.isLocked?.(data.preferences?.startPage) === true;
  const next = validatePreferences(
    skipStart ? { ...data.preferences, startPage: 'home' } : data.preferences,
    { strict: true },
  );
  if (
    !Array.isArray(data.favorites) ||
    data.favorites.length > (targets?.limit || validTools.size) ||
    data.favorites.some((id) => !validTarget(id) && !targets?.isLocked?.(id))
  )
    throw Error('收藏列表包含无效工具。');
  const skipped = data.favorites.filter((id) => targets?.isLocked?.(id)).length;
  return {
    preferences: next,
    favorites: normalizeFavorites(data.favorites),
    ...(skipStart || skipped ? { locked: { startPage: skipStart, favorites: skipped } } : {}),
  };
}
function persistTogether(changes) {
  // Each Storage write is atomic for one key. Restore earlier keys in reverse
  // order on failure, including removing any keys we just created.
  const undo = [];
  try {
    for (const [key, value] of changes) {
      if (value === undefined) continue;
      const before = localStorage.getItem(key);
      if (before === value) continue;
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
      undo.push([key, before, value]);
    }
  } catch {
    let restored = true;
    for (const [key, before, value] of undo.reverse()) {
      try {
        // A simultaneous edit in a different tab takes precedence over undo.
        if (localStorage.getItem(key) !== value) {
          restored = false;
          continue;
        }
        if (before === null) localStorage.removeItem(key);
        else localStorage.setItem(key, before);
      } catch {
        restored = false;
      }
    }
    return restored ? 'unchanged' : 'incomplete';
  }
  return 'saved';
}
export function importPreferences(text, { skipLocked = false } = {}) {
  const next = parsePreferencesBackup(text);
  if (next.locked && !skipLocked) throw Error('备份中有尚未解锁的工具，请确认是否跳过它们。');
  const encoded = JSON.stringify(next.preferences);
  const stored = read(PREFERENCES_KEY);
  if (stored === undefined) throw Error('未能读取原设置，已保留原有内容。请检查浏览器储存权限。');
  const last = recentChange(next.preferences, stored);
  // Do not publish a partial import to the UI, the recent list or favorites.
  const outcome = persistTogether([
    [PREFERENCES_KEY, encoded],
    [FAVORITES_KEY, JSON.stringify(next.favorites)],
    [LAST_KEY, last],
  ]);
  if (outcome !== 'saved') {
    if (outcome === 'incomplete') {
      refreshPreferences(true);
      refreshFavorites(true);
      applyPreferences();
      throw Error('导入失败，浏览器未能完全恢复原设置。请检查储存空间并从备份恢复。');
    }
    throw Error('未能导入设置与收藏，已保留原有内容。请检查浏览器储存权限和剩余空间。');
  }
  preferences = next.preferences;
  storedPreferences = encoded;
  if (last !== undefined) storedLastTool = last;
  pendingPreferences = {};
  pendingStyleEdits = undefined;
  sessionFavorites = new Set(next.favorites);
  storedFavorites = JSON.stringify(next.favorites);
  unsavedFavorites = false;
  applyPreferences();
  return true;
}
export function initPreferences() {
  if (installed) return;
  installed = true;
  lightScheme = window.matchMedia?.('(prefers-color-scheme: light)');
  lightScheme?.addEventListener?.('change', () => {
    if (getPreferences().colorMode === 'system') apply();
  });
  apply();
  // Forgetting a startup target is independent of clearing each tab's session history.
  const clearSession = () => {
    recent = [];
    emit('arg:collectionschange');
  };
  try {
    if (window.BroadcastChannel) {
      recentChannel = new window.BroadcastChannel(RECENT_CHANNEL);
      recentChannel.onmessage = ({ data }) => {
        if (data === 'clear') clearSession();
      };
    }
  } catch {
    // Restricted contexts may still provide storage events.
  }
  window.addEventListener('storage', (event) => {
    if (event.key === null || (event.key === RECENT_CHANNEL && event.newValue === 'clear'))
      clearSession();
    if (event.key === PREFERENCES_KEY || event.key === null) {
      refreshPreferences();
      applyPreferences();
    }
    if (event.key === FAVORITES_KEY || event.key === null) {
      refreshFavorites();
      emit('arg:collectionschange');
    }
  });
}
