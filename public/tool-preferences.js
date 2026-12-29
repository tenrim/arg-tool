import { presetControls } from './parameter-presets.js';
import { getPreferences } from './preferences.js';

export const TOOL_PARAMETERS_KEY = 'arg.ui.tool-parameters.v1';
const SELECTIONS_KEY = 'arg.ui.tool-selections.v1';
const LIMIT = 131072;
const PARAMETER_AREA = '.ui-conversion-controls,[data-parameter-scope]';
const PARAMETER_CONTROLS =
  '.ui-conversion-controls select,.ui-conversion-controls input,[data-parameter-scope] select,[data-parameter-scope] input';
function read(key) {
  try {
    const raw = localStorage.getItem(key);
    // Only an absent key is an empty collection. A failed read must never
    // turn the next selection or parameter edit into a whole-key replacement.
    if (raw === null) return {};
    if (raw.length > LIMIT) return null;
    const value = JSON.parse(raw);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}
function write(key, value) {
  try {
    const rows = Object.entries(value).slice(-256),
      text = JSON.stringify(Object.fromEntries(rows));
    if (text.length > LIMIT) return false;
    localStorage.setItem(key, text);
    return true;
  } catch {
    return false;
  }
}
export function clearToolPreferences() {
  let saved = true;
  for (const key of [TOOL_PARAMETERS_KEY, SELECTIONS_KEY])
    try {
      localStorage.removeItem(key);
    } catch {
      saved = false;
    }
  return saved;
}
export function rememberedToolSelection(id) {
  if (!getPreferences().rememberParameters) return null;
  // undefined means the route cannot be restored safely. Even if the key is
  // readable again after mounting the form, its fallback must not be saved.
  const rows = read(SELECTIONS_KEY);
  if (!rows) return undefined;
  const value = rows[id];
  // Older byte-codec forms saved these two options as ordinary parameters.
  // Let the registry validate the migrated selection just like any direction.
  if (id === 'native:byte-codecs' && !value?.direction) {
    const parameters = read(TOOL_PARAMETERS_KEY);
    if (!parameters) return undefined;
    const legacy = parameters[id + '|'];
    const codec = legacy?.['byte-codecs-codec'],
      direction = legacy?.['byte-codecs-direction'];
    if (
      (codec || direction) &&
      typeof (codec ?? '') === 'string' &&
      typeof (direction ?? '') === 'string'
    )
      return { direction: (codec || 'base91') + '-' + (direction || 'encode') };
  }
  return value && typeof value === 'object'
    ? Object.fromEntries(
        ['op', 'direction', 'variant']
          .filter((k) => typeof value[k] === 'string' && value[k].length < 256)
          .map((k) => [k, value[k]]),
      )
    : null;
}
export function rememberToolSelection(id, selection) {
  if (!getPreferences().rememberParameters || !id) return;
  const rows = read(SELECTIONS_KEY);
  if (!rows) return;
  rows[id] = Object.fromEntries(
    ['op', 'direction', 'variant']
      .filter((k) => typeof selection[k] === 'string' && selection[k].length < 256)
      .map((k) => [k, selection[k]]),
  );
  write(SELECTIONS_KEY, rows);
}

let presets;
let active = null,
  installed = false,
  restoring = false;
const restored = new Set();
// Picker state belongs to the current page only. Apply the same rule to
// snapshots and to old presets/backups, which may already contain "file".
export function canRememberSource(control, value) {
  if (control.matches('.ct-source')) return ['text', 'hex', 'base64'].includes(value);
  return !(control.id.endsWith('-source') && value === 'file');
}
// Only parameter controls are eligible. Never inspect editor/file contents or
// persist free-form text, credentials, result sources, record/query selectors.
function parameterKey(control, forPreset = false) {
  if (
    !active ||
    !active.panel.contains(control) ||
    !control.closest(PARAMETER_AREA) ||
    control.closest('[hidden]') ||
    control.closest('[data-parameter-presets]')
  )
    return null;
  if (
    !control.matches('select,input[type=number],input[type=range],input[type=checkbox]') ||
    control.disabled ||
    control.multiple
  )
    return null;
  if (
    control.matches('.ct-direction') ||
    active.directions.some((c) => (!forPreset || !c.parameter) && control.matches(c.selector)) ||
    (forPreset && control.matches('select[id$="-direction"]'))
  )
    return null;
  const field = control.closest('[data-ui=field]'),
    label = field?.querySelector('[data-ui=field-label]')?.textContent || '';
  if (
    /password|passphrase|secret|private|nonce|salt|token|\bkey\b|\biv\b|密码|口令|密钥|私钥|令牌|随机种子|初始化向量/i.test(
      control.id + ' ' + control.getAttribute('aria-label') + ' ' + label,
    )
  )
    return null;
  if (!canRememberSource(control, control.value)) return null;
  const key = control.matches('.ct-source')
    ? 'source'
    : field?.hasAttribute('data-arg')
      ? 'arg:' +
        field.dataset.arg +
        ':' +
        [...field.querySelectorAll('input,select')].indexOf(control)
      : control.id;
  return key && key.length <= 160 ? key : null;
}
function optionValue(option) {
  if (!option || option.matches(':disabled')) return undefined;
  return option.dataset.presetValue ?? option.value;
}
function parameter(control, forPreset = false) {
  const key = parameterKey(control, forPreset);
  if (!key) return null;
  const value =
    control.type === 'checkbox'
      ? control.checked
      : control.matches('input[type=number],input[type=range]')
        ? control.valueAsNumber
        : optionValue(control.selectedOptions[0]);
  if (
    value === undefined ||
    (typeof value === 'number' && (!Number.isFinite(value) || !control.validity.valid)) ||
    (typeof value === 'string' && value.length > 256)
  )
    return null;
  return { key, value };
}
function rememberValues(key, patch) {
  const rows = read(TOOL_PARAMETERS_KEY);
  if (!rows) return;
  const values = rows[key];
  rows[key] = {
    ...(values && typeof values === 'object' && !Array.isArray(values) ? values : {}),
    ...patch,
  };
  write(TOOL_PARAMETERS_KEY, rows);
}
export function initToolPreferences() {
  if (installed) return;
  installed = true;
  const updateAvailability = ({ target }) => {
    if (active?.panel.contains(target) && !target.closest('[data-parameter-presets]'))
      presets?.updateAvailability();
  };
  document.addEventListener('input', updateAvailability);
  document.addEventListener('change', updateAvailability);
  document.addEventListener(
    'change',
    (event) => {
      if (restoring || !getPreferences().rememberParameters) return;
      const item = parameter(event.target);
      if (!item) return;
      rememberValues(active.key, { [item.key]: item.value });
    },
    true,
  );
}
export function deactivateToolPreferences() {
  active = null;
  presets?.hide();
}
export function activateToolPreferences(panel, entry, operation) {
  active = {
    panel,
    key: entry.id + '|' + (operation || entry.variantId || ''),
    directions: [...(entry.open.nativeDirections || []), ...(entry.open.operationControls || [])]
      .flatMap((d) => d.controls || [])
      .filter((c) => c.selector),
  };
  presets ||= presetControls({ snapshot: parameterSnapshot, apply: applyParameters });
  const area = panel.querySelector(PARAMETER_AREA);
  if (area)
    presets.activate(
      area,
      active.key,
      area.closest('.ui-conversion')?.querySelector('.ui-conversion-options') || area,
    );
  else presets.hide();
  if (!getPreferences().rememberParameters || restored.has(active.key)) return;
  // The first visit is the initialization even when nothing was stored yet.
  // Replaying another tab's later choices would reset a live result here.
  restored.add(active.key);
  const values = read(TOOL_PARAMETERS_KEY)?.[active.key];
  if (!values || typeof values !== 'object' || Array.isArray(values)) return;
  applyParameters(values, { restoringAutomatically: true });
}
// Called synchronously when the catalogue owner first enables its empty
// selects. Only those controls are new. Replaying the whole form here could
// undo a mode change the user made while the catalogue was loading.
export function restoreLoadedParameters(panel, controls) {
  if (active?.panel !== panel || panel.hidden) return;
  presets?.updateAvailability();
  if (!getPreferences().rememberParameters || !restored.has(active.key)) return;
  const values = read(TOOL_PARAMETERS_KEY)?.[active.key];
  if (!values || typeof values !== 'object' || Array.isArray(values)) return;
  const available = controls.map((control) => parameterKey(control)).filter(Boolean);
  const pending = Object.fromEntries(
    available.filter((key) => Object.hasOwn(values, key)).map((key) => [key, values[key]]),
  );
  applyParameters(pending, { restoringAutomatically: true });
}
export function parameterSnapshot() {
  if (!active) return {};
  return Object.fromEntries(
    [...active.panel.querySelectorAll(PARAMETER_CONTROLS)]
      .map((control) => parameter(control, true))
      .filter(Boolean)
      .map((v) => [v.key, v.value]),
  );
}
export function applyParameters(values, { restoringAutomatically = false } = {}) {
  if (!active) return 0;
  const session = active,
    panel = active.panel;
  const changed = new Set();
  let applied = 0;
  restoring = true;
  try {
    // Re-query each field after change: operation selectors may rebuild children.
    const visited = new Set();
    for (let count = 0; count < 512; count++) {
      const control = [...panel.querySelectorAll(PARAMETER_CONTROLS)].find((c) => {
        const key = parameterKey(c, !restoringAutomatically);
        return key && !visited.has(key) && Object.hasOwn(values, key);
      });
      if (!control) break;
      const key = parameterKey(control, !restoringAutomatically);
      const current = parameter(control, !restoringAutomatically)?.value;
      visited.add(key);
      const value = values[key];
      // Re-entering an already mounted tool must not invalidate a result
      // by replaying the user's own last change.
      if (restoringAutomatically && current === value) continue;
      if (control.type === 'checkbox') {
        if (typeof value !== 'boolean') continue;
        control.checked = value;
      } else if (control.tagName === 'SELECT') {
        if (typeof value !== 'string' || value.length > 256) continue;
        const option = Array.from(control.options).find((o) => optionValue(o) === value);
        if (!option || !canRememberSource(control, option.value)) continue;
        control.selectedIndex = option.index;
      } else {
        if (typeof value !== 'number' || !Number.isFinite(value)) continue;
        // Validate the saved number against today's constraints without losing
        // an unfinished draft or accepting the browser's clamped range value.
        const probe = control.cloneNode(false);
        probe.value = String(value);
        if (probe.valueAsNumber !== value || !probe.validity.valid) continue;
        control.value = String(value);
      }
      applied++;
      changed.add(key);
      if (current === value) continue;
      control.dispatchEvent(new Event('input', { bubbles: true }));
      control.dispatchEvent(new Event('change', { bubbles: true }));
      // A compound selection (codec + direction) may refresh the active
      // selection while its remaining parameters still belong to this form.
      if (session.key !== active?.key || session.panel !== active.panel) break;
    }
  } finally {
    restoring = false;
  }
  if (
    !restoringAutomatically &&
    applied &&
    session.key === active?.key &&
    session.panel === active.panel &&
    getPreferences().rememberParameters
  ) {
    const patch = Object.fromEntries(
      Object.entries(parameterSnapshot()).filter(([key]) => changed.has(key)),
    );
    if (Object.keys(patch).length) rememberValues(session.key, patch);
  }
  return applied;
}
