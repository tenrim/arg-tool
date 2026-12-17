import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { startBrowserTestSite } from './browser-test-site.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const site = await startBrowserTestSite();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const page = await browser.newPage();
  await page.route('**/save-test.html', (route) =>
    route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: '<!doctype html><html lang="zh-CN"><head><link rel="stylesheet" href="/ui/components.css"></head><body><main id="main"></main></body></html>',
    }),
  );
  await page.goto(site.base + '/save-test.html');
  const answers = await page.evaluate(async () => {
    const { mountNotebook } = await import('/notebook/page.js');
    const { createNotebookStore } = await import('/notebook/store.js');
    const { newNote } = await import('/notebook/model.js');
    const { mountGraphics } = await import('/graphics/page.js');
    const { newDrawing, putDrawing, drawingsIn } = await import('/graphics/model.js');
    const main = document.querySelector('main'),
      store = createNotebookStore();
    let note = newNote('原笔记');
    note.markdown = '正文保留';
    const docs = [];
    for (const kind of ['whiteboard', 'mindmap']) {
      for (const title of ['图一', '图二']) {
        const doc = newDrawing(kind, title);
        docs.push(doc);
        note = putDrawing(note, doc).note;
      }
    }
    await store.save(note);
    const notebook = mountNotebook(main, { navigate: async () => {}, current: () => ({}) });
    await notebook.focus(note.id);
    const title = document.querySelector('#notebook-title');
    notebook.panel.hidden = false;
    notebook.activate();
    const blocked = title.disabled;
    let releaseSave, entered;
    const graphics = mountGraphics(notebook.graphicsHost, {
      notebook: {
        ...notebook,
        update: async (...args) => {
          if (entered) {
            const ready = entered;
            entered = null;
            await new Promise((resolve) => {
              releaseSave = resolve;
              ready();
            });
          }
          return notebook.update(...args);
        },
      },
      navigate: async () => {},
      current: () => ({}),
    });
    const deadline = Date.now() + 15000;
    while (title.disabled && Date.now() < deadline)
      await new Promise((resolve) => setTimeout(resolve, 20));
    if (title.disabled) throw Error('笔记同步后标题仍不可编辑');
    title.value = '返回后编辑的标题';
    title.dispatchEvent(new Event('input', { bubbles: true }));
    await notebook.flush();
    const saved = await store.get(note.id);
    const drawingTitles = [];
    for (const kind of ['whiteboard', 'mindmap']) {
      const [first, second] = docs.filter((doc) => doc.kind === kind);
      await graphics.open(note.id, first.id);
      const input = document.getElementById(kind + '-title');
      const edit = (value) => {
        input.value = value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      };
      edit('第一次编辑');
      const saving = new Promise((resolve) => {
        entered = resolve;
      });
      const switching = graphics.open(note.id, second.id);
      await Promise.race([
        saving,
        new Promise((_, reject) => {
          AbortSignal.timeout(15000).addEventListener(
            'abort',
            () => reject(Error('未进入图稿保存事务')),
            { once: true },
          );
        }),
      ]);
      edit('保存期间的新编辑');
      releaseSave();
      await switching;
      drawingTitles.push(
        drawingsIn(await store.get(note.id)).find((row) => row.drawing.id === first.id).drawing
          .title,
      );
    }
    store.close();
    return { blocked, title: saved.title, markdown: saved.markdown, drawingTitles };
  });
  assert.equal(answers.blocked, true, '返回笔记等待刷新时标题受保护');
  assert.equal(answers.title, '返回后编辑的标题');
  assert.ok(answers.markdown.startsWith('正文保留'));
  assert.deepEqual(answers.drawingTitles, ['保存期间的新编辑', '保存期间的新编辑']);
  console.log('笔记标题同步、白板及脑图保存期间继续编辑并切换图稿通过（真实 IndexedDB）。');
} finally {
  await browser.close();
  await site.close();
}
