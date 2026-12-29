import {
  validateNote,
  noteSummary,
  withHistory,
  MAX_NOTES,
  MAX_BACKUP,
  newId,
  parseBackupPart,
} from './model.js';
import { searchableText, cloneImportedNotes } from './management.js';
export const DB_NAME = 'mist-notebook-v1';
export function createNotebookStore(factory) {
  let opening;
  function open() {
    if (opening) return opening;
    opening = new Promise((resolve, reject) => {
      let backend;
      try {
        backend = factory === undefined ? globalThis.indexedDB : factory;
      } catch {
        reject(Error('浏览器禁止访问本机笔记存储，请检查网站存储权限。'));
        return;
      }
      if (!backend) {
        reject(Error('浏览器无法使用本机笔记存储。'));
        return;
      }
      const req = backend.open(DB_NAME, 3);
      let finished = false;
      const timer = setTimeout(() => {
        finished = true;
        reject(Error('笔记存储被其他窗口占用，请关闭旧窗口后重试。'));
      }, 5000);
      req.onupgradeneeded = (event) => {
        const db = req.result,
          notes = db.objectStoreNames.contains('notes')
            ? req.transaction.objectStore('notes')
            : db.createObjectStore('notes', { keyPath: 'id' });
        const index = db.objectStoreNames.contains('note-index')
          ? req.transaction.objectStore('note-index')
          : db.createObjectStore('note-index', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('workspace'))
          db.createObjectStore('workspace', { keyPath: 'id' });
        // Upgrade atomically, one old record at a time; original bytes never change.
        if (event.oldVersion < 2) {
          const cursor = notes.openCursor();
          cursor.onsuccess = () => {
            const row = cursor.result;
            if (row) {
              index.put(noteSummary(row.value));
              row.continue();
            }
          };
        }
      };
      req.onerror = () => {
        clearTimeout(timer);
        reject(req.error);
      };
      req.onsuccess = () => {
        clearTimeout(timer);
        if (finished) {
          req.result.close();
          return;
        }
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          opening = null;
        };
        resolve(db);
      };
    }).catch((error) => {
      opening = null;
      throw error;
    });
    return opening;
  }
  async function transaction(mode, body, names = ['notes', 'note-index']) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(names, mode),
        store = tx.objectStore(names[0]),
        index = names.includes('note-index') ? tx.objectStore('note-index') : null;
      let result, error;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(error || tx.error || Error('笔记未保存，可能空间不足。'));
      tx.onerror = () => {};
      const fail = (e) => {
        error = e;
        try {
          tx.abort();
        } catch {
          /* already aborted */
        }
      };
      const read = (request, fn) => {
        request.onsuccess = (e) => {
          try {
            fn(e.target.result);
          } catch (error) {
            fail(error);
          }
        };
      };
      try {
        body(
          store,
          (value) => {
            result = value;
          },
          fail,
          read,
          index,
          names.includes('workspace') ? tx.objectStore('workspace') : null,
        );
      } catch (e) {
        fail(e);
      }
    });
  }
  const order = (rows) => rows.sort((a, b) => b.updated.localeCompare(a.updated));
  // Full reads remain explicit for drawing consumers, never note lists.
  const list = () =>
    transaction(
      'readonly',
      (s, done, _fail, read) =>
        read(s.getAll(), (rows) => done(order(rows.filter((n) => !n.deletedAt)))),
      ['notes'],
    );
  const summaries = ({ trash = false, includeDeleted = false } = {}) =>
    transaction(
      'readonly',
      (s, done, _fail, read) =>
        read(s.getAll(), (rows) =>
          done(order(rows.filter((n) => includeDeleted || Boolean(n.deletedAt) === trash))),
        ),
      ['note-index'],
    );
  const search = (query) =>
    transaction(
      'readonly',
      (s, done, _fail, read) => {
        const matches = [],
          term = query.toLocaleLowerCase();
        read(s.openCursor(), (row) => {
          if (!row) {
            done(order(matches));
            return;
          }
          const n = row.value;
          if (!n.deletedAt && searchableText(n).includes(term)) matches.push(noteSummary(n));
          row.continue();
        });
      },
      ['notes'],
    );
  const get = (id, { includeDeleted = false } = {}) =>
    transaction(
      'readonly',
      (s, done, _fail, read) =>
        read(s.get(id), (n) => done(n && (!n.deletedAt || includeDeleted) ? n : undefined)),
      ['notes'],
    );
  // Resolve a part atomically from the database, including the active note.
  // An unchanged editor can be much older than a different window's last save.
  const backupPart = (part) =>
    transaction(
      'readonly',
      (s, done, fail, read) => {
        const records = [];
        for (const summary of part)
          read(s.get(summary.id), (note) => {
            if (!note || note.revision !== summary.revision) {
              fail(Error('笔记在备份准备后发生变化，请重新点击备份全部笔记。'));
              return;
            }
            records.push(note);
          });
        done(records);
      },
      ['notes'],
    );
  const save = (note, options = {}) => {
    validateNote(note);
    if (note.deletedAt) return Promise.reject(Error('请先从回收站恢复笔记。'));
    return transaction('readwrite', (s, done, fail, read, index) =>
      read(s.get(note.id), (old) => {
        if (
          old?.deletedAt ||
          (old?.revision || 0) !== note.revision ||
          (!old && (note.revision > 0 || options.mustExist))
        ) {
          const error = Error('这篇笔记已在其他窗口修改或删除。请另存草稿副本或导出当前内容。');
          error.name = 'NoteConflictError';
          fail(error);
          return;
        }
        read(s.count(), (count) => {
          if (!old && count >= MAX_NOTES) {
            fail(Error('最多保存 500 篇笔记（含回收站），请先备份或清理回收站。'));
            return;
          }
          const saved = validateNote({
            ...withHistory(note, old, options),
            revision: note.revision + 1,
          });
          s.put(saved);
          index.put(noteSummary(saved));
          done(saved);
        });
      }),
    );
  };
  function change(note, kind) {
    return transaction('readwrite', (s, done, fail, read, index) =>
      read(s.get(note.id), (old) => {
        if (
          !old ||
          old.revision !== note.revision ||
          Boolean(old.deletedAt) !== (kind !== 'trash')
        ) {
          fail(Error('笔记已改变，请刷新列表后重试。'));
          return;
        }
        if (kind === 'purge') {
          s.delete(old.id);
          index.delete(old.id);
          done(true);
          return;
        }
        const next = { ...old, revision: old.revision + 1 };
        if (kind === 'trash') next.deletedAt = new Date().toISOString();
        else delete next.deletedAt;
        s.put(next);
        index.put(noteSummary(next));
        done(next);
      }),
    );
  }
  const remove = (note) => change(note, 'trash'),
    restore = (note) => change(note, 'restore'),
    purge = (note) => change(note, 'purge');
  const insertCopies = (notes, bundle) => {
    notes.forEach((n) => validateNote(n));
    return transaction(
      'readwrite',
      (s, done, fail, read, index, workspace) =>
        read(s.count(), (count) => {
          if (count + notes.length > MAX_NOTES) {
            fail(Error('导入后超过 500 篇笔记（含回收站）。'));
            return;
          }
          const insert = (copies) => {
            // A persisted import is never an unsaved, revision-zero document.
            const records = copies.map((n) => (n.revision ? n : { ...n, revision: 1 }));
            for (const n of records) {
              s.add(n);
              index.add(noteSummary(n));
            }
            done(records);
          };
          if (!bundle) return insert(notes);
          // Reserve fresh destination IDs for *all* parts on first import.
          // Persist only this private ID index and its progress, in the same
          // transaction as the notes, so a reload, a second tab or a failed
          // import cannot split one restore into different link namespaces.
          const key = 'restore:' + bundle.id,
            ids = bundle.parts.flat();
          read(workspace.get(key), (row) => {
            const state = row?.value || {
              parts: bundle.parts,
              destinations: ids.map(() => newId()),
              restored: [],
            };
            if (JSON.stringify(state.parts) !== JSON.stringify(bundle.parts))
              throw Error('这份备份与已导入的分批备份不匹配。');
            if (bundle.indexes.some((index) => state.restored.includes(index)))
              throw Error('本批次已导入这一份，请选择其余备份文件。');
            const mapping = new Map(ids.map((id, i) => [id, state.destinations[i]]));
            insert(cloneImportedNotes(notes, mapping));
            state.restored.push(...bundle.indexes);
            if (state.restored.length === bundle.parts.length) workspace.delete(key);
            else workspace.put({ id: key, value: state });
          });
        }),
      bundle ? ['notes', 'note-index', 'workspace'] : ['notes', 'note-index'],
    );
  };
  const importBackup = (input) => {
    const texts = Array.isArray(input) ? input : [input];
    if (
      !texts.length ||
      texts.length > MAX_NOTES ||
      texts.reduce((sum, text) => sum + new TextEncoder().encode(text).length, 0) > MAX_BACKUP
    )
      throw Error('一次导入最多 500 个备份文件、合计 128 MB。');
    const parts = texts.map(parseBackupPart),
      bundle = parts[0].bundle;
    if (
      parts.some(
        (part) =>
          part.bundle?.id !== bundle?.id ||
          JSON.stringify(part.bundle?.parts) !== JSON.stringify(bundle?.parts),
      )
    )
      throw Error('请选择同一批次的备份文件。');
    const notes = parts.flatMap((part) => part.notes);
    if (notes.length > MAX_NOTES || new Set(notes.map((n) => n.id)).size !== notes.length)
      throw Error('导入的备份包含重复笔记或超过 500 篇。');
    // Legacy files carry no batch ID. Only explicitly selected files can
    // safely be treated as one namespace; never match unrelated imports.
    return bundle
      ? insertCopies(notes, { ...bundle, indexes: parts.map((part) => part.bundle.index) })
      : insertCopies(cloneImportedNotes(notes));
  };
  const usage = async () => {
    const rows = await summaries({ includeDeleted: true });
    return {
      notes: rows.filter((n) => !n.deletedAt).length,
      trash: rows.filter((n) => n.deletedAt).length,
      assets: rows.reduce((n, r) => n + r.assetCount, 0),
      bytes: rows.reduce((n, r) => n + r.byteSize, 0),
    };
  };
  const saveMany = (records) => {
    records.forEach((n) => validateNote(n));
    return transaction('readwrite', (s, done, fail, read, index) => {
      const result = [];
      for (const n of records)
        read(s.get(n.id), (old) => {
          if (!old || old.deletedAt || old.revision !== n.revision) {
            fail(Error('笔记已变化，批量操作未执行，请重新打开。'));
            return;
          }
          const saved = validateNote({
            ...withHistory(n, old, { checkpoint: true }),
            revision: n.revision + 1,
            updated: new Date().toISOString(),
          });
          s.put(saved);
          index.put(noteSummary(saved));
          result.push(saved);
          if (result.length === records.length) done(result);
        });
      if (!records.length) done([]);
    });
  };
  const workspaceGet = (id) =>
    transaction('readonly', (s, done, _f, read) => read(s.get(id), (row) => done(row?.value)), [
      'workspace',
    ]);
  const workspaceSet = (id, value) =>
    transaction(
      'readwrite',
      (s, done) => {
        s.put({ id, value });
        done(true);
      },
      ['workspace'],
    );
  return {
    list,
    summaries,
    usage,
    search,
    get,
    backupPart,
    save,
    saveMany,
    workspaceGet,
    workspaceSet,
    remove,
    restore,
    purge,
    importCopies: (notes) => insertCopies(notes),
    importBackup,
    close: async () => {
      if (opening) (await opening).close();
      opening = null;
    },
  };
}
