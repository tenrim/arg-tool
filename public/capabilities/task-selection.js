import { resolveCapability } from './registry.js';
import { capabilityRoute } from './routes.js';

// Collection identity is the public workspace; the destination still retains
// its actual member/direction. A shared DOM panel is not a tool identity.
export function recentToolSelection(
  registry,
  { taskId, capabilityId, operation, direction: requestedDirection } = {},
) {
  const { entry, op, direction } = resolveCapability(
    registry,
    taskId || capabilityId,
    operation,
    requestedDirection,
  );
  if (!entry || entry.listed === false) return null;
  return {
    id: entry.id,
    title: entry.title,
    route: capabilityRoute(entry, op, direction),
    toolRoute: entry.open.panel,
  };
}

export function panelTaskTitle(registry, panel, capabilityId) {
  if (panel === 'knowledge') return '科普';
  return (registry.byId.get(capabilityId) || selectPanelTask(registry, panel).entry)?.title;
}

// These bookmarks predate the current panel / task split. Other group links
// still carry a real route on the task, a topic member or an operation.
const formerPaths = new Map([
  ['text', 'native:cyberchef'],
  ['pipeline', 'native:cyberchef'],
  ['instruments', 'native:audio-play'],
  ['qrrepair', 'native:image-qr'],
  ['file/hex', 'native:hex-editor'],
  // Numeric primitives moved into recipes. The only standalone operation
  // remaining on the old panel (Analyse UUID) cannot represent either group.
  ['mathlab/maths', 'native:qalculate'],
  ['mathlab/units', 'native:units-everyday'],
]);

function isTool(entry) {
  return entry && entry.listed !== false && entry.category !== 'knowledge';
}

function groupSelection(registry, path) {
  for (const entry of registry.entries) {
    if (!isTool(entry)) continue;
    const member = entry.variants?.find((item) => item.route === path);
    if (member) return resolveCapability(registry, entry.id, undefined, undefined, member.id);
    if (entry.topicKind === 'operation') {
      const op = entry.sourceOperationIds.find(
        (id) => registry.operationTargets.get(id)?.route === path,
      );
      if (op) return resolveCapability(registry, entry.id, op);
    } else if (entry.route === path) return resolveCapability(registry, entry.id);
  }
  return {};
}

// Only a bare panel has no explicit destination. It may restore a remembered
// task identity; controllers retain private input.
export function selectPanelTask(registry, path, { remembered, operation } = {}) {
  if (formerPaths.has(path)) {
    const selection = resolveCapability(registry, formerPaths.get(path));
    return isTool(selection.entry) ? selection : {};
  }
  if (path.includes('/')) return groupSelection(registry, path);
  const panel = path;
  const entries = registry.entries.filter(
    (entry) =>
      isTool(entry) &&
      (entry.open.panel === panel || entry.variants?.some((member) => member.open.panel === panel)),
  );
  const previous =
    remembered &&
    resolveCapability(
      registry,
      remembered.id,
      remembered.op,
      remembered.direction,
      remembered.variant,
    );
  if (
    previous?.entry?.open.panel === panel &&
    entries.some((entry) => entry.id === previous.entry.id)
  )
    return previous;
  // A topic can span real controllers. A bare panel route must select that
  // panel's member, not redirect to the first member's unrelated controller.
  const direct = resolveCapability(registry, 'native:' + panel);
  if (direct.entry?.open.panel === panel && entries.some((entry) => entry.id === direct.entry.id))
    return direct;
  const native =
    entries.find((entry) => entry.id === 'native:' + panel) ||
    entries.find((entry) => entry.open.kind === 'native');
  const owner = registry.byOperation.get(operation);
  const entry = native || (entries.some((entry) => entry.id === owner?.id) && owner) || entries[0];
  return entry
    ? resolveCapability(
        registry,
        entry.id,
        entry === owner ? operation : undefined,
        undefined,
        entry.open.panel === panel
          ? undefined
          : entry.variants?.find((member) => member.open.panel === panel)?.id,
      )
    : {};
}
