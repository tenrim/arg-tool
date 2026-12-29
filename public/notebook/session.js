import { appendResult, newNote, noteTitle, validateNote } from './model.js';
import { cloneNote } from './management.js';

// One live note. The UI supplies the current editor values, and only this
// session advances the draft's revision after a successful store transaction.
export function createNotebookSession({
  store,
  readDraft,
  onSelect,
  onReplace,
  onCommit,
  onDirty,
  report,
}) {
  let active = null,
    dirty = false,
    editRevision = 0,
    timer,
    saveTail = Promise.resolve(),
    actionTail = Promise.resolve(),
    disposed = false;

  // Save requests have their own tail because an action can itself await a
  // flush. Navigation and graphics can enqueue another action, so run them
  // only after releasing the action queue.
  function enqueue(work) {
    const pending = actionTail.then(() => {
      if (!disposed) return work();
    });
    actionTail = pending.catch(() => {});
    return pending;
  }
  function action(work) {
    return enqueue(work).catch(reportIfMounted);
  }
  function reportIfMounted(error) {
    if (!disposed) report(error);
  }
  function conflict(message) {
    const error = Error(message);
    error.name = 'NoteConflictError';
    reportIfMounted(error);
  }
  function after(work, next) {
    return enqueue(work)
      .then((value) => {
        if (!disposed) return next(value);
      })
      .catch(reportIfMounted);
  }
  function capture() {
    if (!active) return null;
    const { title, markdown } = readDraft();
    active = {
      ...active,
      title: noteTitle(title.trim()) || '未命名笔记',
      markdown: markdown ?? active.markdown,
      updated: dirty ? new Date().toISOString() : active.updated,
    };
    return active;
  }
  function markDirty() {
    if (!active || disposed) return;
    dirty = true;
    editRevision++;
    onDirty();
    clearTimeout(timer);
    timer = setTimeout(() => flush().catch(reportIfMounted), 250);
  }
  function flush() {
    if (disposed) return saveTail;
    clearTimeout(timer);
    saveTail = saveTail
      .catch(() => {})
      .then(async () => {
        while (active && dirty) {
          const target = disposed ? active : capture(),
            revision = editRevision;
          validateNote(target);
          const saved = await store.save(target, { mustExist: true });
          if (active?.id !== saved.id) return;
          // A keystroke during the write belongs to the next revision. Only
          // advance the lock and history, never replace the newer editor text.
          active.revision = saved.revision;
          active.history = saved.history;
          if (revision === editRevision) dirty = false;
          if (!disposed) onCommit(saved, { autosave: true });
        }
      });
    return saveTail;
  }

  async function select(note, options) {
    // File reads, imports and opening links may all outlast another keystroke.
    while (active && dirty && !disposed) await flush();
    if (disposed) return;
    if (!note) throw Error('笔记已被删除，请重新选择。');
    if (active?.id === note.id && active.revision > note.revision) note = active;
    active = structuredClone(note);
    dirty = false;
    editRevision++;
    await onSelect(active, options);
  }
  async function read(id) {
    let note;
    do {
      await flush();
      if (disposed) return;
      note = await store.get(id);
    } while (active && dirty && !disposed);
    if (!disposed) return note;
  }
  async function focus(id, drawingId) {
    const note = await read(id);
    if (disposed) return;
    if (!note) throw Error('所属笔记已被删除。');
    await select(note, { deferEditor: true, drawingId });
  }
  async function create() {
    await flush();
    if (disposed) return;
    const saved = await store.save(newNote());
    if (disposed) return;
    onCommit(saved);
    await select(saved);
  }
  async function saveCopy() {
    if (!active || !dirty) return;
    const revision = editRevision,
      copy = await store.save(cloneNote(capture()));
    if (disposed) return;
    onCommit(copy);
    if (revision !== editRevision) return false;
    dirty = false;
    await select(copy);
    return true;
  }
  // A lookup in another tab's updated index may outlast a keystroke or a
  // selection change. Only the same, still-clean document can be released.
  function releaseSelection(expected) {
    if (disposed || !active || active !== expected || dirty) return false;
    clearTimeout(timer);
    active = null;
    editRevision++;
    return true;
  }
  async function remove(id) {
    if (!id || active?.id !== id) throw Error('当前笔记已切换，请重新选择后再删除。');
    await flush();
    if (disposed) return false;
    if (active?.id !== id) throw Error('当前笔记已切换，请重新选择后再删除。');
    const revision = editRevision;
    await store.remove(active);
    if (disposed || active?.id !== id) return false;
    if (revision !== editRevision) {
      conflict('笔记已移入回收站。删除期间的修改仍在本窗口，请另存草稿副本。');
      return false;
    }
    return releaseSelection(active);
  }
  async function attach(id, results) {
    if (disposed || !id || active?.id !== id) return;
    let next = capture();
    for (const data of results)
      next = appendResult(next, data, { title: data.name, tool: '本地附件' });
    active = next;
    onReplace(active);
    markDirty();
    await flush();
  }

  // Tool captures and graphic edits use the same lock as the active editor.
  // Re-read the destination inside the queue and validate leases in mutate()
  // so a failed read or cancelled operation never writes a partial result.
  function update(
    id,
    mutate,
    {
      title = '未命名笔记',
      checkpoint = false,
      missing = '所属笔记已被删除。',
      conflict:
        conflictMessage = '保存图稿时正文也发生了修改。当前正文草稿已保留，请先导出，再重新打开笔记。',
    } = {},
  ) {
    return enqueue(async () => {
      let revision, note;
      do {
        await flush();
        if (disposed) return;
        revision = editRevision;
        note = id ? await store.get(id) : newNote(title);
        if (disposed) return;
      } while (id && active?.id === id && revision !== editRevision);
      if (!note) throw Error(missing);
      const saved = await store.save(mutate(structuredClone(note)), {
        checkpoint,
        mustExist: !!id,
      });
      if (disposed) return;
      if (active?.id === saved.id) {
        if (revision === editRevision) {
          active = saved;
          dirty = false;
          onReplace(active);
        } else conflict(conflictMessage);
      }
      onCommit(saved);
      return saved;
    });
  }

  return {
    action,
    after,
    capture,
    markDirty,
    flush,
    select,
    read,
    focus,
    create,
    saveCopy,
    releaseSelection,
    remove,
    attach,
    update,
    current: () => active,
    hasDraft: () => dirty,
    destroy() {
      if (disposed) return saveTail;
      // Freeze the last accepted input before Vditor is removed. A pending
      // write can finish and advance its lock without touching detached UI.
      if (dirty) {
        capture();
        flush();
      }
      disposed = true;
      clearTimeout(timer);
      return saveTail;
    },
  };
}
