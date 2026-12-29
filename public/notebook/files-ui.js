import {
  Box,
  Button,
  Dialog,
  dialogController,
  Input,
  Toolbar,
  updateStatus,
} from '../ui/index.js';
import { playableMedia, snapshot, snapshotFile } from '../handoff/model.js';
import { drawingName, drawingsIn } from '../graphics/model.js';
import { exportBackup, importMarkdown, MAX_ASSET, MAX_BACKUP, portableMarkdown } from './model.js';
import { exportHTML } from './export.js';

export function download(value, name, type) {
  const url = URL.createObjectURL(value instanceof Blob ? value : new Blob([value], { type })),
    a = Box({ tag: 'a', attrs: { href: url, download: name.replace(/[\\/:*?"<>|]/g, '_') } });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

// Own the file controls, import workflow and preview URLs. All writes go
// through the original session or the store's atomic batch import.
export function mountNotebookFiles({
  session,
  store,
  archive,
  refresh,
  currentEditor,
  status,
  report,
  editDrawing,
  sendNoteToGraphic,
}) {
  const { action, after, capture, flush, select } = session;
  const attachments = Box({ id: 'notebook-attachments', className: 'notebook-attachments' });
  const exportMD = Button({
    text: '导出 Markdown',
    on: {
      click: () => {
        const active = capture();
        if (!active) return;
        download(portableMarkdown(active), active.title + '.md', 'text/markdown;charset=utf-8');
      },
    },
  });
  const exportPage = Button({
    text: '导出 HTML',
    on: {
      click: () =>
        action(async () => {
          const active = capture(),
            editor = currentEditor();
          if (!active || !editor) return;
          const note = structuredClone(active),
            document = await editor.document(note.title);
          download(
            await exportHTML(note, editor.portableHTML(document, note)),
            note.title + '.html',
            'text/html;charset=utf-8',
          );
        }),
    },
  });
  const print = Button({
    text: '打印 / PDF',
    on: {
      click: () =>
        action(async () => {
          const active = capture(),
            editor = currentEditor();
          if (!active || !editor) return;
          const sheet = await editor.document(active.title);
          sheet.className = 'notebook-print-document';
          sheet.removeAttribute('aria-hidden');
          document.body.append(sheet);
          document.body.classList.add('notebook-printing');
          try {
            window.print();
          } finally {
            document.body.classList.remove('notebook-printing');
            sheet.remove();
          }
        }),
    },
  });
  const backupOne = Button({
    text: '完整备份当前笔记',
    disabled: true,
    on: {
      click: () =>
        action(async () => {
          const active = capture();
          if (!active) return;
          download(exportBackup([active]), active.title + '-完整备份.json', 'application/json');
          updateStatus(status, '完整备份已下载，包含正文、附件和可编辑图稿。', 'success');
        }),
    },
  });
  const backup = Button({
    text: '备份全部笔记',
    on: { click: () => action(archive.prepareBackup) },
  });
  const importFile = Input({
    id: 'notebook-import',
    type: 'file',
    attrs: { accept: '.json,.md,text/markdown,application/json', multiple: true },
  });
  async function saveBeforeImport() {
    try {
      await flush();
      return true;
    } catch (error) {
      report(error, '本批文件尚未导入。请先处理当前草稿，再重新选择文件。');
      return false;
    }
  }
  importFile.addEventListener('change', () => {
    const files = Array.from(importFile.files || []);
    importFile.value = '';
    if (!files.length) return;
    action(async () => {
      const markdown = /\.md$/i.test(files[0].name);
      if (files.some((f) => /\.md$/i.test(f.name) !== markdown))
        throw Error('请分开选择 Markdown 笔记和 JSON 备份。');
      if (files.reduce((sum, file) => sum + file.size, 0) > MAX_BACKUP)
        throw Error('一次导入最多 128 MB。含分批索引的备份可分次导入。');
      if (!(await saveBeforeImport())) return;
      const texts = await Promise.all(
        files.map(async (file) => {
          const bytes = await file.arrayBuffer();
          try {
            return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
          } catch {
            throw Error(
              '“' +
                file.name +
                '”不是有效的 UTF-8 文件。本批未导入，请检查文件或另存为 UTF-8 后重试。',
            );
          }
        }),
      );
      // File reads may outlast new edits. Resolve those before inserting any copies.
      if (!(await saveBeforeImport())) return;
      const records = markdown
        ? await store.importCopies(
            texts.map((text, i) => importMarkdown(text, files[i].name.replace(/\.md$/i, ''))),
          )
        : await store.importBackup(texts);
      // The transaction has committed. A failure to show the result must not
      // invite a second import or hide a conflict in the outgoing draft.
      try {
        await refresh();
        const first = records.find((n) => !n.deletedAt);
        if (first) await select(first);
        else if (session.hasDraft()) await flush();
      } catch (error) {
        report(error, `已导入 ${records.length} 篇笔记，无需重复导入。`);
        return;
      }
      updateStatus(
        status,
        `已导入 ${records.length} 篇笔记，原有笔记保留；回收站记录仍在回收站。`,
        'success',
      );
    });
  });
  const file = Input({ id: 'notebook-file', type: 'file', attrs: { multiple: true } });
  file.addEventListener('change', () => {
    const selected = Array.from(file.files || []);
    file.value = '';
    attach(selected);
  });
  const addFile = Button({
    text: '添加附件',
    on: {
      click: () => {
        if (session.current()) file.click();
      },
    },
  });
  const noteGraphicButtons = ['mindmap', 'whiteboard'].map((kind) =>
    Button({
      text: '正文加入' + drawingName(kind),
      disabled: true,
      on: {
        click: () =>
          after(
            async () => {
              if (!session.current()) throw Error('请先新建或打开笔记。');
              await flush();
              return structuredClone(capture());
            },
            (note) => sendNoteToGraphic(kind, note),
          ),
      },
    }),
  );
  const filesClose = Button({ text: '关闭' }),
    filesDialog = Dialog({
      id: 'notebook-actions-dialog',
      className: 'ui-flow-dialog',
      attrs: { 'aria-labelledby': 'notebook-actions-title' },
      children: [
        Toolbar({
          children: [
            Box({ tag: 'h2', id: 'notebook-actions-title', text: '笔记文件' }),
            filesClose,
          ],
        }),
        Box({ tag: 'h3', text: '当前笔记' }),
        Toolbar({
          children: [
            backupOne,
            Button({
              text: '备份当前状态（不含历史）',
              on: {
                click: () => {
                  const active = capture();
                  if (!active) return;
                  const note = { ...active };
                  delete note.history;
                  download(
                    exportBackup([note]),
                    active.title + '-当前状态.json',
                    'application/json',
                  );
                },
              },
            }),
            exportMD,
            exportPage,
            print,
            addFile,
            ...noteGraphicButtons,
          ],
        }),
        Box({ tag: 'h3', text: '全部笔记' }),
        Toolbar({
          children: [
            backup,
            Button({ text: '导入笔记 / 备份', on: { click: () => importFile.click() } }),
          ],
        }),
        Box({
          tag: 'p',
          text: '旧版分批备份请一次选中同一批的全部 JSON 文件，保留跨文件的笔记链接。每次导入合计最多 128 MB。',
        }),
      ],
    });
  document.body.append(filesDialog);
  const filesModal = dialogController(filesDialog, {
    closeButton: filesClose,
    initialFocus: filesClose,
  });
  filesDialog.addEventListener('click', (e) => {
    if (e.target.closest('button') && e.target !== filesClose) filesModal.close();
  });

  let attachmentURLs = [];
  function releaseAttachments() {
    for (const url of attachmentURLs) URL.revokeObjectURL(url);
    attachmentURLs = [];
    attachments.replaceChildren();
  }
  function display(active) {
    for (const button of [backupOne, exportMD, exportPage, print, addFile, ...noteGraphicButtons])
      button.disabled = !active;
    releaseAttachments();
    if (!active) return;
    const drawings = drawingsIn(active);
    for (const asset of active.assets) {
      const info = snapshot(asset),
        row = Box({ className: 'notebook-attachment' }),
        label = Box({ tag: 'strong', text: asset.name }),
        drawing = drawings.find(
          (entry) => entry.drawing.id === asset.id || entry.drawing.previewId === asset.id,
        );
      if (info.mime.startsWith('image/')) {
        const url = URL.createObjectURL(new Blob([asset.bytes], { type: info.mime }));
        attachmentURLs.push(url);
        row.append(Box({ tag: 'img', attrs: { src: url, alt: asset.name, loading: 'lazy' } }));
      }
      if (playableMedia(info.mime)) {
        const url = URL.createObjectURL(new Blob([asset.bytes], { type: info.mime }));
        attachmentURLs.push(url);
        row.append(
          Box({
            tag: info.mime.startsWith('audio/') ? 'audio' : 'video',
            attrs: { controls: true, preload: 'metadata', src: url, 'aria-label': asset.name },
          }),
        );
      }
      row.append(label, Box({ tag: 'span', text: asset.bytes.length.toLocaleString() + ' 字节' }));
      if (drawing)
        row.append(
          Button({
            text: '编辑' + drawingName(drawing.drawing.kind),
            attrs: { 'data-edit-drawing': drawing.drawing.id },
            on: { click: () => editDrawing(active.id, drawing.drawing.id) },
          }),
        );
      row.append(
        Button({
          text: '下载原始附件',
          on: { click: () => download(asset.bytes, asset.name, 'application/octet-stream') },
        }),
      );
      attachments.append(row);
    }
  }
  function attach(files) {
    const id = session.current()?.id;
    return action(async () => {
      if (!id || session.current()?.id !== id) return;
      const results = [];
      for (const f of files) {
        if (f.size > MAX_ASSET) throw Error('单附件最多 32 MB。');
        results.push(await snapshotFile(f));
      }
      await session.attach(id, results);
    });
  }
  return {
    inputs: Box({ hidden: true, children: [importFile, file] }),
    attachments,
    attach,
    display,
    open: () => filesModal.open(),
    openAttachment: () => file.click(),
    suspend() {
      attachments.querySelectorAll('audio,video').forEach((n) => n.pause());
    },
    destroy() {
      releaseAttachments();
      filesModal.destroy();
      filesDialog.remove();
    },
  };
}
