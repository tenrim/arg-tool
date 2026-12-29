import { mountGraphicExport } from './export-ui.js';
import {
  Box,
  Button,
  Dialog,
  dialogController,
  Toolbar,
  Input,
  Textarea,
  Status,
  EmptyState,
  updateStatus,
  onDisconnect,
} from '../ui/index.js';
import { notebookViews } from '../navigation.js';
import { createDrawingSession } from './session.js';
import {
  newDrawing,
  decodeDrawing,
  encodeDrawing,
  putDrawing,
  sameDrawingVersion,
  drawingName,
  MAX_DRAWING,
  DRAWING_MIME,
} from './model.js';
import { noteTitle } from '../notebook/model.js';
import { importDrawingFile } from './interchange.js';
import { sourceFromBytes, sourceFromNote, sourceFromResult } from './sources.js';
import { mountDrawingSources } from './sources-ui.js';
import { mountDrawingPicker } from './picker-ui.js';

// Shared notebook transactions are injected by app.js. The page controls the
// workbench and navigation; each drawing session owns its own live editor.
export function mountGraphics(main, { navigate, notebook, current }) {
  const views = new Map();
  let activeKind = null,
    disposed = false,
    queue = Promise.resolve();
  const download = (data, name, type) => {
    const url = URL.createObjectURL(new Blob([data], { type })),
      a = Box({ tag: 'a', attrs: { href: url, download: name.replace(/[\\/:*?"<>|]/g, '_') } });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  };
  const run = (fn) => {
    const work = queue
      .catch(() => {})
      .then(() => {
        if (!disposed) return fn();
      });
    queue = work;
    work.catch((error) => report(error));
    return work;
  };
  function report(error) {
    if (disposed) return;
    const view = views.get(activeKind);
    if (picker.isOpen() || !view) picker.report(error);
    else view.setStatus(error.message || '图稿操作失败。', 'error');
  }
  const sourcesUI = mountDrawingSources({ notebook, navigate, run, download });
  const picker = mountDrawingPicker({ notebook, current, run, flush, open });
  const exportUI = mountGraphicExport({ run, capture: (session) => session.capture(), download });
  for (const kind of ['whiteboard', 'mindmap']) {
    const status = Status({ tag: 'span', id: kind + '-status' }),
      title = Input({ id: kind + '-title', attrs: { 'aria-label': '图稿标题', maxlength: 120 } }),
      host = Box({
        id: kind + '-editor',
        className: 'graphic-engine graphic-' + kind,
        attrs: { tabindex: 0, 'aria-label': drawingName(kind) + '编辑区' },
      }),
      sources = Box({ id: kind + '-sources', className: 'graphic-sources' });
    function setStatus(text, mode) {
      updateStatus(status, text, mode);
      if (mode === 'error' || mode === 'success') retry.hidden = reload.hidden = mode !== 'error';
    }
    const session = createDrawingSession({
      kind,
      host,
      notebook,
      run,
      report,
      onStatus: setStatus,
      onReady() {
        enabled.forEach((button) => (button.disabled = false));
        sourcesUI.render(sources, session);
      },
      onText: insertText,
      onImage: pickImage,
    });
    const retry = Button({
      text: '重试保存 / 加载',
      hidden: true,
      on: {
        click: () =>
          run(async () => {
            await session.load();
            await session.flush();
          }),
      },
    });
    const reload = Button({
      text: '重新载入',
      hidden: true,
      on: {
        click: () => {
          discardView = views.get(kind);
          discardModal.open();
        },
      },
    });
    const noteButton = Button({
      text: '返回笔记',
      disabled: true,
      on: {
        click: () =>
          run(async () => {
            await session.flush();
            await notebook.show(session.noteId);
          }),
      },
    });
    const json = Button({
        text: '导出图稿',
        disabled: true,
        on: {
          click: () => {
            try {
              session.capture();
              download(
                encodeDrawing(session.doc),
                session.doc.title + '.mist-drawing.json',
                DRAWING_MIME,
              );
            } catch (error) {
              report(error);
            }
          },
        },
      }),
      png = Button({
        text: '导出图片',
        disabled: true,
        on: {
          click: () =>
            run(async () => {
              if (!session.engine) return;
              download(await session.engine.png(), session.doc.title + '.png', 'image/png');
            }),
        },
      });
    const advancedExport = Button({
      text: '导出设置',
      disabled: true,
      on: { click: () => exportUI.open(session) },
    });
    const importFile = Input({
      type: 'file',
      id: kind + '-import',
      hidden: true,
      attrs: { accept: kind === 'mindmap' ? '.json,.opml,.md,.xmind' : '.json,.excalidraw' },
    });
    importFile.addEventListener('change', () => {
      const file = importFile.files?.[0];
      importFile.value = '';
      if (file)
        run(async () => {
          if (file.size > MAX_DRAWING) throw Error('图稿最多 24 MB。');
          const bytes = new Uint8Array(await file.arrayBuffer()),
            doc = importDrawingFile(bytes, file.name, kind);
          if (!/\.mist-drawing\.json$/i.test(file.name))
            doc.sources.push(sourceFromBytes(bytes, file.name, '导入原文件'));
          await picker.choose(kind, { imported: doc, noteId: notebook.currentId() });
        });
    });
    const files = Button({ text: '导入图稿', on: { click: () => importFile.click() } });
    let imageTarget;
    function insertText() {
      textValue.value = '';
      textSession = session;
      textModal.open();
    }
    function pickImage(nodeId) {
      imageTarget = { docId: session.doc?.id, nodeId };
      imageFile.click();
    }
    const text =
        kind === 'whiteboard'
          ? Button({ text: '添加文字', disabled: true, on: { click: insertText } })
          : null,
      image =
        kind === 'whiteboard'
          ? Button({ text: '添加图片', disabled: true, on: { click: () => pickImage() } })
          : null;
    const imageFile = Input({
      id: kind + '-image',
      type: 'file',
      hidden: true,
      attrs: { accept: 'image/png,image/jpeg,image/webp,image/gif' },
    });
    imageFile.addEventListener('change', () => {
      const file = imageFile.files?.[0],
        target = imageTarget || { docId: session.doc?.id };
      imageTarget = null;
      imageFile.value = '';
      if (file)
        run(async () => {
          if (file.size > 16 * 1024 * 1024) throw Error('图片最多 16 MB。');
          const source = await sourceFromResult(file, { tool: '本地图片', route: '' });
          if (session.doc?.id !== target.docId) throw Error('图稿已变化，请重新添加图片。');
          await session.addSource(source, { nodeId: target.nodeId });
        });
    });
    const fit =
      kind === 'whiteboard'
        ? Button({ text: '适应画布', disabled: true, on: { click: () => session.engine?.fit() } })
        : null;
    const editActions =
      kind === 'whiteboard'
        ? Toolbar({ className: 'graphic-edit-actions', children: [text, image, fit] })
        : null;
    const empty = EmptyState({
        text: '当前笔记尚未打开' + drawingName(kind) + '。可新建一份，或从左侧笔记图稿中打开。',
      }),
      body = Box({
        className: 'graphic-document',
        hidden: true,
        children: [
          Toolbar({
            className: 'graphic-document-heading',
            children: [title, status, retry, reload],
          }),
          editActions,
          host,
          sources,
        ],
      });
    const enabled = [noteButton, json, png, advancedExport, text, image, fit].filter(Boolean);
    const panel = Box({
      tag: 'section',
      id: 'panel-' + kind,
      className: 'notebook-graphic-view',
      hidden: true,
      attrs: { 'aria-label': drawingName(kind), 'data-notebook-view': kind },
      children: [
        Toolbar({ children: [files, json, png, advancedExport, noteButton] }),
        importFile,
        imageFile,
        empty,
        body,
      ],
    });
    function show(visible) {
      body.hidden = !visible;
      empty.hidden = !!visible;
      enabled.forEach((button) => (button.disabled = !visible || !session.engine));
    }
    function release() {
      session.release();
      title.value = '';
      sources.replaceChildren();
      show(false);
    }
    views.set(kind, { session, panel, title, setStatus, show, release });
    main.append(panel);
    title.addEventListener('input', () => session.rename(noteTitle(title.value)));
  }
  function hasDraft() {
    return [...views.values()].some(({ session }) => session.dirty);
  }
  async function flush() {
    for (const { session } of views.values()) await session.flush();
  }
  async function open(noteId, assetId, { fresh = false, refreshPreview = false } = {}) {
    let note;
    do {
      await flush();
      if (disposed) return;
      note = await notebook.read(noteId);
      if (disposed) return;
    } while (hasDraft());
    const asset = note?.assets.find((a) => a.id === assetId);
    if (!asset) throw Error('图稿已被删除，请重新选择。');
    const doc = decodeDrawing(asset),
      view = views.get(doc.kind),
      { session } = view;
    await session.activate(noteId, doc, { fresh });
    if (disposed) return;
    activeKind = doc.kind;
    view.title.value = doc.title;
    view.show(true);
    await notebook.focus(noteId, doc.id);
    if (disposed) return;
    await navigate(notebookViews.find((view) => view.id === doc.kind).route);
    await session.load();
    if (disposed) return;
    if (refreshPreview) {
      session.mark();
      await session.flush();
    }
    return session;
  }
  async function createInNote(kind, noteId) {
    await flush();
    if (disposed) return;
    const doc = newDrawing(kind);
    let stored;
    const note = await notebook.update(
      noteId,
      (n) => {
        const result = putDrawing(n, doc, { expectedRevision: 0 });
        stored = result.drawing;
        return result.note;
      },
      { title: doc.title },
    );
    // A closing notebook cancels queued writes and may finish without a note.
    if (disposed) return;
    await open(note.id, stored.id, { refreshPreview: true });
  }

  let textSession;
  const textValue = Textarea({
      id: 'graphic-text',
      attrs: { 'aria-label': '文字内容', maxlength: 100000 },
    }),
    textClose = Button({ text: '取消' }),
    textSubmit = Button({
      text: '加入图稿',
      variant: 'primary',
      on: {
        click: () =>
          run(async () => {
            const value = textValue.value;
            if (!value.trim()) throw Error('请输入文字。');
            textModal.close();
            await textSession.addSource(
              sourceFromBytes(new TextEncoder().encode(value), '文字线索.txt', '手动记录'),
            );
          }),
      },
    }),
    textDialog = Dialog({
      id: 'graphic-text-dialog',
      className: 'ui-flow-dialog',
      attrs: { 'aria-labelledby': 'graphic-text-title' },
      children: [
        Box({ tag: 'h2', id: 'graphic-text-title', text: '添加文字线索' }),
        textValue,
        Toolbar({ children: [textSubmit, textClose] }),
      ],
    });
  document.body.append(textDialog);
  const textModal = dialogController(textDialog, {
    closeButton: textClose,
    initialFocus: textValue,
  });
  const onPanel = (e) => {
    activeKind =
      e.detail.name === 'notebook' && views.has(e.detail.notebookView)
        ? e.detail.notebookView
        : null;
    for (const [kind, view] of views) {
      view.panel.hidden = kind !== activeKind;
      if (kind !== activeKind) continue;
      const { session } = view;
      const belongs = session.doc && session.noteId === notebook.currentId();
      if (
        belongs &&
        !session.dirty &&
        !sameDrawingVersion(session.doc, notebook.currentDrawing(session.doc.id))
      ) {
        view.release();
        continue;
      }
      view.show(belongs);
      if (belongs) session.load().catch(report);
    }
  };
  document.addEventListener('arg:panelchange', onPanel);
  let discardView;
  const discardClose = Button({ text: '保留当前草稿' }),
    discardDialog = Dialog({
      id: 'graphic-discard',
      className: 'ui-flow-dialog',
      attrs: { 'aria-labelledby': 'graphic-discard-title' },
      children: [
        Box({ tag: 'h2', id: 'graphic-discard-title', text: '重新载入已保存图稿？' }),
        Box({ tag: 'p', text: '这会放弃未保存的修改。需要保留当前内容时，请先导出图稿。' }),
        Toolbar({
          children: [
            discardClose,
            Button({
              text: '放弃修改并重新载入',
              on: {
                click: () =>
                  run(async () => {
                    const { session, release } = discardView;
                    discardModal.close();
                    await session.discard();
                    const note = await notebook.read(session.noteId);
                    if (note?.assets.some((a) => a.id === session.doc.id))
                      await open(session.noteId, session.doc.id, { fresh: true });
                    else release();
                  }),
              },
            }),
          ],
        }),
      ],
    });
  document.body.append(discardDialog);
  const discardModal = dialogController(discardDialog, {
    closeButton: discardClose,
    initialFocus: discardClose,
  });
  const beforeUnload = (e) => {
    if (hasDraft()) {
      e.preventDefault();
      e.returnValue = '';
    }
  };
  window.addEventListener('beforeunload', beforeUnload);
  const onHide = () => {
    if (document.visibilityState === 'hidden') flush().catch(report);
  };
  document.addEventListener('visibilitychange', onHide);
  onDisconnect(views.get('whiteboard').panel, () => {
    disposed = true;
    sourcesUI.destroy();
    picker.destroy();
    exportUI.destroy();
    for (const { session } of views.values()) session.destroy();
    document.removeEventListener('arg:panelchange', onPanel);
    document.removeEventListener('visibilitychange', onHide);
    window.removeEventListener('beforeunload', beforeUnload);
    textModal.destroy();
    textDialog.remove();
    discardModal.destroy();
    discardDialog.remove();
  });
  return {
    panels: [...views.values()].map((view) => view.panel),
    flush,
    report,
    open,
    create: (kind, noteId) => run(() => createInNote(kind, noteId)),
    fromNote: (kind, note) =>
      picker.choose(kind, {
        noteId: note.id,
        title: note.title,
        source: sourceFromNote(note),
      }),
  };
}
