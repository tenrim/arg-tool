import {
  Box,
  Button,
  Card,
  Dialog,
  dialogController,
  Status,
  Textarea,
  Toolbar,
  updateStatus,
} from '../ui/index.js';
import { sourceBytes, writebackText } from './sources.js';

// The confirmation holds the exact revision and body shown in its preview.
// Recheck both inside the single notebook transaction before replacement.
export function mountDrawingSources({ notebook, navigate, run, download }) {
  function render(container, session) {
    container.replaceChildren(
      ...session.doc.sources.map((source) =>
        Card({
          children: [
            Box({ tag: 'strong', text: source.name }),
            Box({ tag: 'span', text: source.tool ? '来源：' + source.tool : '本地内容' }),
            Toolbar({
              children: [
                Button({
                  text: '下载原始内容',
                  on: {
                    click: () =>
                      download(sourceBytes(source), source.name, 'application/octet-stream'),
                  },
                }),
                ...(source.noteId
                  ? [
                      Button({
                        text: '打开关联笔记',
                        on: {
                          click: () =>
                            run(async () => {
                              await session.flush();
                              await notebook.show(source.noteId);
                            }),
                        },
                      }),
                      Button({
                        text: '从笔记更新',
                        on: {
                          click: () => run(() => session.refreshSource(source)),
                        },
                      }),
                      Button({
                        text: '写回关联笔记…',
                        on: { click: () => run(() => prepareWriteback(session, source)) },
                      }),
                    ]
                  : source.route
                    ? [
                        Button({
                          text: '打开来源工具',
                          on: { click: () => navigate(source.route) },
                        }),
                      ]
                    : []),
              ],
            }),
          ],
        }),
      ),
    );
  }
  const syncValue = Textarea({
      id: 'graphic-sync-preview',
      attrs: { 'aria-label': '将写回的正文', readonly: true },
    }),
    syncStatus = Status(),
    syncDestination = Box({ tag: 'strong' }),
    syncCancel = Button({ text: '取消' });
  let syncTarget;
  const syncDialog = Dialog({
    id: 'graphic-sync',
    className: 'ui-flow-dialog',
    attrs: { 'aria-labelledby': 'graphic-sync-title' },
    children: [
      Box({ tag: 'h2', id: 'graphic-sync-title', text: '将关联内容写回笔记' }),
      syncDestination,
      Box({
        tag: 'p',
        text: '下面的内容将替换关联笔记正文，附件保留。替换前版本保存在历史版本中。',
      }),
      syncValue,
      syncStatus,
      Toolbar({
        children: [
          syncCancel,
          Button({
            text: '确认替换正文',
            variant: 'primary',
            on: {
              click: () =>
                run(async () => {
                  try {
                    const t = syncTarget;
                    if (!t) throw Error('请重新选择关联内容。');
                    await notebook.update(
                      t.note.id,
                      (n) => {
                        if (
                          n.revision !== t.note.revision ||
                          n.markdown !== t.note.markdown ||
                          n.title !== t.note.title
                        )
                          throw Error('目标笔记已变化，请重新预览后再写回。');
                        return { ...n, markdown: t.text, updated: new Date().toISOString() };
                      },
                      { checkpoint: true },
                    );
                    syncModal.close();
                  } catch (e) {
                    updateStatus(syncStatus, e.message, 'error');
                  }
                }),
            },
          }),
        ],
      }),
    ],
  });
  document.body.append(syncDialog);
  const syncModal = dialogController(syncDialog, {
    closeButton: syncCancel,
    initialFocus: syncCancel,
  });
  async function prepareWriteback(session, source) {
    await session.flush();
    const n = await notebook.read(source.noteId);
    if (!n) throw Error('关联笔记已删除。');
    const text = writebackText(session.doc, source, session.engine.get());
    syncTarget = { note: n, text };
    syncDestination.textContent =
      (session.noteId === n.id ? '当前笔记' : '另一篇笔记') + '「' + n.title + '」';
    syncValue.value = text;
    updateStatus(syncStatus, '');
    syncModal.open();
  }
  syncDialog.addEventListener('close', () => {
    syncTarget = null;
    syncValue.value = '';
  });
  return {
    render,
    destroy() {
      syncTarget = null;
      syncModal.destroy();
      syncDialog.remove();
    },
  };
}
