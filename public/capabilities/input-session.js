// Clues are shared only in this module's caller-owned memory. No preferences,
// browser storage, URLs, result views or automatic byte/text conversions belong
// to this boundary.
const MAX_BYTES = 32 * 1024 * 1024;
const nativeTextTasks = new Set([
  'native:ascii',
  'native:utf8',
  'native:codepoint',
  'native:radix',
  'native:a1z26',
  'native:roman',
  'native:invisible',
  'native:invisible-clean',
]);
const encodingGroups = new Set(['charset', 'radix', 'base', 'webencoding', 'binaryencoding']);
const textSources = new Set(['text', 'hex', 'base64']);

export function inputCompatibility(entry) {
  if (!entry || entry.type !== 'transform') return null;
  if (nativeTextTasks.has(entry.taskId || entry.id)) return 'text-conversion';
  if (entry.group === 'special-encoding') return 'text-conversion';
  const target = entry.open;
  if (target?.kind === 'operation' && encodingGroups.has(target.group)) return 'text-conversion';
  return null;
}

// Typed source data stays typed: a hex/base64 editor is not ordinary Unicode
// text, and a file or explicit continued-result byte input is never decoded.
function inputView(value) {
  if (typeof value === 'string') value = { kind: 'text', source: 'text', text: value };
  if (!value || typeof value !== 'object') return null;
  if (value.kind === 'text' && textSources.has(value.source) && typeof value.text === 'string') {
    // At most three UTF-8 bytes per UTF-16 code unit. Only large borderline
    // strings need a temporary encoding to check the exact byte budget.
    if (
      value.text.length > MAX_BYTES ||
      (value.text.length * 3 > MAX_BYTES &&
        new TextEncoder().encode(value.text).byteLength > MAX_BYTES)
    )
      return null;
    return { kind: 'text', source: value.source, text: value.text };
  }
  if (value.kind === 'bytes' && value.source === 'result') {
    const bytes =
      value.bytes instanceof Uint8Array
        ? value.bytes
        : value.bytes instanceof ArrayBuffer
          ? new Uint8Array(value.bytes)
          : null;
    if (!bytes || bytes.byteLength > MAX_BYTES) return null;
    return { kind: 'bytes', source: 'result', bytes };
  }
  if (
    value.kind === 'file' &&
    value.source === 'file' &&
    typeof File !== 'undefined' &&
    value.file instanceof File &&
    value.file.size <= MAX_BYTES
  )
    return { kind: 'file', source: 'file', file: value.file };
  return null;
}

function snapshot(input) {
  return input?.kind === 'bytes' ? { ...input, bytes: new Uint8Array(input.bytes) } : input;
}

export function normalizeInputSource(value) {
  return snapshot(inputView(value));
}

export function sameInput(a, b) {
  if (!a || !b || a.kind !== b.kind || a.source !== b.source) return false;
  if (a.kind === 'text') return a.text === b.text;
  if (a.kind === 'file') return a.file === b.file;
  if (a.kind !== 'bytes' || a.bytes.length !== b.bytes.length) return false;
  if (a.bytes === b.bytes) return true;
  for (let i = 0; i < a.bytes.length; i++) if (a.bytes[i] !== b.bytes[i]) return false;
  return true;
}

function readInput(controller) {
  const read = controller?.getInputModel || controller?.getInput;
  return typeof read === 'function' ? inputView(read.call(controller)) : null;
}

export function createInputSession() {
  const inputs = new Map();
  function capture(entry, controller) {
    const family = inputCompatibility(entry);
    if (!family) return false;
    const input = readInput(controller);
    if (!input) return false;
    const stored = inputs.get(family);
    const owner = entry.taskId || entry.id;
    // A panel that declined the incoming file or typed bytes still displays
    // its *previous* draft. Only an edit there may replace the shared source.
    const declined = stored?.declined.get(controller);
    if (declined?.owner === owner && sameInput(input, declined.draft)) return false;
    if (input.kind === 'text' && input.text === '' && stored && stored.owner !== owner)
      return false;
    // Rejecting a source in a second editor must not forget the first editor's
    // stale draft. Keep those snapshots only as long as their controller lives.
    const refusals = stored?.declined || new WeakMap();
    refusals.delete(controller);
    inputs.set(family, {
      owner,
      origin: controller,
      input: sameInput(input, stored?.input) ? stored.input : snapshot(input),
      declined: refusals,
    });
    return true;
  }
  function peek(entry) {
    const stored = inputs.get(inputCompatibility(entry));
    return stored ? snapshot({ ...stored.input }) : null;
  }
  function adopt(entry, controller) {
    // The owner still holds its own input, including any edits made since
    // capture. Replaying it on return would discard its result and byte origin.
    const stored = inputs.get(inputCompatibility(entry));
    if (stored && stored.owner === (entry.taskId || entry.id) && stored.origin === controller)
      return true;
    if (!stored || !controller) return false;
    const write = controller.adoptInput || controller.adopt;
    const owner = entry.taskId || entry.id;
    const draft = readInput(controller);
    // Returning via another compatible editor must not replay an identical
    // typed source, which would erase this controller's completed result.
    if (
      typeof write !== 'function' ||
      (!sameInput(draft, stored.input) && write.call(controller, peek(entry)) !== true)
    ) {
      if (draft) stored.declined.set(controller, { owner, draft: snapshot(draft) });
      return false;
    }
    stored.owner = owner;
    stored.origin = controller;
    stored.declined.delete(controller);
    return true;
  }
  return { capture, adopt, peek, clear: () => inputs.clear() };
}
