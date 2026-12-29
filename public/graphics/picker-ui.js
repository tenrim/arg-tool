import {
  Box,
  Button,
  Dialog,
  dialogController,
  Field,
  Input,
  Option,
  Select,
  Status,
  Toolbar,
  updateStatus,
} from '../ui/index.js';
import { noteTitle } from '../notebook/model.js';
import { textPrefix } from '../handoff/model.js';
import { connectGraphics } from './bridge.js';
import { drawingName, drawingsIn, newDrawing, putDrawing } from './model.js';
import { mergeDrawing } from './interchange.js';
import { drawingWithSource, sourceFromResult } from './sources.js';

// Import, tool results and note links share a destination picker. Its lease
// covers the file choice, preparation, preview, and the eventual store write.
export function mountDrawingPicker({ notebook, current, run, flush, open }) {
  const pickerTitle = Box({ tag: 'h2', id: 'graphic-picker-title', text: '加入白板 / 脑图' }),
    pickerClose = Button({ text: '取消' }),
    kindSelect = Select({
      id: 'graphic-kind',
      children: [Option('线索白板', 'whiteboard'), Option('思维导图', 'mindmap')],
    }),
    target = Select({ id: 'graphic-target' }),
    destination = Select({ id: 'graphic-note' }),
    name = Input({ id: 'graphic-name', attrs: { maxlength: 120 } }),
    pickerStatus = Status({ id: 'graphic-picker-status' }),
    preview = Box({ tag: 'pre', className: 'graphic-capture-preview' }),
    fileSelect = Select({
      id: 'graphic-result-file',
      hidden: true,
      attrs: { 'aria-label': '选择结果文件' },
    });
  let request = null,
    pendingSource = null,
    sourceInfo = null,
    importedDrawing = null,
    entries = [],
    autoName = false,
    pickerRevision = 0,
    items = [];

  async function commit(revision) {
    if (revision !== pickerRevision || !pickerDialog.open) return;
    const source = pendingSource,
      imported = importedDrawing,
      lease = request;
    if (lease && !lease.isCurrent()) throw Error('来源结果已变化，请重新执行后再加入。');
    await notebook.flush();
    await flush();
    if (revision !== pickerRevision) return;
    if (lease && !lease.isCurrent()) throw Error('来源结果已变化，请重新执行后再加入。');
    const entry = entries.find((e) => e.noteId + '/' + e.drawing.id === target.value);
    if (target.value && !entry) throw Error('图稿已变化，请重新选择。');
    const title = name.value.trim();
    if (!entry && title.length > 120) throw Error('新图稿名称最多 120 个字符，请缩短名称后重试。');
    const doc = entry
      ? imported
        ? mergeDrawing(entry.drawing, imported)
        : entry.drawing
      : imported
        ? { ...imported, title: title || imported.title }
        : newDrawing(kindSelect.value, title || drawingName(kindSelect.value));
    const noteId = entry?.noteId || destination.value || null;
    const { drawing, preview } = source ? await drawingWithSource(doc, source) : { drawing: doc };
    if (revision !== pickerRevision || !pickerDialog.open) return;
    const note = await notebook.update(
      noteId,
      (n) => {
        if (revision !== pickerRevision || !pickerDialog.open || (lease && !lease.isCurrent()))
          throw Error('来源结果已变化，请重新执行后再加入。');
        return putDrawing(n, drawing, {
          preview,
          expectedRevision: entry?.drawing.revision ?? 0,
        }).note;
      },
      { title: drawing.title, checkpoint: !!entry },
    );
    if (revision !== pickerRevision) return;
    picker.close();
    await open(note.id, drawing.id, { refreshPreview: !preview });
  }
  const start = Button({
    id: 'graphic-start',
    text: '开始编辑',
    variant: 'primary',
    on: {
      click: () => {
        const revision = pickerRevision,
          controls = [kindSelect, target, destination, name, fileSelect, start],
          disabled = controls.map((input) => input.disabled);
        controls.forEach((input) => (input.disabled = true));
        updateStatus(pickerStatus, '正在准备图稿…');
        const operation = run(() => commit(revision));
        operation
          .finally(() => {
            if (revision === pickerRevision && pickerDialog.open)
              controls.forEach((input, index) => (input.disabled = disabled[index]));
          })
          .catch(() => {});
      },
    },
  });
  const pickerDialog = Dialog({
    id: 'graphic-picker',
    className: 'ui-flow-dialog',
    attrs: { 'aria-labelledby': 'graphic-picker-title' },
    children: [
      Toolbar({ children: [pickerTitle, pickerClose] }),
      Field({ label: '图稿类型', control: kindSelect }),
      Field({ label: '目标图稿', control: target }),
      Field({ label: '所属笔记', control: destination }),
      Field({ label: '新图稿名称', control: name }),
      fileSelect,
      preview,
      pickerStatus,
      Toolbar({ children: [start] }),
    ],
  });
  document.body.append(pickerDialog);
  const picker = dialogController(pickerDialog, {
    closeButton: pickerClose,
    initialFocus: kindSelect,
  });
  function targetList() {
    target.replaceChildren(
      Option('新建' + drawingName(kindSelect.value), ''),
      ...entries
        .filter((e) => e.drawing.kind === kindSelect.value)
        .map((e) => Option(e.noteTitle + ' / ' + e.drawing.title, e.noteId + '/' + e.drawing.id)),
    );
    targetChanged();
  }
  function targetChanged() {
    destination.disabled = name.disabled = !!target.value;
  }
  name.addEventListener('input', () => {
    autoName = false;
  });
  kindSelect.addEventListener('change', () => {
    if (autoName) name.value = drawingName(kindSelect.value);
    targetList();
  });
  target.addEventListener('change', targetChanged);
  async function choose(kind, { noteId, source, imported, title } = {}) {
    const rev = ++pickerRevision;
    request = null;
    pendingSource = source || null;
    importedDrawing = imported ?? null;
    kindSelect.value = kind;
    kindSelect.disabled = !!imported;
    target.disabled = fileSelect.disabled = false;
    preview.textContent = source ? source.name : '';
    fileSelect.hidden = true;
    const proposed = imported?.title || title || source?.name;
    autoName = !proposed;
    name.value = noteTitle(proposed || drawingName(kind));
    start.disabled = true;
    updateStatus(pickerStatus, '正在读取笔记…');
    picker.open();
    if (imported) await flush();
    const notes = await notebook.list();
    if (rev !== pickerRevision || !pickerDialog.open) return;
    entries = notes.flatMap(drawingsIn);
    destination.replaceChildren(Option('新建笔记', ''), ...notes.map((n) => Option(n.title, n.id)));
    if (noteId) destination.value = noteId;
    targetList();
    start.disabled = false;
    updateStatus(pickerStatus, '');
    return rev;
  }
  async function pickSource(index, rev) {
    start.disabled = true;
    pendingSource = null;
    preview.textContent = '';
    updateStatus(pickerStatus, '正在读取结果…');
    const source = await sourceFromResult(items[index], sourceInfo);
    if (rev !== pickerRevision || !pickerDialog.open) return;
    if (!request?.isCurrent()) throw Error('来源结果已变化，请重新加入。');
    pendingSource = source;
    preview.textContent =
      pendingSource.text === null ? pendingSource.name : textPrefix(pendingSource.text, 500);
    updateStatus(pickerStatus, '');
    start.disabled = false;
  }
  function report(error) {
    updateStatus(pickerStatus, error.message || '操作失败。', 'error');
  }
  const disconnect = connectGraphics(async (value) => {
    const info = current();
    const opening = choose('whiteboard');
    const rev = pickerRevision;
    try {
      if ((await opening) !== rev || rev !== pickerRevision) return;
      request = value;
      sourceInfo = info;
      start.disabled = true;
      updateStatus(pickerStatus, '正在读取结果…');
      const result = await value.read();
      if (rev !== pickerRevision) return;
      if (!value.isCurrent()) throw Error('来源结果已变化，请重新执行。');
      items = result?.files?.length ? [...result.files] : [result];
      fileSelect.replaceChildren(
        ...items.map((item, i) => Option(item.name || '结果 ' + (i + 1), String(i))),
      );
      fileSelect.hidden = items.length < 2;
      await pickSource(0, rev);
    } catch (error) {
      if (rev === pickerRevision) report(error);
    }
  });
  fileSelect.onchange = () => {
    const rev = ++pickerRevision;
    pickSource(Number(fileSelect.value), rev).catch((error) => {
      if (rev === pickerRevision) report(error);
    });
  };
  function reset() {
    pickerRevision++;
    request = pendingSource = sourceInfo = importedDrawing = null;
    entries = [];
    items = [];
  }
  pickerDialog.addEventListener('close', reset);
  return {
    choose,
    report,
    isOpen: () => pickerDialog.open,
    destroy() {
      disconnect();
      reset();
      picker.destroy();
      pickerDialog.remove();
    },
  };
}
