import { toolPages } from '../navigation.js';
import { resolveCapability } from './registry.js';
import { capabilityRoute } from './routes.js';
import { selectPanelTask } from './task-selection.js';
import { ANALYSIS_CAPABILITY } from './analysis-access.js';

// Only public registry identities may enter preferences. Inputs and arbitrary
// query parameters never survive this projection; legacy page keys still load.
export function createPreferenceTargets(registry) {
  const legacy = new Map(toolPages.map((page) => [page.route, page]));
  const discovery = registry.byId.get(ANALYSIS_CAPABILITY);
  const locked = new Set(
    discovery?.listed === false ? [discovery.route, capabilityRoute(discovery)] : [],
  );
  const target = (resolved) => {
    const { entry, op, direction } = resolved;
    if (!entry || entry.listed === false) return null;
    return {
      id: entry.id,
      title: entry.title,
      route: capabilityRoute(entry, op, direction),
      toolRoute: entry.open.panel,
    };
  };
  function resolve(value) {
    if (typeof value !== 'string' || value.length > 2048) return null;
    if (locked.has(value)) return null;
    if (legacy.has(value))
      return (
        target(selectPanelTask(registry, value)) || {
          ...legacy.get(value),
          id: 'page:' + value,
          toolRoute: value,
        }
      );
    const [path, query, ...rest] = value.split('?');
    if (!query || rest.length) return null;
    const params = new URLSearchParams(query),
      keys = [...params.keys()];
    if (
      new Set(keys).size !== keys.length ||
      keys.some((key) => !['task', 'op', 'dir', 'view'].includes(key)) ||
      !params.has('task')
    )
      return null;
    const resolved = resolveCapability(
      registry,
      params.get('task'),
      params.get('op') || undefined,
      params.get('dir') || undefined,
      params.get('view') || undefined,
    );
    const result = target(resolved);
    if (!result) return null;
    const canonical = new URLSearchParams(result.route.split('?')[1]);
    if (
      path !== result.route.split('?')[0] ||
      keys.some((key) => canonical.get(key) !== params.get(key))
    )
      return null;
    return result;
  }
  const options = registry.entries
    .filter((entry) => entry.listed !== false && entry.category !== 'knowledge')
    .map((entry) => target(resolveCapability(registry, entry.id)));
  // Favorites on different panels repeatedly request these same public routes.
  // Cache only catalogue-owned identities, scoped to this registry (including lock state).
  const known = new Map(options.map((option) => [option.route, option]));
  function resolveKnown(value) {
    if (known.has(value)) return { ...known.get(value) };
    const item = resolve(value);
    if (item && legacy.has(value)) known.set(value, item);
    return item;
  }
  return {
    resolve: resolveKnown,
    isLocked: (value) => typeof value === 'string' && locked.has(value),
    options,
    limit: registry.entries.length + legacy.size,
  };
}
