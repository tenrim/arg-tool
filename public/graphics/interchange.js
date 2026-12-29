import { newDrawing, validateDrawing, encodeDrawing, MAX_NODES, MAX_DRAWING } from './model.js';
import { noteTitle } from '../notebook/model.js';
import { listArchive, extractArchive, createArchive } from '../round2/archive-engine.js';
const enc = new TextEncoder(),
  dec = new TextDecoder('utf-8', { fatal: true }),
  id = () => crypto.randomUUID();
const xml = (s) =>
  String(s)
    .replace(
      /[<>&"']/g,
      (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c],
    )
    .replace(/\n/g, '&#10;');
function xmlDocument(text) {
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw Error('不支持含实体或文档类型声明的 XML。');
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw Error('XML 格式无效。');
  return doc;
}
// Only our own outlines encode the root and quote every note line. Ordinary
// Markdown (including quoted text) keeps its original heading/list semantics.
const outlineHeader = '<!-- mist-mindmap:1 -->';
export function markdownTree(text, title = '笔记大纲') {
  const root = { id: id(), topic: title, root: true, children: [] },
    stack = [{ level: 0, node: root }],
    lines = text.split(/\r?\n/),
    portable = lines[0] === outlineHeader && lines[1]?.startsWith('# ');
  if (portable) lines.shift();
  let fence = null,
    count = portable ? 0 : 1;
  for (const line of lines) {
    if (portable && !fence && line.startsWith('> ')) {
      const node = stack.at(-1).node;
      node.note = (node.note === undefined ? '' : node.note + '\n') + line.slice(2);
      if (node.note.length > 10000) throw Error('单节正文超过脑图备注上限 10,000 字，请拆分章节。');
      continue;
    }
    const marker = line.match(/^\s*(`{3,}|~{3,})/);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1][0] === fence[0] && marker[1].length >= fence.length) fence = null;
    }
    const heading = !fence && line.match(portable ? /^(#{1,6}) (.*)$/ : /^(#{1,6})\s+(.+)$/),
      bullet = !fence && line.match(portable ? /^( *)- (.*)$/ : /^(\s*)[-*+]\s+(.+)$/);
    if (heading || bullet) {
      if (++count > MAX_NODES) throw Error('大纲超过 2,000 节点。');
      const level = heading ? heading[1].length : 7 + Math.floor(bullet[1].length / 2);
      while (stack.length > 1 && stack.at(-1).level >= level) stack.pop();
      const raw = (heading || bullet)[2];
      const topic = portable
        ? raw.replace(/\\([\\rn])/g, (_, c) => (c === 'n' ? '\n' : c === 'r' ? '\r' : c))
        : raw;
      const node = { id: id(), topic, children: [] };
      stack.at(-1).node.children.push(node);
      stack.push({ level, node });
    } else if (line.trim()) {
      const node = stack.at(-1).node;
      node.note = (node.note ? node.note + '\n' : '') + line;
      if (node.note.length > 10000) throw Error('单节正文超过脑图备注上限 10,000 字，请拆分章节。');
    }
  }
  if (portable && root.children.length === 1 && root.note === undefined)
    return { nodeData: { ...root.children[0], root: true }, direction: 1 };
  if (portable && count >= MAX_NODES) throw Error('大纲超过 2,000 节点。');
  return { nodeData: root, direction: 1 };
}
export function exportOutline(drawing, format) {
  const root = drawing.scene.nodeData;
  if (format === 'opml') {
    const walk = (n) =>
      `<outline text="${xml(n.topic)}"${n.note ? ` _note="${xml(n.note)}"` : ''}${n.hyperLink ? ` url="${xml(n.hyperLink)}"` : ''}>${(n.children || []).map(walk).join('')}</outline>`;
    return `<?xml version="1.0" encoding="UTF-8"?><opml version="2.0"><head><title>${xml(drawing.title)}</title></head><body>${walk(root)}</body></opml>`;
  }
  const lines = [outlineHeader];
  const walk = (n, depth) => {
    lines.push(
      (depth < 6 ? '#'.repeat(depth + 1) + ' ' : '  '.repeat(depth - 6) + '- ') +
        n.topic.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/\r/g, '\\r'),
    );
    if (n.note)
      lines.push(
        '',
        n.note
          .split(/\r?\n/)
          .map((line) => '> ' + line)
          .join('\n'),
        '',
      );
    (n.children || []).forEach((c) => walk(c, depth + 1));
  };
  walk(root, 0);
  return lines.join('\n');
}
export function exportXmind(drawing) {
  const walk = (n) => ({
    id: n.id,
    title: n.topic,
    notes: { plain: { content: n.note || '' } },
    labels: (n.tags || []).map((t) => (typeof t === 'string' ? t : t.text)),
    ...(n.hyperLink ? { href: n.hyperLink } : {}),
    children: { attached: (n.children || []).map(walk) },
  });
  const content = [
    {
      id: id(),
      title: drawing.title,
      rootTopic: { ...walk(drawing.scene.nodeData), structureClass: 'org.xmind.ui.logic.right' },
      relationships: (drawing.scene.arrows || []).map((a) => ({
        id: a.id,
        title: a.label,
        end1Id: a.from,
        end2Id: a.to,
      })),
    },
  ];
  return createArchive([
    { name: 'content.json', bytes: enc.encode(JSON.stringify(content)) },
    {
      name: 'metadata.json',
      bytes: enc.encode(JSON.stringify({ creator: { name: '迷雾工具箱' } })),
    },
    {
      name: 'manifest.json',
      bytes: enc.encode(
        JSON.stringify({
          'file-entries': { 'content.json': {}, 'metadata.json': {}, 'mist-drawing.json': {} },
        }),
      ),
    },
    { name: 'mist-drawing.json', bytes: encodeDrawing(drawing) },
  ]);
}
export function importDrawingFile(bytes, name, kind) {
  if (bytes.length > MAX_DRAWING) throw Error('图稿最多 24 MB。');
  let doc = newDrawing(kind, noteTitle(name.replace(/\.[^.]+$/, '')));
  if (kind === 'mindmap' && /\.xmind$/i.test(name)) {
    const archive = listArchive(bytes),
      entry = archive.entries.find((e) => e.name === 'content.json');
    if (!entry)
      throw Error(
        '此文件不是 JSON 格式的 XMind 图稿；旧 XML 版请先在 XMind 中转存新版或导出 OPML。',
      );
    const sheets = JSON.parse(dec.decode(extractArchive(bytes, entry.index).bytes));
    if (!Array.isArray(sheets) || !sheets.length) throw Error('XMind 工作表无效。');
    let count = 0;
    const walk = (n, depth = 0) => {
      if (++count > MAX_NODES || depth > 60 || !n || typeof n.title !== 'string')
        throw Error('XMind 节点无效或超出 2,000 节点 / 60 层。');
      return {
        id: id(),
        topic: n.title,
        note: n.notes?.plain?.content || '',
        tags: Array.isArray(n.labels) ? n.labels : [],
        ...(n.href ? { hyperLink: n.href } : {}),
        children: Object.values(n.children || {})
          .flat()
          .map((c) => walk(c, depth + 1)),
      };
    };
    doc.scene = {
      nodeData:
        sheets.length === 1
          ? { ...walk(sheets[0].rootTopic), root: true }
          : {
              id: id(),
              topic: doc.title,
              root: true,
              children: sheets.map((s) => walk(s.rootTopic)),
            },
      direction: 1,
    };
  } else if (kind === 'mindmap' && /\.opml$/i.test(name)) {
    const xmlDoc = xmlDocument(dec.decode(bytes));
    if (xmlDoc.documentElement.tagName !== 'opml') throw Error('请选择 OPML 文件。');
    let count = 0;
    const walk = (e, depth = 0) => {
      if (++count > MAX_NODES || depth > 60 || !e.hasAttribute('text'))
        throw Error('OPML 节点无效或超限。');
      return {
        id: id(),
        topic: e.getAttribute('text'),
        note: e.getAttribute('_note') || '',
        ...(e.getAttribute('url') ? { hyperLink: e.getAttribute('url') } : {}),
        children: [...e.children]
          .filter((c) => c.tagName === 'outline')
          .map((c) => walk(c, depth + 1)),
      };
    };
    const roots = [...(xmlDoc.querySelector('body')?.children || [])]
      .filter((e) => e.tagName === 'outline')
      .map((e) => walk(e));
    if (!roots.length) throw Error('OPML 中没有大纲。');
    doc.scene = {
      nodeData:
        roots.length === 1
          ? { ...roots[0], root: true }
          : { id: id(), topic: doc.title, root: true, children: roots },
      direction: 1,
    };
  } else if (kind === 'mindmap' && /\.md$/i.test(name))
    doc.scene = markdownTree(dec.decode(bytes), doc.title);
  else {
    const value = JSON.parse(dec.decode(bytes));
    if (value.format === 'mist-drawing') doc = value;
    else if (kind === 'whiteboard' && value.type === 'excalidraw')
      doc.scene = {
        elements: value.elements,
        files: value.files || {},
        appState: value.appState || {},
      };
    else if (kind === 'mindmap' && value.nodeData) doc.scene = value;
    else throw Error('不是支持的图稿格式。');
  }
  if (doc.kind !== kind) throw Error('图稿类型不匹配。');
  return validateDrawing({ ...doc, id: id(), previewId: id(), revision: 0 });
}

// Existing targets retain their identity, styles, content and source files.
// A fresh namespace for every import lets even an exported copy of the target
// be inserted twice without aliasing its original nodes or file references.
export function mergeDrawing(target, imported) {
  const result = validateDrawing(target),
    incoming = validateDrawing(imported);
  if (result.kind !== incoming.kind) throw Error('图稿类型不匹配。');
  const names = new Map();
  const rename = (value) => {
    if (!names.has(value)) names.set(value, id());
    return names.get(value);
  };
  const scene = result.scene,
    part = incoming.scene;
  if (result.kind === 'mindmap') {
    const visit = (node) => {
      node.id = rename(node.id);
      delete node.root;
      (node.children || []).forEach(visit);
    };
    visit(part.nodeData);
    (scene.nodeData.children ||= []).push(part.nodeData);
    scene.nodeData.expanded = true;
    for (const edge of part.arrows)
      scene.arrows.push({
        ...edge,
        id: id(),
        from: rename(edge.from),
        to: rename(edge.to),
      });
    for (const summary of part.summaries)
      scene.summaries.push({
        ...summary,
        id: id(),
        parent: rename(summary.parent),
      });
  } else {
    if (!part.elements.length) throw Error('导入的白板没有可合并的对象。');
    const dx = scene.elements.length
      ? Math.max(...scene.elements.map((e) => e.x + e.width)) +
        60 -
        Math.min(...part.elements.map((e) => e.x))
      : 0;
    for (const [key, file] of Object.entries(part.files)) {
      const fileId = rename(key);
      scene.files[fileId] = { ...file, id: fileId };
    }
    for (const e of part.elements) {
      e.id = rename(e.id);
      e.x += dx;
      // Excalidraw will assign a new stacking index in the merged scene.
      delete e.index;
      for (const key of ['fileId', 'containerId', 'frameId']) if (e[key]) e[key] = rename(e[key]);
      if (e.groupIds) e.groupIds = e.groupIds.map(rename);
      for (const bound of e.boundElements || []) bound.id = rename(bound.id);
      for (const binding of [e.startBinding, e.endBinding])
        if (binding?.elementId) binding.elementId = rename(binding.elementId);
      scene.elements.push(e);
    }
    delete scene.appState.scrollX;
    delete scene.appState.scrollY;
  }
  for (const source of incoming.sources) result.sources.push({ ...source, id: rename(source.id) });
  return validateDrawing(result);
}
