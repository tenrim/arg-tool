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
import { snapshot, snapshotFile, textPrefix } from '../handoff/model.js';
import { connectNotebook } from '../handoff/button.js';
import { appendResult, MAX_ASSET } from './model.js';

export function mountNotebookCapture({ session, current, refresh, navigate }) {
  // Source result capture is a named, explicit bridge. Never read text from the
  // rendered result DOM; validate source ownership before and after async reads.
  const captureTitle = Box({ tag: 'h2', id: 'notebook-capture-title', text: '加入笔记本' }),
    captureClose = Button({ text: '关闭' }),
    destination = Select({ id: 'notebook-destination', attrs: { 'aria-label': '目标笔记' } }),
    entryTitle = Input({
      id: 'notebook-entry-title',
      attrs: { maxlength: 120, 'aria-label': '记录标题' },
    }),
    comment = Input({
      id: 'notebook-comment',
      placeholder: '可选：写下你的想法',
      attrs: { 'aria-label': '备注', maxlength: 2000 },
    }),
    fileChoice = Select({
      id: 'notebook-result-file',
      attrs: { 'aria-label': '选择要保存的结果' },
    }),
    captureStatus = Status({ id: 'notebook-capture-status' });
  const capturePreview = Box({ tag: 'pre', className: 'notebook-capture-preview' });
  function lockFields(value) {
    for (const field of [destination, entryTitle, fileChoice, comment]) field.disabled = value;
  }
  let request = null,
    items = [],
    captured = null,
    sourceInfo = null,
    captureRevision = 0;
  const submit = Button({
      id: 'notebook-capture-save',
      text: '保存到笔记',
      variant: 'primary',
      disabled: true,
      on: {
        click: async () => {
          if (!captured || !request?.isCurrent()) {
            updateStatus(captureStatus, '来源结果已改变，请关闭后重新执行。', 'error');
            return;
          }
          const rev = captureRevision,
            lease = request,
            data = captured;
          const info = {
            title: entryTitle.value || sourceInfo.tool,
            ...sourceInfo,
            comment: comment.value,
          };
          submit.disabled = true;
          lockFields(true);
          updateStatus(captureStatus, '正在保存…');
          try {
            const { id } = await session.update(
              destination.value,
              (note) => {
                if (rev !== captureRevision || !captureDialog.open || !lease.isCurrent())
                  throw Error('来源结果已失效。');
                return appendResult(note, data, info);
              },
              {
                title: info.title,
                missing: '目标笔记已被删除，请重新选择。',
                conflict:
                  '加入笔记时正文也发生了修改。当前正文草稿已保留，请先导出，再重新打开笔记。',
              },
            );
            if (rev !== captureRevision) return;
            captured = null;
            request = null;
            updateStatus(captureStatus, '已加入笔记本', 'success');
            openSaved.hidden = false;
            openSaved.onclick = () =>
              session.after(
                async () => {
                  try {
                    const latest = await session.read(id);
                    if (rev !== captureRevision || !captureDialog.open) return;
                    if (!latest) throw Error('这篇笔记已被删除。请到笔记本的回收站查看。');
                    await session.select(latest);
                    return true;
                  } catch (error) {
                    if (rev === captureRevision)
                      updateStatus(captureStatus, error.message, 'error');
                  }
                },
                (selected) => {
                  if (!selected || rev !== captureRevision || !captureDialog.open) return;
                  captureModal.close();
                  return navigate('notebook');
                },
              );
          } catch (error) {
            if (rev !== captureRevision) return;
            lockFields(false);
            updateStatus(captureStatus, error.message, 'error');
            submit.disabled = !captured;
          }
        },
      },
    }),
    openSaved = Button({ text: '查看笔记', hidden: true });
  const captureDialog = Dialog({
    id: 'notebook-capture',
    className: 'ui-flow-dialog',
    attrs: { 'aria-labelledby': 'notebook-capture-title' },
    children: [
      Toolbar({ children: [captureTitle, captureClose] }),
      Field({ label: '保存位置', control: destination }),
      Field({ label: '记录标题', control: entryTitle }),
      fileChoice,
      capturePreview,
      comment,
      Toolbar({ children: [submit, openSaved] }),
      captureStatus,
    ],
  });
  document.body.append(captureDialog);
  const captureModal = dialogController(captureDialog, {
    closeButton: captureClose,
    initialFocus: destination,
  });
  async function pick(index, rev) {
    try {
      submit.disabled = true;
      captured = null;
      capturePreview.textContent = '';
      updateStatus(captureStatus, '正在读取结果…');
      const item = items[index];
      if (item instanceof Blob && item.size > MAX_ASSET) throw Error('结果超过 32 MB。');
      const data = item instanceof Blob ? await snapshotFile(item) : snapshot(item);
      if (rev !== captureRevision) return;
      if (!request?.isCurrent()) throw Error('来源结果已改变，请重新执行。');
      captured = data;
      capturePreview.textContent = captured.mime.startsWith('text/')
        ? textPrefix(captured.text, 500) + (captured.text.length > 500 ? '\n…（保存完整内容）' : '')
        : `${captured.name} · ${captured.bytes.length.toLocaleString()} 字节`;
      updateStatus(captureStatus, '');
      submit.disabled = false;
    } catch (error) {
      if (rev === captureRevision) updateStatus(captureStatus, error.message, 'error');
    }
  }
  fileChoice.addEventListener('change', () => pick(Number(fileChoice.value), ++captureRevision));
  const disconnect = connectNotebook(async (value) => {
    request = value;
    captured = null;
    items = [];
    const rev = ++captureRevision;
    entryTitle.value = '工具结果';
    comment.value = '';
    lockFields(false);
    destination.disabled = true;
    destination.replaceChildren();
    capturePreview.textContent = '';
    submit.disabled = true;
    openSaved.hidden = true;
    openSaved.onclick = null;
    fileChoice.hidden = true;
    updateStatus(captureStatus, '正在读取结果…');
    captureModal.open();
    try {
      sourceInfo = current();
      entryTitle.value = sourceInfo.tool;
      await session.flush();
      if (rev !== captureRevision) return;
      const result = await value.read();
      if (rev !== captureRevision) return;
      const notes = await refresh();
      if (rev !== captureRevision) return;
      if (!value.isCurrent()) throw Error('来源结果已改变，请重新执行。');
      destination.replaceChildren(
        Option('新建笔记', ''),
        ...notes.map((n) => Option(n.title, n.id)),
      );
      const active = session.current();
      if (active && notes.some((n) => n.id === active.id)) destination.value = active.id;
      destination.disabled = false;
      items = result?.files?.length ? [...result.files] : [result];
      fileChoice.replaceChildren(
        ...items.map((n, i) => Option(n.name || `结果 ${i + 1}`, String(i))),
      );
      fileChoice.hidden = items.length < 2;
      await pick(0, rev);
    } catch (error) {
      if (rev === captureRevision) updateStatus(captureStatus, error.message, 'error');
    }
  });
  function reset() {
    captureRevision++;
    request = null;
    captured = null;
    items = [];
    openSaved.onclick = null;
  }
  captureDialog.addEventListener('close', reset);
  return {
    destroy() {
      disconnect();
      reset();
      captureModal.destroy();
      captureDialog.remove();
    },
  };
}
