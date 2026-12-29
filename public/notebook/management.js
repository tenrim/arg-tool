import { newId, noteTitle, validateNote, escapeMarkdown, rebindNoteLinks } from './model.js';
import { mapAttachmentURLs } from './references.js';
import {
  drawingsIn,
  decodeDrawing,
  encodeDrawing,
  isDrawing,
  putDrawing,
  nextDrawingVersion,
} from '../graphics/model.js';

export function searchableText(note) {
  const parts = [note.title, note.markdown, note.folder || '', ...(note.tags || [])];
  for (const asset of note.assets) {
    parts.push(asset.name);
    if (isDrawing(asset)) {
      try {
        const d = decodeDrawing(asset);
        parts.push(d.title);
        if (d.kind === 'whiteboard') parts.push(...d.scene.elements.map((e) => e.text || ''));
        else {
          const walk = (n) => {
            parts.push(
              n.topic,
              n.note || '',
              ...(n.tags || []).map((t) => (typeof t === 'string' ? t : t.text)),
            );
            (n.children || []).forEach(walk);
          };
          walk(d.scene.nodeData);
        }
      } catch {
        /* Original invalid attachment remains downloadable. */
      }
    } else if (/^text\//.test(asset.mime)) parts.push(new TextDecoder().decode(asset.bytes));
  }
  return parts.join('\n').toLocaleLowerCase();
}
export function sortNotes(notes, { folder = '', tag = '', sort = 'updated' } = {}) {
  return notes
    .filter((n) => (!folder || n.folder === folder) && (!tag || (n.tags || []).includes(tag)))
    .sort(
      (a, b) =>
        Number(!!b.pinned) - Number(!!a.pinned) ||
        (sort === 'title'
          ? a.title.localeCompare(b.title, 'zh-CN')
          : sort === 'created'
            ? b.created.localeCompare(a.created)
            : sort === 'manual'
              ? (a.order || 0) - (b.order || 0)
              : b.updated.localeCompare(a.updated)),
    );
}
export function cloneNote(
  note,
  { imported = false, mapping = new Map([[note.id, newId()]]) } = {},
) {
  const next = structuredClone(note),
    id = mapping.get(note.id);
  next.id = id;
  const suffix = imported ? '（导入）' : '（副本）';
  next.title =
    imported && note.title.length + suffix.length > 120
      ? note.title
      : noteTitle(note.title, suffix);
  next.revision = 0;
  next.created = next.updated = new Date().toISOString();
  for (const old of next.history || []) old.id = id;
  return validateNote(rebindNoteLinks(next, mapping));
}
export function cloneImportedNotes(notes, mapping = new Map(notes.map((n) => [n.id, newId()]))) {
  return notes.map((n) => cloneNote(n, { imported: true, mapping }));
}
export function restoreNoteVersion(note, version) {
  const next = {
    ...structuredClone(version),
    revision: note.revision,
    updated: new Date().toISOString(),
    history: note.history,
  };
  const current = new Map(drawingsIn(note).map(({ drawing }) => [drawing.id, drawing.revision]));
  const assets = new Map(next.assets.map((asset) => [asset.id, asset]));
  for (const { drawing } of drawingsIn(next)) {
    const revision = Math.max(drawing.revision, current.get(drawing.id) || 0);
    assets.get(drawing.id).bytes = encodeDrawing(nextDrawingVersion(drawing, revision));
  }
  return validateNote(next);
}
export function removeAsset(note, id) {
  const next = structuredClone(note),
    entry = drawingsIn(next).find((e) => e.drawing.id === id || e.drawing.previewId === id),
    ids = new Set(entry ? [entry.drawing.id, entry.drawing.previewId] : [id]);
  next.assets = next.assets.filter((a) => !ids.has(a.id));
  next.markdown = mapAttachmentURLs(
    next.markdown,
    new Map([...ids].map((i) => ['notebook-asset:' + i, null])),
  );
  // Only exact attachment destinations change; literal puzzle text stays intact.
  return validateNote(next);
}
export function copyDrawing(note, id, target, { move = false } = {}) {
  const entry = drawingsIn(note).find((e) => e.drawing.id === id);
  if (!entry) throw Error('图稿不存在。');
  const drawing = {
    ...entry.drawing,
    id: newId(),
    previewId: newId(),
    revision: 0,
    title: move ? entry.drawing.title : noteTitle(entry.drawing.title, '（副本）'),
  };
  const preview = note.assets.find((a) => a.id === entry.drawing.previewId)?.bytes;
  return putDrawing(target, drawing, { preview, expectedRevision: 0 }).note;
}
export const noteLink = (note) => `[${escapeMarkdown(note.title)}](notebook-note:${note.id})`;
export function noteLinks(note) {
  const ids = new Set();
  mapAttachmentURLs(note.markdown, {
    get(url) {
      if (url.startsWith('notebook-note:')) ids.add(url.slice('notebook-note:'.length));
    },
  });
  return [...ids];
}
