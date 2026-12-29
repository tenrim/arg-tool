import { mapAttachmentURLs, mapPortableAttachments, standaloneAttachment } from './references.js';
import { textPrefix } from '../handoff/model.js';
import { decodeDrawing, drawingsIn, encodeDrawing, isDrawing } from '../graphics/model.js';
// Notebook documents are private data. No routes, preference storage or UI here.
export const MAX_TEXT = 2 * 1024 * 1024,
  MAX_ASSET = 32 * 1024 * 1024,
  MAX_NOTE = 64 * 1024 * 1024,
  MAX_BACKUP = 128 * 1024 * 1024,
  MAX_NOTES = 500;
const idPattern = /^[a-z0-9-]{1,80}$/i;
const validId = (value) => typeof value === 'string' && idPattern.test(value);
export const newId = () => crypto.randomUUID();
export function noteTitle(title, suffix = '') {
  return textPrefix(title, 120 - suffix.length) + suffix;
}
// The index never contains document text or attachment bytes.
export function noteSummary(note) {
  const historySize = (note.history || []).reduce((sum, n) => sum + noteSummary(n).backupSize, 0);
  return {
    id: note.id,
    title: note.title,
    folder: note.folder || '',
    tags: note.tags || [],
    pinned: !!note.pinned,
    order: note.order || 0,
    created: note.created,
    updated: note.updated,
    revision: note.revision,
    assetCount: note.assets.length,
    byteSize:
      new TextEncoder().encode(note.markdown).length +
      note.assets.reduce((n, a) => n + a.bytes.length, 0),
    backupSize:
      4096 +
      note.markdown.length * 6 +
      note.assets.reduce((n, a) => n + Math.ceil(a.bytes.length / 3) * 4 + 2048, 0) +
      historySize,
    ...(note.deletedAt ? { deletedAt: note.deletedAt } : {}),
  };
}
export function backupGroups(summaries, limit = MAX_BACKUP) {
  const groups = [];
  let group = [],
    size = 1024;
  for (const item of summaries) {
    if (item.backupSize + 1024 > limit)
      throw Error('单篇含历史备份超过 128 MB，请先备份当前状态，并在历史版本中逐份下载。');
    if (size + item.backupSize > limit) {
      groups.push(group);
      group = [];
      size = 1024;
    }
    group.push(item);
    size += item.backupSize;
  }
  if (group.length) groups.push(group);
  return groups;
}
export function newNote(title = '未命名笔记') {
  const now = new Date().toISOString();
  return {
    id: newId(),
    title: noteTitle(title.trim()) || '未命名笔记',
    markdown: '',
    assets: [],
    created: now,
    updated: now,
    revision: 0,
  };
}
export function validateNote(value, nested = false) {
  if (
    value?.deletedAt !== undefined &&
    (typeof value.deletedAt !== 'string' || !Number.isFinite(Date.parse(value.deletedAt)))
  )
    throw Error('回收站记录时间无效。');
  if (
    !value ||
    !validId(value.id) ||
    typeof value.title !== 'string' ||
    value.title.length > 120 ||
    typeof value.markdown !== 'string' ||
    new TextEncoder().encode(value.markdown).length > MAX_TEXT ||
    !Array.isArray(value.assets) ||
    value.assets.length > 100 ||
    !Number.isInteger(value.revision) ||
    value.revision < 0 ||
    ![value.created, value.updated].every(
      (t) => typeof t === 'string' && Number.isFinite(Date.parse(t)),
    )
  )
    throw Error('笔记格式无效，或正文超过 2 MB。');
  let total = new TextEncoder().encode(value.markdown).length;
  const ids = new Set();
  for (const a of value.assets) {
    if (
      !a ||
      !validId(a.id) ||
      ids.has(a.id) ||
      typeof a.name !== 'string' ||
      a.name.length > 180 ||
      typeof a.mime !== 'string' ||
      a.mime.length > 100 ||
      !(a.bytes instanceof Uint8Array) ||
      a.bytes.length > MAX_ASSET
    )
      throw Error('笔记附件无效，或单个附件超过 32 MB。');
    ids.add(a.id);
    total += a.bytes.length;
  }
  if (value.folder !== undefined && (typeof value.folder !== 'string' || value.folder.length > 120))
    throw Error('项目名称最多 120 字。');
  if (
    value.tags !== undefined &&
    (!Array.isArray(value.tags) ||
      value.tags.length > 20 ||
      value.tags.some((t) => typeof t !== 'string' || t.length > 80))
  )
    throw Error('笔记标签最多 20 个，每个最多 80 字。');
  if (
    (value.pinned !== undefined && typeof value.pinned !== 'boolean') ||
    (value.order !== undefined && !Number.isFinite(value.order))
  )
    throw Error('笔记排列无效。');
  if (value.history !== undefined) {
    if (nested === true || !Array.isArray(value.history) || value.history.length > 20)
      throw Error('笔记历史格式无效。');
    let size = 0;
    for (const h of value.history) {
      validateNote(h, true);
      if (h.id !== value.id) throw Error('历史版本归属不符。');
      size += noteSummary(h).byteSize;
    }
    if (size > MAX_NOTE) throw Error('历史版本合计最多 64 MB。');
  }
  if (total > MAX_NOTE) throw Error('单篇笔记及附件最多 64 MB。');
  return value;
}
// A bounded, full snapshot retains original attachment bytes. Frequent typing
// coalesces into five-minute checkpoints; explicit management actions checkpoint.
export function withHistory(note, old, { checkpoint = false } = {}) {
  if (!old) return { ...note, history: note.history || [] };
  const history = [...(old.history || [])],
    last = history.at(-1);
  if (checkpoint || !last || Date.now() - Date.parse(last.updated) >= 300000) {
    const snapshot = { ...old };
    delete snapshot.history;
    history.push(snapshot);
  }
  let size = history.reduce((n, h) => n + noteSummary(h).byteSize, 0);
  while (history.length > 20 || size > MAX_NOTE) {
    size -= noteSummary(history.shift()).byteSize;
  }
  return { ...note, history };
}
export const escapeMarkdown = (value) =>
  String(value)
    .replace(/[\\`*_{}\[\]()<>#+.!|~-]/g, '\\$&')
    .replace(/[\r\n]+/g, ' ');
export function fenced(text) {
  let longest = 2;
  for (const match of text.matchAll(/`+/g)) longest = Math.max(longest, match[0].length);
  const fence = '`'.repeat(longest + 1);
  return fence + 'text\n' + text + '\n' + fence;
}
export function appendResult(
  note,
  data,
  { title = '工具结果', tool = '工具结果', route = '', comment = '' } = {},
) {
  const next = structuredClone(note),
    asset = {
      id: newId(),
      name: data.name || '处理结果.bin',
      mime: data.mime,
      bytes: data.bytes.slice(),
    };
  next.assets.push(asset);
  // Only the registered tool identity can appear in a source link, never input.
  const safeRoute = /^[a-z][\w/-]*(?:\?(?:task|op|dir)=[^#\s]*)?$/.test(route) ? route : '';
  const source = safeRoute ? `[${escapeMarkdown(tool)}](#${safeRoute})` : escapeMarkdown(tool);
  let body =
    data.mime.startsWith('text/') && data.text !== null
      ? fenced(data.text)
      : data.mime.startsWith('image/')
        ? `![${escapeMarkdown(asset.name)}](notebook-asset:${asset.id})`
        : `[${escapeMarkdown(asset.name)}](notebook-asset:${asset.id})`;
  // Very large text remains a complete downloadable attachment, not a truncated result.
  if (new TextEncoder().encode(body).length > MAX_TEXT / 2)
    body = `[${escapeMarkdown(asset.name)}](notebook-asset:${asset.id})`;
  next.markdown += `${next.markdown ? '\n\n' : ''}## ${escapeMarkdown(title)}\n\n> 来源：${source} · ${new Date().toLocaleString('zh-CN')}\n\n${body}\n${comment ? '\n' + fenced(comment) + '\n' : ''}`;
  next.updated = new Date().toISOString();
  return validateNote(next);
}
export function exportBackup(notes, bundle) {
  const encode = (n) => ({
    ...n,
    assets: n.assets.map((a) => ({ ...a, bytes: undefined, base64: toBase64(a.bytes) })),
    ...(n.history ? { history: n.history.map(encode) } : {}),
  });
  const data = JSON.stringify({
    format: 'mist-notebook',
    version: 1,
    ...(bundle && { bundle }),
    notes: notes.map((n) => encode(validateNote(n))),
  });
  if (new TextEncoder().encode(data).length > MAX_BACKUP)
    throw Error('完整备份超过 128 MB，请分别备份当前状态，并在历史版本中逐份下载。');
  return data;
}
export function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 32768)
    s += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(s);
}
function validBase64(value) {
  if (
    typeof value !== 'string' ||
    value.length > Math.ceil(MAX_ASSET / 3) * 4 ||
    value.length % 4 ||
    /[^A-Za-z0-9+/=]/.test(value)
  )
    return false;
  const at = value.indexOf('=');
  return at < 0 || (at >= value.length - 2 && /^={1,2}$/.test(value.slice(at)));
}
function decodeBase64(text) {
  const binary = atob(text),
    bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
export function parseBackupPart(text) {
  if (typeof text !== 'string' || new TextEncoder().encode(text).length > MAX_BACKUP)
    throw Error('备份最多 128 MB。');
  const data = JSON.parse(text);
  if (
    data?.format !== 'mist-notebook' ||
    data.version !== 1 ||
    !Array.isArray(data.notes) ||
    data.notes.length > MAX_NOTES
  )
    throw Error('不是受支持的笔记本备份。');
  const ids = new Set();
  let size = 0;
  const decode = (n, nested = false) => {
    if (
      !n ||
      !Array.isArray(n.assets) ||
      (nested && n.history !== undefined) ||
      (n.history !== undefined && (!Array.isArray(n.history) || n.history.length > 20))
    )
      throw Error('备份包含无效笔记。');
    const assets = n.assets.map((a) => {
      if (!validBase64(a?.base64)) throw Error('备份附件编码无效。');
      const bytes = decodeBase64(a.base64);
      size += bytes.length;
      if (size > MAX_BACKUP) throw Error('备份附件过大。');
      return { id: a.id, name: a.name, mime: a.mime, bytes };
    });
    return validateNote({
      id: n.id,
      title: n.title,
      markdown: n.markdown,
      assets,
      created: n.created,
      updated: n.updated,
      revision: n.revision,
      ...Object.fromEntries(
        ['folder', 'tags', 'pinned', 'order', 'deletedAt']
          .filter((k) => n[k] !== undefined)
          .map((k) => [k, n[k]]),
      ),
      ...(n.history !== undefined ? { history: n.history.map((h) => decode(h, true)) } : {}),
    });
  };
  const notes = data.notes.map((n) => {
    if (!validId(n?.id)) throw Error('备份包含无效笔记。');
    if (ids.has(n.id)) throw Error('备份包含重复笔记。');
    ids.add(n.id);
    return decode(n);
  });
  const bundle = data.bundle;
  if (bundle !== undefined) {
    if (
      !validId(bundle?.id) ||
      !Array.isArray(bundle.parts) ||
      bundle.parts.length < 2 ||
      bundle.parts.length > MAX_NOTES ||
      !Number.isInteger(bundle.index) ||
      !bundle.parts[bundle.index] ||
      !bundle.parts.every(
        (part) =>
          Array.isArray(part) && part.length && part.length <= MAX_NOTES && part.every(validId),
      )
    )
      throw Error('分批备份索引无效。');
    const all = bundle.parts.flat(),
      members = bundle.parts[bundle.index];
    if (
      all.length > MAX_NOTES ||
      new Set(all).size !== all.length ||
      members.length !== ids.size ||
      !members.every((id) => ids.has(id))
    )
      throw Error('分批备份索引与笔记不符。');
  }
  return { notes, bundle };
}
export function parseBackup(text) {
  return parseBackupPart(text).notes;
}
// Asset IDs belong to a single note. Note IDs are global across the local
// database, so copies must rebind actual links in every version and diagram.
export function rebindNoteLinks(note, mapping) {
  const urls = new Map(
    Array.from(mapping, ([from, to]) => ['notebook-note:' + from, 'notebook-note:' + to]),
  );
  const rewrite = (entry) => {
    entry.markdown = mapAttachmentURLs(entry.markdown, urls);
    for (const asset of entry.assets.filter(isDrawing)) {
      let drawing;
      try {
        drawing = decodeDrawing(asset);
      } catch {
        continue; // Preserve an unrecognized attachment, including its original bytes.
      }
      let changed = false;
      const replace = (obj, key, map) => {
        if (!map.has(obj[key])) return;
        obj[key] = map.get(obj[key]);
        changed = true;
      };
      // Only linked cards and their outlines can be written back as Markdown.
      // Keep the original downloaded source bytes and unrelated clues intact.
      const linked = new Set();
      for (const source of drawing.sources) {
        if (source.noteId) linked.add(source.id);
        replace(source, 'noteId', mapping);
      }
      const replaceMarkdown = (obj, key) => {
        if (typeof obj[key] !== 'string') return;
        const next = mapAttachmentURLs(obj[key], urls);
        if (next !== obj[key]) {
          obj[key] = next;
          changed = true;
        }
      };
      if (drawing.kind === 'whiteboard') {
        for (const element of drawing.scene.elements) {
          replace(element, 'link', urls);
          if (element.type === 'text' && linked.has(element.id)) {
            replaceMarkdown(element, 'originalText');
            replaceMarkdown(element, 'text');
          }
        }
      } else {
        const visit = (node, inOutline = false) => {
          replace(node, 'hyperLink', urls);
          const related = inOutline || linked.has(node.id);
          if (related) {
            replaceMarkdown(node, 'topic');
            replaceMarkdown(node, 'note');
          }
          for (const child of node.children || []) visit(child, related);
        };
        visit(drawing.scene.nodeData);
      }
      if (changed) asset.bytes = encodeDrawing(drawing);
    }
    (entry.history || []).forEach(rewrite);
  };
  rewrite(note);
  return note;
}
function additionalLinks(assets, drawings, used, resolve) {
  const missing = [];
  for (const { drawing } of drawings) {
    const image = 'notebook-asset:' + drawing.previewId,
      file = 'notebook-asset:' + drawing.id;
    if (!used.has(image) && resolve(image))
      missing.push('![' + escapeMarkdown(drawing.title) + '](' + resolve(image) + ')');
    if (!used.has(file)) missing.push('[可编辑图稿](' + resolve(file) + ')');
    used.add(image);
    used.add(file);
  }
  for (const asset of assets) {
    const key = 'notebook-asset:' + asset.id;
    if (!used.has(key))
      missing.push('[附件：' + escapeMarkdown(asset.name) + '](' + resolve(key) + ')');
  }
  return missing;
}
export function portableMarkdown(note) {
  // Excerpts, replacements and drawing writebacks need not have any remaining
  // body links. Always account for every current attachment, including names.
  const drawings = drawingsIn(note),
    previews = new Set(drawings.map(({ drawing }) => drawing.previewId)),
    urls = new Map(),
    used = new Set();
  for (const asset of note.assets) {
    const marker = isDrawing(asset)
      ? '#mist-drawing-' + asset.id
      : previews.has(asset.id) && asset.mime === 'image/png'
        ? '#mist-preview-' + asset.id
        : '#mist-asset-' +
          asset.id +
          '.' +
          encodeURIComponent(asset.name.toWellFormed()).replace(
            /[!'()*]/g,
            (c) => '%' + c.charCodeAt(0).toString(16),
          );
    urls.set(
      'notebook-asset:' + asset.id,
      `data:${asset.mime};base64,${toBase64(asset.bytes)}` + marker,
    );
  }
  const value = mapAttachmentURLs(note.markdown, {
    get(url) {
      used.add(url);
      return urls.get(url);
    },
  });
  const missing = additionalLinks(note.assets, drawings, used, (key) => urls.get(key)).map(
    (link) => '<!-- mist-notebook-file -->\n' + link,
  );
  const linked = note.assets.some(isDrawing) || value.includes('notebook-note:' + note.id);
  const heading = '# ' + escapeMarkdown(note.title);
  // An unmarked external document (or an older export) may already own its heading.
  if (
    !linked &&
    !note.assets.length &&
    (value === heading || value.startsWith(heading + '\n') || value.startsWith(heading + '\r\n'))
  )
    return value;
  const marker = '<!-- mist-notebook' + (linked ? ':' + note.id : '') + ' -->';
  return [heading, marker, ...missing, value].join('\n\n');
}
export function importMarkdown(text, title) {
  const header = text.match(
    /^# ([^\r\n]*)\r?\n\r?\n<!-- mist-notebook(?::([a-z0-9-]{1,80}))? -->\r?\n\r?\n/i,
  );
  const owner = header?.[2];
  if (header) {
    const restored = header[1].replace(/\\(.)/g, '$1');
    if (restored.trim() && restored.length <= 120 && escapeMarkdown(restored) === header[1]) {
      title = restored;
      text = text.slice(header[0].length);
    } else {
      text = '# ' + header[1] + '\n\n' + text.slice(header[0].length);
    }
  }
  const note = newNote(title);
  const ids = new Set(),
    drawings = new Map(),
    previews = new Map(),
    remapped = new Map();
  function attach(mime, data, { drawingId, previewId, assetId, name, previous } = {}) {
    if (!validBase64(data) || note.assets.length >= 100)
      throw Error('Markdown 附件编码或数量无效（单附件最多 32 MB）。');
    const asset = {
      id: assetId || newId(),
      name: name ?? 'Markdown 附件 ' + (note.assets.length + 1),
      mime,
      bytes: decodeBase64(data),
    };
    if (assetId && (ids.has(assetId) || isDrawing(asset)))
      throw Error('Markdown 中的附件标识重复或类型不符。');
    if ((drawingId && !isDrawing(asset)) || (previewId && mime !== 'image/png'))
      throw Error('Markdown 图稿或预览的文件类型无效。');
    if (isDrawing(asset)) {
      const drawing = decodeDrawing(asset);
      if (
        (drawingId && drawing.id !== drawingId) ||
        ![drawing.id, drawing.previewId].every((id) => validId(id) && !ids.has(id)) ||
        drawing.id === drawing.previewId
      )
        throw Error('Markdown 中的图稿或预览标识重复或无效。');
      asset.id = drawing.id;
      asset.name = drawing.title + '.mist-drawing.json';
      ids.add(drawing.previewId);
      drawings.set(drawing.previewId, drawing);
      // Old exports without an ID must also match the original caption.
      if (!owner && previous?.prefix === '![' + escapeMarkdown(drawing.title) + '](')
        previews.set(drawing.previewId, previous.asset);
    } else if (previewId) {
      if (previews.has(previewId)) throw Error('Markdown 中的图稿预览标识重复。');
      previews.set(previewId, asset);
    }
    ids.add(asset.id);
    note.assets.push(asset);
    return asset;
  }
  // Use the exporter's Markdown scanner for inline links, references and
  // repeated links. Only byte-identical marked destinations share an asset.
  if (header) {
    const links = new Map();
    text = mapPortableAttachments(text, {
      get(url) {
        if (!links.has(url)) {
          const [, mime, data, kind, id, encodedName] =
            /^data:([^,]+);base64,([^#]*)(?:#mist-(drawing|preview|asset)-([a-z0-9-]+)(?:\.(.*))?)?$/i.exec(
              url,
            );
          const options = {};
          if (kind === 'drawing') options.drawingId = id;
          if (kind === 'preview') options.previewId = id;
          if (kind === 'asset') {
            options.assetId = id;
            if (encodedName !== undefined) {
              try {
                options.name = decodeURIComponent(encodedName);
              } catch {
                throw Error('Markdown 中的附件名称编码无效。');
              }
            }
          }
          const asset = attach(mime, data, options);
          links.set(url, 'notebook-asset:' + asset.id);
        }
        return links.get(url);
      },
    });
  }
  let fence = null,
    preview;
  note.markdown = text
    .split('\n')
    .map((line) => {
      const previous = preview;
      if (line.trim()) preview = null;
      const marker = line.match(/^\s{0,3}(`{3,}|~{3,})/);
      if (marker) {
        if (!fence) fence = marker[1];
        else if (marker[1][0] === fence[0] && marker[1].length >= fence.length) fence = null;
        return line;
      }
      if (fence) return line;
      // Unmarked legacy files are promoted only from standalone links.
      // Data URLs in clues, inline code and fenced results remain literal text.
      return line.replace(standaloneAttachment, (_url, prefix, mime, data, cr) => {
        const asset = attach(mime, data, { previous });
        if (mime === 'image/png' && prefix.startsWith('!')) preview = { asset, prefix };
        return prefix + 'notebook-asset:' + asset.id + ')' + cr;
      });
    })
    .join('\n');
  for (const [id, drawing] of drawings) {
    const image = previews.get(id);
    if (!image) continue;
    remapped.set('notebook-asset:' + image.id, 'notebook-asset:' + id);
    image.id = id;
    image.name = drawing.title + '.png';
  }
  if (remapped.size) note.markdown = mapAttachmentURLs(note.markdown, remapped);
  // Export-only links keep unreferenced files portable. Never charge them to
  // the original body or discard an edited label or a user-authored link.
  if (header && note.markdown.startsWith('<!-- mist-notebook-file -->')) {
    const urls = new Set(note.assets.map((a) => 'notebook-asset:' + a.id)),
      generated = new Set(
        additionalLinks(note.assets, drawingsIn(note), new Set(), (key) => urls.has(key) && key),
      );
    while (generated.size) {
      const link = /^<!-- mist-notebook-file -->\r?\n([^\r\n]+)\r?\n\r?\n/.exec(note.markdown);
      if (!link || !generated.delete(link[1])) break;
      note.markdown = note.markdown.slice(link[0].length);
    }
  }
  if (owner) rebindNoteLinks(note, new Map([[owner, note.id]]));
  return validateNote(note);
}
