import { Box } from '../ui/index.js';
import { snapshot, snapshotFile, textPrefix } from '../handoff/model.js';
import { toBase64 } from '../notebook/model.js';
import { createGraphicEngine } from './engines.js';
import { encodeDrawing, MAX_DRAWING } from './model.js';
import { exportOutline, markdownTree } from './interchange.js';

function makeSource(data, info) {
  return {
    id: crypto.randomUUID(),
    name: data.name || '线索.txt',
    mime: data.mime,
    base64: toBase64(data.bytes),
    text: data.text === null ? null : textPrefix(data.text, 3000),
    tool: info.tool || '',
    route: info.route || '',
  };
}
export async function sourceFromResult(item, info) {
  if (item instanceof Blob && item.size > 16 * 1024 * 1024)
    throw Error('单次加入的结果最多 16 MB。');
  return makeSource(item instanceof Blob ? await snapshotFile(item) : snapshot(item), info);
}
export function sourceFromBytes(bytes, name, tool) {
  return makeSource(snapshot({ bytes, name }), { tool, route: '' });
}
export function sourceFromNote(note) {
  return {
    ...makeSource(
      snapshot({ bytes: new TextEncoder().encode(note.markdown), name: note.title + '.md' }),
      { tool: '笔记本', route: 'notebook' },
    ),
    noteId: note.id,
  };
}
export function sourceBytes(source) {
  return Uint8Array.from(atob(source.base64), (c) => c.charCodeAt(0));
}
function noteOutline(kind, text, name) {
  if (kind === 'mindmap') return markdownTree(text, name).nodeData;
  if (text.length > 3000) throw Error('正文超过单张关联文字卡片 3,000 字，请拆分笔记或改用脑图。');
}
export function updatedSource(kind, source, note) {
  const next = { ...sourceFromNote(note), id: source.id };
  return { next, outline: noteOutline(kind, note.markdown, note.title) ?? null };
}

export function prepareSource(doc, source) {
  // Validate size before adding to the real scene. Full bytes live in sources;
  // only the visible card/node text is bounded.
  const next = { ...doc, sources: [...doc.sources, source] };
  const size = encodeDrawing(next).length;
  if (source.mime.startsWith('image/') && size + source.base64.length + 65536 > MAX_DRAWING)
    throw Error('加入这张图片后图稿会超过 24 MB，请新建图稿或使用较小图片。');
  let outline;
  if (source.noteId) {
    const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(sourceBytes(source));
    outline = noteOutline(doc.kind, text, source.name);
  }
  return { next, outline };
}
// Prepare the actual scene and preview before the notebook transaction. A
// conversion, image decode or rendering failure must leave the target intact.
export async function drawingWithSource(doc, source) {
  const { next, outline } = prepareSource(doc, source);
  const stage = Box({
    className: 'mindmap-export-stage graphic-' + doc.kind,
    attrs: { 'aria-hidden': 'true', inert: true },
  });
  document.body.append(stage);
  let engine;
  try {
    engine = await createGraphicEngine(doc.kind, stage, structuredClone(doc.scene));
    await engine.add(source, { outline });
    next.scene = engine.get();
    // Fit to the real editor when opened, not to the offscreen render size.
    if (doc.kind === 'mindmap') delete next.scene.viewport;
    else {
      delete next.scene.appState.scrollX;
      delete next.scene.appState.scrollY;
    }
    encodeDrawing(next);
    return { drawing: next, preview: await engine.png() };
  } finally {
    engine?.destroy();
    stage.remove();
  }
}

export function writebackText(doc, source, scene) {
  let text;
  if (doc.kind === 'whiteboard') {
    const e = scene.elements.find((e) => e.id === source.id && e.type === 'text');
    if (!e) throw Error('关联对象已删除。');
    if (
      source.legacyHeader &&
      source.text?.length >= 3000 &&
      source.base64 &&
      new TextDecoder().decode(sourceBytes(source)).length > 3000
    )
      throw Error('原文超过文字卡片容量，不能用截断预览替换正文。');
    text = e.originalText ?? e.text ?? '';
    const heading = source.name + '\n来源：' + source.tool + '\n';
    if (source.legacyHeader && text.startsWith(heading)) text = text.slice(heading.length);
  } else {
    const find = (n) => (n.id === source.id ? n : (n.children || []).map(find).find(Boolean)),
      node = find(scene.nodeData);
    if (!node) throw Error('关联节点已删除。');
    text = exportOutline({ ...doc, scene: { nodeData: node } }, 'md');
  }
  return text;
}
