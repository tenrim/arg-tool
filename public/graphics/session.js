import { Box } from '../ui/index.js';
import { noteTitle } from '../notebook/model.js';
import { createGraphicEngine } from './engines.js';
import { prepareSource, updatedSource } from './sources.js';
import {
  decodeDrawing,
  DRAWING_MIME,
  drawingName,
  encodeDrawing,
  putDrawing,
  sameDrawingVersion,
} from './model.js';

// Each kind owns one live scene and its undo sessions. Only the injected
// notebook service can commit the editable attachment and its PNG together.
export function createDrawingSession({
  kind,
  host,
  notebook,
  run,
  report,
  onStatus,
  onReady,
  onText,
  onImage,
}) {
  const cache = new Map();
  const session = {
    kind,
    doc: null,
    noteId: null,
    engine: null,
    dirty: false,
    mark,
    rename,
    addSource,
    refreshSource,
    capture,
    flush,
    load,
    activate,
    discard,
    release,
    destroy,
  };
  let revision = 0,
    timer,
    saving = Promise.resolve(),
    serial = 0,
    slot,
    loading,
    disposed = false;

  function mark() {
    if (!session.doc || disposed) return;
    session.dirty = true;
    revision++;
    clearTimeout(timer);
    onStatus('正在保存…');
    timer = setTimeout(() => run(flush), 650);
  }
  function rename(title) {
    if (!session.doc) return;
    session.doc.title = title || drawingName(kind);
    mark();
  }
  async function addSource(source, options) {
    if (!session.engine) await load();
    const engine = session.engine;
    if (!engine) throw Error('编辑器尚未就绪。');
    const { next, outline } = prepareSource(session.doc, source);
    await engine.add(source, { ...options, outline });
    if (engine !== session.engine) return;
    session.doc.sources = next.sources;
    onReady(session);
    mark();
    await flush();
  }
  async function refreshSource(source) {
    const engine = session.engine;
    const note = await notebook.read(source.noteId);
    if (!note) throw Error('关联笔记已删除。');
    if (!engine || engine !== session.engine) return;
    const { next, outline } = updatedSource(kind, source, note);
    await engine.updateSource(next, outline);
    if (engine !== session.engine) return;
    session.doc.sources = session.doc.sources.map((item) => (item.id === source.id ? next : item));
    onReady(session);
    mark();
    await flush();
  }
  function capture() {
    if (!session.doc) return;
    if (session.engine)
      session.doc = {
        ...session.doc,
        scene: session.engine.get(),
        title: noteTitle(session.doc.title.trim()) || drawingName(kind),
      };
    return session.doc;
  }
  function flush() {
    saving = saving
      .catch(() => {})
      .then(async () => {
        while (!disposed && session.dirty && session.noteId && session.doc) await save();
      });
    return saving;
  }
  async function save() {
    clearTimeout(timer);
    const edit = revision,
      id = session.noteId,
      frozen = decodeDrawing({ mime: DRAWING_MIME, bytes: encodeDrawing(capture()) });
    const preview = session.engine ? await session.engine.png() : undefined;
    if (disposed || session.noteId !== id || session.doc?.id !== frozen.id) return;
    let stored;
    await notebook.update(id, (note) => {
      const result = putDrawing(note, frozen, { preview, expectedRevision: frozen.revision });
      stored = result.drawing;
      return result.note;
    });
    if (disposed || session.noteId !== id || session.doc?.id !== stored.id) return;
    // A second edit while rendering or committing needs a new preview and the
    // just-committed version. Never clear dirty for that newer edit.
    session.doc.revision = stored.revision;
    session.doc.changeId = stored.changeId;
    if (revision === edit) {
      session.dirty = false;
      onStatus('已保存到笔记本', 'success');
    }
  }

  async function load() {
    if (disposed || session.engine || !session.doc) return;
    if (loading) return loading;
    const generation = ++serial,
      id = session.doc.id,
      scene = structuredClone(session.doc.scene),
      target = Box({ className: 'graphic-engine-session' });
    slot = target;
    host.append(target);
    onStatus('正在加载本地编辑器…');
    loading = Promise.resolve(
      kind === 'whiteboard' ? notebook.workspaceGet('whiteboard-library') : [],
    )
      .then((library) => {
        if (generation !== serial) return;
        return createGraphicEngine(kind, target, scene, {
          library: library || [],
          saveLibrary: (items) => notebook.workspaceSet('whiteboard-library', items),
          changed: () => {
            if (session.doc?.id === id && slot === target && !disposed) mark();
          },
          onNoteLink: (id) => notebook.show(id).catch(report),
          onText,
          onImage,
          onError: report,
        });
      })
      .then((engine) => {
        if (generation !== serial) {
          engine?.destroy();
          target.remove();
          return;
        }
        session.engine = engine;
        onReady(session);
        if (!session.dirty) onStatus('已保存到笔记本', 'success');
      })
      .catch((error) => {
        if (generation !== serial) return;
        if (!session.engine) {
          target.remove();
          slot = null;
        }
        onStatus(error.message, 'error');
        throw error;
      })
      .finally(() => {
        if (generation === serial) loading = null;
      });
    return loading;
  }

  function drop(item) {
    item.engine?.destroy();
    item.slot?.remove();
  }
  function detach(retain) {
    clearTimeout(timer);
    serial++;
    if (retain && session.engine && session.doc) {
      capture();
      slot.hidden = true;
      cache.set(session.noteId + '/' + session.doc.id, {
        engine: session.engine,
        doc: session.doc,
        slot,
      });
    } else drop({ engine: session.engine, slot });
    slot = loading = session.engine = null;
  }
  async function activate(noteId, doc, { fresh = false } = {}) {
    detach(!fresh);
    const key = noteId + '/' + doc.id,
      cached = cache.get(key);
    cache.delete(key);
    session.doc = doc;
    session.noteId = noteId;
    session.dirty = false;
    revision++;
    if (!cached) return;
    if (fresh || !sameDrawingVersion(cached.doc, doc)) {
      drop(cached);
      return;
    }
    session.engine = cached.engine;
    session.doc = cached.doc;
    slot = cached.slot;
    if (kind === 'whiteboard') {
      const library = await notebook.workspaceGet('whiteboard-library');
      if (slot !== cached.slot) return;
      await cached.engine.setLibrary(library || []);
      if (slot !== cached.slot) return;
    }
    slot.hidden = false;
    onReady(session);
  }
  async function discard() {
    await saving.catch(() => {});
    clearTimeout(timer);
    session.dirty = false;
    revision++;
  }
  function release() {
    detach(false);
    session.doc = session.noteId = null;
    session.dirty = false;
  }
  function destroy() {
    disposed = true;
    release();
    for (const item of cache.values()) drop(item);
    cache.clear();
  }
  return session;
}
