import { OPERATION_KEYWORDS, matchesSearch, searchText } from '../tool-search.js';
import { rankCapabilities } from './search.js';
import { CHEF_OPERATION_PAIRS } from './operation-pairs.js';

// A legacy direction link resolves to its canonical family and that exact
// direction. Alias records are not inventory entries, so coverage stays unique.
export function resolveCapability(registry, id, op, direction, variant) {
  const alias = registry.aliases?.get(id);
  let entry = registry.byId.get(id) || registry.byId.get(alias?.id);
  if (!entry) return { entry: undefined, op: undefined, direction: undefined };
  // Flow-control rows own the original operation inventory, but they are not
  // workspaces. A request to insert one opens the single complete recipe owner.
  // Keep this request transient: ordinary entry into that owner preserves the
  // player's existing recipe instead of resetting it to a default operation.
  const requestedOperation = op || alias?.op;
  const flow = ['chain', 'recipe-only'].includes(entry.mode)
    ? entry
    : entry.id === 'native:cyberchef'
      ? registry.byOperation.get(requestedOperation)
      : null;
  if (['chain', 'recipe-only'].includes(flow?.mode)) {
    const owner = registry.byId.get('native:cyberchef');
    const operation = flow.sourceOperationIds.includes(requestedOperation)
      ? requestedOperation
      : flow.engineName || flow.sourceOperationIds[0];
    if (!owner || owner.listed === false)
      return { entry: undefined, op: undefined, direction: undefined };
    return {
      entry: { ...owner, open: { ...owner.open, kind: 'recipe', operation, sourceMode: 'chain' } },
      op: operation,
      direction: undefined,
    };
  }
  let selectedVariant;
  if (entry.topicKind === 'native' || entry.topicKind === 'mixed') {
    const selected =
      entry.variants.find((item) => item.id === variant) ||
      (!variant &&
        entry.variants.find((item) => item.sourceOperationIds.includes(requestedOperation))) ||
      (!variant && entry.variants.find((item) => item.id === alias?.variant)) ||
      entry.variants[0];
    selectedVariant = selected;
    entry = {
      ...entry,
      variantId: selected.id,
      taskId: selected.id,
      open: selected.open,
      route: selected.route,
      panel: selected.panel,
      directions: selected.directions,
    };
  }
  const operations = selectedVariant?.sourceOperationIds || entry.sourceOperationIds;
  const requested = operations.includes(op)
    ? op
    : operations.includes(alias?.op)
      ? alias.op
      : selectedVariant?.engineName ||
        (selectedVariant ? operations[0] : entry.engineName || operations[0]);
  if (entry.topicKind === 'operation') {
    const source = registry.operationTargets.get(requested);
    if (!source) throw Error('专题缺少真实操作工作区：' + requested);
    entry = { ...entry, open: source, route: source.route, panel: source.panel };
  }
  const nativeDirections = entry.open.nativeDirections || [];
  const requestedDirection = nativeDirections.some((item) => item.id === direction)
    ? direction
    : nativeDirections.some((item) => item.id === alias?.direction)
      ? alias.direction
      : entry.open.preserveSelection
        ? undefined
        : nativeDirections[0]?.id;
  return { entry, op: requested, direction: requestedDirection };
}

export function searchEntries(registry, query, category = '', options = {}) {
  const entries = rankCapabilities(registry.entries, query, category, options);
  if (!String(query).trim()) return entries;
  // A search result is still one family. Its transient direction preference
  // follows only an unambiguous direction-specific name, never shared page
  // vocabulary, and never mutates the registry's default or another search.
  return entries.map((entry) => {
    if (entry.preferredOperation || entry.preferredDirection) return entry;
    const choices = [
        ...new Map(
          [
            ...(entry.actions || entry.directions || []),
            ...(entry.variants || []).flatMap((item) => item.directions || []),
          ].map((item) => [item.op, item]),
        ).values(),
      ],
      term = searchText(query);
    const exact = choices.filter((item) =>
      [item.op, item.label].some((value) => searchText(value) === term),
    );
    const operations = exact.length
      ? exact
      : choices.filter((item) =>
          matchesSearch([item.op, item.label, OPERATION_KEYWORDS[item.op] || ''].join(' '), query),
        );
    const native = (entry.open.nativeDirections || []).filter((item) =>
      matchesSearch([item.label, ...(item.aliases || [])].join(' '), query),
    );
    if (operations.length === 1) return { ...entry, preferredOperation: operations[0].op };
    // Bare algorithm names select their real pair, not another topic member.
    const pair = CHEF_OPERATION_PAIRS.find(
      ([a, b]) =>
        entry.sourceOperationIds.includes(a) &&
        entry.sourceOperationIds.includes(b) &&
        [a, b].some(
          (name) =>
            searchText(
              name
                .replace(/^(?:To|From)\s+/i, '')
                .replace(/\s+(?:Encode|Decode|Encrypt|Decrypt)$/i, ''),
            ) === term,
        ),
    );
    if (pair) return { ...entry, preferredOperation: pair[0] };
    const variants = (entry.variants || [])
      .map((item) => {
        const title = searchText(item.title),
          aliases = (item.aliases || []).map(searchText);
        const score =
          title === term
            ? 8
            : title.startsWith(term)
              ? 7
              : title.includes(term)
                ? 6
                : aliases.includes(term)
                  ? 5
                  : aliases.some((alias) => alias.startsWith(term))
                    ? 4
                    : matchesSearch([item.title, ...(item.aliases || [])].join(' '), query)
                      ? 2
                      : 0;
        return { item, score };
      })
      .filter((item) => item.score)
      .sort((a, b) => b.score - a.score);
    if (variants.length && variants[0].score !== variants[1]?.score) {
      const member = variants[0].item;
      const directions = (member.open.nativeDirections || []).filter((item) =>
        matchesSearch([item.label, ...(item.aliases || [])].join(' '), query),
      );
      return {
        ...entry,
        preferredVariant: member.id,
        ...(directions.length === 1 ? { preferredDirection: directions[0].id } : {}),
      };
    }
    if (!variants.length && entry.variants?.length) {
      const approximate = rankCapabilities(entry.variants, query);
      if (approximate.length === 1) return { ...entry, preferredVariant: approximate[0].id };
    }
    if (native.length === 1) return { ...entry, preferredDirection: native[0].id };
    return entry;
  });
}
