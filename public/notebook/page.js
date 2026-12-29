import { mountNotebookArchive } from './archive-ui.js';
import {
  Box,
  Button,
  Card,
  Dialog,
  Disclosure,
  dialogController,
  disclosureController,
  ToolPanel,
  ToolHeader,
  ToolHelp,
  Toolbar,
  Input,
  Status,
  EmptyState,
  updateStatus,
  onDisconnect,
} from '../ui/index.js';
import { createNotebookStore } from './store.js';
import { createNoteEditor } from './editor.js';
import { createNoteRecorder } from './recorder.js';
import { drawingsIn, drawingName } from '../graphics/model.js';
import { notebookViews } from '../navigation.js';
import { createToolHelpContent } from '../tool-help.js';
import { mountNotebookManager } from './manager-ui.js';
import { createNotebookSession } from './session.js';
import { mountNotebookIndex } from './index-ui.js';
import { mountNotebookFiles, download } from './files-ui.js';
import { mountNotebookCapture } from './capture-ui.js';

export function mountNotebook(
  main,
  { navigate, current, openGraphic, createGraphic, sendNoteToGraphic },
) {
  let docked = false,
    creatingNote = false;
  const store = createNotebookStore();
  let editor = null,
    loadingEditor = null,
    needsEditorSync = false,
    disposed = false,
    view = 'notes',
    activeDrawingId = null;
  const session = createNotebookSession({
    store,
    readDraft: () => ({
      title: title.value,
      markdown: needsEditorSync ? undefined : editor?.get(),
    }),
    onSelect: showSelection,
    onReplace(note) {
      // Hidden editors keep their DOM and must not overwrite a newer note
      // with stale text until the next activation has synchronized it.
      if (panel.hidden || view !== 'notes') {
        lockEditor();
      } else {
        editor?.set(note);
        display();
      }
    },
    onCommit(note, { autosave = false } = {}) {
      if (autosave && !session.hasDraft()) savedStatus();
      index.remember(note, !autosave);
    },
    onDirty: () => updateStatus(status, '尚未保存…'),
    report,
  });
  const { action, after, flush, select } = session;
  const recorder = createNoteRecorder(async (id, file) => {
    if (session.current()?.id !== id) throw Error('当前笔记已变化，请重新录音。');
    await files.attach([file]);
  });
  const status = Status({ tag: 'span', id: 'notebook-status', className: 'notebook-save-state' });
  const title = Input({
    id: 'notebook-title',
    placeholder: '笔记标题',
    attrs: { maxlength: 120, 'aria-label': '笔记标题' },
  });
  const host = Box({ id: 'notebook-editor', className: 'notebook-editor' });
  const empty = Box({
    children: [
      EmptyState({ text: '记录线索、保存工具结果，或导入已有笔记。' }),
      Toolbar({
        children: [
          Button({ text: '新建第一篇笔记', variant: 'primary', on: { click: () => add.click() } }),
          Button({ text: '导入已有笔记', on: { click: () => openFiles() } }),
        ],
      }),
    ],
  });
  const add = Button({
    text: '新建笔记',
    variant: 'primary',
    id: 'notebook-new',
    on: {
      click: () => {
        creatingNote = true;
        title.disabled = add.disabled = true;
        editor?.enable(false);
        return inNotes(() => action(session.create)).finally(() => {
          creatingNote = false;
          add.disabled = false;
          title.disabled = !session.current() || needsEditorSync;
          editor?.enable(!title.disabled);
          if (!panel.hidden && view === 'notes') editor?.focus();
        });
      },
    },
  });
  const retry = Button({
    text: '重试',
    hidden: true,
    on: {
      click: () =>
        action(async () => {
          const active = session.current();
          if (!active) {
            const notes = await index.refresh();
            if (notes.length) await select(await store.get(notes[0].id));
            else updateStatus(status, '笔记保存在此浏览器中。');
          } else {
            await flush();
            if (!editor || needsEditorSync) await select(active);
          }
          retry.hidden = true;
        }),
    },
  });
  const saveCopy = Button({
    text: '另存草稿副本',
    hidden: true,
    on: {
      click: () =>
        action(async () => {
          const saved = await session.saveCopy();
          if (saved === false)
            updateStatus(status, '已保存副本。之后的修改仍在当前草稿中，请再次另存。');
          else if (saved) updateStatus(status, '已将草稿另存为副本，原笔记保留。', 'success');
        }),
    },
  });
  let deleteTarget = null;
  const deleteButton = Button({
    id: 'notebook-delete-note',
    text: '删除笔记',
    disabled: true,
    on: { click: () => requestDelete().catch(report) },
  });
  // Navigation first saves the drawing through this same transaction queue.
  // Never enqueue a change of note until the router actually left the canvas.
  async function inNotes(work) {
    if (view !== 'notes') {
      await navigate('notebook');
      if (disposed || panel.hidden || view !== 'notes') return;
    }
    return work();
  }
  async function requestDelete() {
    const id = session.current()?.id;
    if (!id) return;
    return inNotes(() =>
      action(async () => {
        await flush();
        const active = session.current();
        if (active?.id !== id) throw Error('当前笔记已切换，请重新选择后再删除。');
        deleteTarget = id;
        deleteTitle.textContent = `删除「${active.title}」？`;
        deleteModal.open();
      }),
    );
  }
  const index = mountNotebookIndex({
    store,
    session,
    empty,
    deleteButton,
    editDrawing,
    report,
    activeDrawing: () => (view === 'notes' ? null : activeDrawingId),
    openBatch: () => manager.open('batch'),
    openTrash: () => inNotes(openTrash).catch(report),
    openNote: (id) =>
      inNotes(() =>
        action(async () => {
          await flush();
          const latest = await store.get(id);
          if (!latest) throw Error('笔记已被删除，请刷新列表。');
          await select(latest);
        }),
      ).catch(report),
  });
  const notebookIndex = index.element;
  const archive = mountNotebookArchive({
    store,
    action,
    refresh: index.refresh,
    download,
    status,
    flush,
    captureDraft: () => (session.hasDraft() ? session.capture() : null),
  });
  function openTrash() {
    return action(async () => {
      await flush();
      await archive.openTrash();
    });
  }
  const files = mountNotebookFiles({
    session,
    store,
    archive,
    refresh: index.refresh,
    currentEditor: () => editor,
    status,
    report,
    editDrawing,
    sendNoteToGraphic,
  });
  const content = Box({
    className: 'notebook-content',
    hidden: true,
    children: [host, files.attachments],
  });
  const fileActions = Button({
    text: '导入 / 导出',
    id: 'notebook-actions',
    on: { click: openFiles },
  });
  const heading = ToolHeader({ className: 'page-heading chronicle-heading', title: '笔记本' }),
    helpButton = Button({ text: '使用说明' }),
    help = ToolHelp({
      id: 'notebook-help',
      hidden: true,
      children: [
        Box({
          tag: 'ol',
          children: [
            Box({
              tag: 'li',
              text: '新建笔记后直接输入。工具栏可切换即时渲染、所见即所得、分屏预览，或打开图表、大纲、全屏。“更多”中提供表情、公式、录音、代码配色和格式检查。',
            }),
            Box({
              tag: 'li',
              text: '支持标题、表格、待办、引用、脚注、目录、代码高亮、KaTeX 公式，以及 Mermaid、Markmap、Graphviz、流程图、五线谱、化学结构和波形图。ECharts、脑图数据和 WaveDrom 只接受 JSON，不执行脚本。',
            }),
            Box({
              tag: 'li',
              text: '工具结果的“加入笔记本”可追加至已有笔记或新建笔记，记录来源和完整结果。图片和文件原始字节保存在附件中。',
            }),
            Box({
              tag: 'li',
              text: '“插入脑图”和“插入线索白板”直接在当前笔记中创建可编辑内容；没有笔记时会新建一篇。编辑后点击“返回笔记”，正文中的预览图和可编辑图稿链接可再次打开。',
            }),
            Box({
              tag: 'li',
              text: '选中笔记后，可在笔记列表上方点击“删除笔记”，确认后移入回收站，可恢复正文、附件、脑图和白板；仅“彻底删除”不可撤销。笔记仅存在当前浏览器和当前网站地址下，不会上传或跨设备同步，请定期备份。',
            }),
            Box({
              tag: 'li',
              text: '顶部“导入 / 导出”可保存 Markdown、独立 HTML，或打印 / 另存 PDF。“完整备份当前笔记”与“备份全部笔记”包含正文、附件、可编辑脑图和白板。全部备份包含回收站；超过单文件限额时分批下载，所有分批文件都需保留。导入备份会创建副本，不覆盖现有笔记。录音需要主动授权麦克风，完成后保存在当前笔记附件中。',
            }),
            Box({
              tag: 'li',
              text: '图片和文件可用工具栏附件按钮、拖入或粘贴加入；富文本粘贴会转换为 Markdown。外链图片不自动加载，PlantUML 保留源码并提示其需要外部服务。',
            }),
            Box({
              tag: 'li',
              text: '整理笔记支持项目、标签、置顶和排序，批量管理可一起调整多篇笔记。搜索同时覆盖图稿文字、节点备注及文字附件。附件与图稿可重命名、删除、替换、复制和移动，管理操作前自动保存历史。',
            }),
            Box({
              tag: 'li',
              text: '历史版本最多保留 20 份且合计 64 MB，自动检查点约每 5 分钟记录一次，管理操作额外记录。可查看、恢复或单独下载；完整备份包含历史。如果单篇完整备份超过 128 MB，请分别下载当前状态及需要保留的历史版本。笔记关联可插入引用和查看反向引用，不把笔记内容放入网址。',
            }),
            Box({
              tag: 'li',
              text: '单篇正文最多 2 MB，单附件 32 MB，单篇合计 64 MB，最多 500 篇（含回收站）。',
            }),
          ],
        }),
      ],
    });
  function insertGraphic(kind) {
    after(
      async () => {
        await flush();
        return session.current()?.id;
      },
      (noteId) => createGraphic(kind, noteId),
    );
  }
  function openFiles() {
    if (view === 'notes') {
      files.open();
      return;
    }
    inNotes(() => action(() => files.open())).catch(report);
  }
  function editDrawing(noteId, id) {
    after(
      () => flush(),
      () => openGraphic(noteId, id),
    );
  }
  function switchView(target) {
    after(
      async () => {
        await flush();
        const active = session.current();
        return active && drawingsIn(active).find((entry) => entry.drawing.kind === target.id);
      },
      (entry) => (entry ? openGraphic(entry.noteId, entry.drawing.id) : navigate(target.route)),
    );
  }
  const viewButtons = notebookViews.map((target) =>
    Button({
      text: target.title,
      variant: 'choice',
      attrs: {
        'data-notebook-view-link': target.id,
        'aria-pressed': String(target.id === 'notes'),
      },
      on: { click: () => switchView(target) },
    }),
  );
  const viewBar = Toolbar({
    attrs: { 'aria-label': '笔记本视图', role: 'group' },
    children: viewButtons,
  });
  const notebookHelp = [...help.childNodes],
    graphicHelp = new Map(
      ['mindmap', 'whiteboard'].map((kind) => [
        kind,
        createToolHelpContent(kind, drawingName(kind)),
      ]),
    );
  const graphicsHost = Box({
    id: 'notebook-graphics',
    className: 'notebook-graphics',
    hidden: true,
  });
  const documentCard = Card({
    className: 'surface notebook-document',
    children: [
      Box({
        className: 'notebook-document-heading',
        children: [title, Toolbar({ children: [status, retry, saveCopy] })],
      }),
      empty,
      content,
    ],
  });
  heading.append(
    Toolbar({
      className: 'heading-actions',
      children: [
        add,
        Button({ text: '插入脑图', on: { click: () => insertGraphic('mindmap') } }),
        Button({ text: '插入线索白板', on: { click: () => insertGraphic('whiteboard') } }),
        fileActions,
        helpButton,
      ],
    }),
  );
  disclosureController(helpButton, help);
  const addHome = add.parentElement;
  let compactFormatting = false;
  const formatToggle = Button({
    text: '格式工具',
    attrs: { 'aria-expanded': 'false' },
    on: {
      click: () => {
        compactFormatting = !compactFormatting;
        formatToggle.setAttribute('aria-expanded', String(compactFormatting));
        editor?.setToolbarVisible(compactFormatting);
      },
    },
  });
  const compactActions = Toolbar({ hidden: true, children: [formatToggle] });
  const compactIndex = Disclosure({
    className: 'notebook-compact-index',
    hidden: true,
    children: [Box({ tag: 'summary', text: '笔记列表与图稿' })],
  });
  const notebookLayout = Box({
    className: 'notebook-layout',
    children: [
      notebookIndex,
      Box({ className: 'notebook-workspace', children: [documentCard, graphicsHost] }),
    ],
  });
  const panel = ToolPanel({
    id: 'panel-notebook',
    className: 'panel site-page',
    hidden: true,
    children: [heading, help, viewBar, files.inputs, compactIndex, notebookLayout],
  });
  panel.insertBefore(compactActions, compactIndex);
  main.append(panel);
  const manager = mountNotebookManager({
    store,
    current: session.current,
    download,
    show: (id) => openReference(id, true),
    perform: async (fn) => {
      if (view !== 'notes') {
        await navigate('notebook');
        if (disposed || panel.hidden || view !== 'notes')
          throw Error('图稿未能保存。请先解决图稿冲突，再管理笔记。');
      }
      try {
        await flush();
      } catch (error) {
        report(error);
        throw error;
      }
      return action(async () => {
        await fn();
        await index.refresh();
        const active = session.current();
        if (active) {
          const latest = await store.get(active.id);
          if (latest) await select(latest);
        }
      });
    },
  });
  const managementActions = Toolbar({
    children: [
      Button({ text: '整理笔记', on: { click: () => manager.open('organize') } }),
      Button({ text: '附件与图稿', on: { click: () => manager.open('assets') } }),
      Button({ text: '历史版本', on: { click: () => manager.open('history') } }),
      Button({ text: '笔记关联', on: { click: () => manager.open('links') } }),
    ],
  });
  documentCard.insertBefore(managementActions, empty);
  const deleteTitle = Box({ tag: 'h2', id: 'notebook-delete-title' }),
    deleteClose = Button({ text: '取消' }),
    deleteConfirm = Button({
      text: '确认删除',
      on: {
        click: () =>
          action(async () => {
            const removed = await session.remove(deleteTarget);
            if (disposed) return;
            deleteModal.close();
            if (!removed) {
              await index.refresh();
              return;
            }
            clearSelectionView();
            const notes = await index.refresh();
            if (notes.length) await select(await store.get(notes[0].id));
            else updateStatus(status, '笔记已移入回收站');
          }),
      },
    });
  const deleteDialog = Dialog({
    id: 'notebook-delete',
    attrs: {
      'aria-labelledby': 'notebook-delete-title',
      'aria-describedby': 'notebook-delete-description',
    },
    children: [
      deleteTitle,
      Box({
        tag: 'p',
        id: 'notebook-delete-description',
        text: '这篇笔记的正文、附件、脑图和线索白板将一起移入回收站，可随时恢复。回收站不会自动清理。',
      }),
      Toolbar({ children: [deleteClose, deleteConfirm] }),
    ],
  });
  document.body.append(deleteDialog);
  const deleteModal = dialogController(deleteDialog, {
    closeButton: deleteClose,
    initialFocus: deleteClose,
  });
  function report(error, context = '') {
    if (disposed) return;
    const dirty = session.hasDraft();
    retry.hidden = false;
    if (dirty && error?.name === 'NoteConflictError') saveCopy.hidden = false;
    updateStatus(
      status,
      context +
        (error?.message || '操作失败。') +
        (dirty && !context ? ' 当前编辑仍保留，可导出后重试。' : ''),
      'error',
    );
  }
  function savedStatus() {
    saveCopy.hidden = retry.hidden = true;
    updateStatus(status, '已保存到本机', 'success');
  }
  function clearSelectionView() {
    activeDrawingId = null;
    needsEditorSync = false;
    saveCopy.hidden = retry.hidden = true;
    recorder.close();
    editor?.set({ markdown: '', assets: [] });
    editor?.enable(false);
    display();
    index.drawList(false);
  }
  function display() {
    const active = session.current();
    files.display(active);
    content.hidden = !active;
    // A denied storage request can fail before any note is selected. Never
    // hide the status or retry control along with the absent document title.
    title.hidden = !active;
    managementActions.hidden = docked || !active;
    deleteButton.disabled = !active;
    title.disabled = !active || needsEditorSync || creatingNote;
    title.value = active?.title || '';
  }
  function markDirty() {
    if (!needsEditorSync) session.markDirty();
  }
  function openReference(id, navigateToNote = false) {
    return after(
      async () => {
        await flush();
        const note = await store.get(id);
        if (!note) throw Error('引用笔记不存在或已删除。');
        await select(note);
      },
      () => {
        if (navigateToNote) return navigate('notebook');
      },
    );
  }
  async function ensureEditor() {
    if (editor) return editor;
    if (loadingEditor) return loadingEditor;
    loadingEditor = createNoteEditor(host, {
      change: () => {
        const active = session.current();
        if (active && editor && !needsEditorSync && editor.get() !== active.markdown) {
          markDirty();
          session.capture();
        }
      },
      dirty: markDirty,
      attach: files.attach,
      openAttachment: files.openAttachment,
      openNote: (id) => openReference(id),
      openAsset: (id) => {
        const active = session.current();
        const entry =
          active &&
          drawingsIn(active).find((e) => e.drawing.id === id || e.drawing.previewId === id);
        if (!entry) return false;
        editDrawing(active.id, entry.drawing.id);
        return true;
      },
      record: () => {
        const active = session.current();
        if (active) recorder.open(active.id);
      },
      exportNote: files.open,
    })
      .then((value) => {
        if (disposed) value.destroy();
        else {
          editor = value;
          editor.setToolbarVisible(!docked || compactFormatting);
        }
        return value;
      })
      .finally(() => {
        loadingEditor = null;
      });
    return loadingEditor;
  }
  function lockEditor() {
    needsEditorSync = true;
    title.disabled = true;
    editor?.enable(false);
  }
  async function syncEditor(note) {
    const ed = await ensureEditor();
    if (disposed || session.current()?.id !== note.id) return;
    ed.set(session.current());
    needsEditorSync = false;
    title.disabled = creatingNote;
    ed.enable(!creatingNote);
  }
  async function showSelection(note, { deferEditor = false, drawingId } = {}) {
    activeDrawingId = drawingId || null;
    lockEditor();
    display();
    index.drawList();
    if (deferEditor) return;
    updateStatus(status, '正在打开笔记…');
    await syncEditor(note);
    if (!disposed && !session.hasDraft() && session.current()?.id === note.id) savedStatus();
  }
  function suspend() {
    recorder.close();
    editor?.suspend();
    files.suspend();
    flush().catch(report);
  }
  async function refreshSelection() {
    const notes = await index.refresh(),
      prior = session.current();
    if (!prior || view !== 'notes' || session.hasDraft() || disposed) return notes;
    const summary = notes.find((n) => n.id === prior.id);
    if (summary && summary.revision === prior.revision) return notes;
    // A missing summary can mean deletion, or a restore racing this read.
    // Check the original ID before choosing a fallback, even for a namesake.
    updateStatus(status, '正在读取笔记…');
    const latest = await store.get(prior.id);
    if (disposed || view !== 'notes' || session.current() !== prior || session.hasDraft())
      return notes;
    if (latest) {
      if (summary?.revision !== latest.revision) index.remember(latest, false);
      await select(latest);
    } else if (session.releaseSelection(prior)) {
      clearSelectionView();
      // Another tab can create a replacement while the lookup is pending.
      return index.refresh();
    }
    return notes;
  }
  title.addEventListener('input', markDirty);
  const onPanel = (e) => {
    if (docked && e.detail.name !== 'notebook') return;
    if (e.detail.name === 'notebook') {
      view = e.detail.notebookView || 'notes';
      if (view === 'notes') activeDrawingId = null;
      documentCard.hidden = view !== 'notes';
      graphicsHost.hidden = view === 'notes';
      for (const button of viewButtons)
        button.setAttribute('aria-pressed', String(button.dataset.notebookViewLink === view));
      help.replaceChildren(...(graphicHelp.get(view) || notebookHelp));
      helpButton.setAttribute(
        'aria-label',
        (view === 'notes' ? '笔记本' : drawingName(view)) + '使用说明',
      );
      action(async () => {
        if (!index.ready()) updateStatus(status, '正在读取笔记…');
        const notes = await refreshSelection();
        if (disposed) return;
        const active = session.current();
        if (active) {
          if (needsEditorSync && view === 'notes') await syncEditor(active);
          if (disposed) return;
          if (session.hasDraft()) session.capture();
          display();
          if (!session.hasDraft()) updateStatus(status, '已保存到本机', 'success');
        } else if (notes.length) await select(await store.get(notes[0].id));
        else if (docked) await session.create();
        else updateStatus(status, '笔记保存在此浏览器中。');
        if (docked && view === 'notes' && session.current()) {
          const ed = await ensureEditor();
          if (docked && !panel.hidden) ed.focus();
        }
      });
    }
    if (e.detail.name !== 'notebook' || view !== 'notes') suspend();
  };
  document.addEventListener('arg:panelchange', onPanel);
  const onHide = () => {
    if (document.visibilityState === 'hidden') flush().catch(report);
  };
  document.addEventListener('visibilitychange', onHide);
  const beforeUnload = (e) => {
    if (session.hasDraft()) {
      flush().catch(report);
      e.preventDefault();
      e.returnValue = '';
    }
  };
  window.addEventListener('beforeunload', beforeUnload);

  const captureUI = mountNotebookCapture({ session, current, refresh: index.refresh, navigate });
  onDisconnect(panel, () => {
    disposed = true;
    const finishing = session.destroy();
    manager.destroy();
    index.destroy();
    recorder.destroy();
    editor?.destroy();
    captureUI.destroy();
    files.destroy();
    deleteModal.destroy();
    archive.destroy();
    deleteDialog.remove();
    document.removeEventListener('arg:panelchange', onPanel);
    document.removeEventListener('visibilitychange', onHide);
    window.removeEventListener('beforeunload', beforeUnload);
    finishing.finally(store.close).catch((error) => {
      console.error('关闭笔记本时保存或释放存储失败。', error?.name);
    });
  });
  display();
  index.drawList(false);
  return {
    panel,
    graphicsHost,
    flush,
    update: session.update,
    openFiles,
    workspaceGet: store.workspaceGet,
    workspaceSet: store.workspaceSet,
    storageSummary: async () => {
      await flush();
      return store.usage();
    },
    openTrash,
    setDocked(value) {
      docked = value;
      heading.hidden = value;
      viewBar.hidden = value;
      compactActions.hidden = !value;
      managementActions.hidden = value || !session.current();
      compactFormatting = false;
      formatToggle.setAttribute('aria-expanded', 'false');
      editor?.setToolbarVisible(!value);
      if (value) {
        compactActions.prepend(add);
        compactIndex.open = false;
      } else addHome.prepend(add);
      compactIndex.hidden = !value;
      if (value) compactIndex.append(notebookIndex);
      else notebookLayout.prepend(notebookIndex);
      if (!value) suspend();
    },
    activate() {
      onPanel({ detail: { name: 'notebook', notebookView: 'notes' } });
    },
    currentId: () => session.current()?.id || null,
    currentDrawing: (id) => {
      const active = session.current();
      return active && drawingsIn(active).find(({ drawing }) => drawing.id === id)?.drawing;
    },
    focus: session.focus,
    list: async () => {
      await flush();
      return store.list();
    },
    read: session.read,
    show: (id) =>
      inNotes(() =>
        action(async () => {
          await flush();
          const note = await store.get(id);
          if (!note) throw Error('笔记已被删除。');
          // Returning from a canvas already synchronized its note in onPanel.
          // Replacing that editor again revokes previews while they are loading.
          const active = session.current();
          if (!needsEditorSync && active?.id === id && active.revision === note.revision) return;
          await select(note);
        }),
      ),
  };
}
