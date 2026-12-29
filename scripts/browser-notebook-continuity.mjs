import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { startBrowserTestSite } from './browser-test-site.mjs';
import { chooseNativeTask, chooseOperation, go } from './browser-navigation.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const site = await startBrowserTestSite();
const editor = '#notebook-editor .vditor-ir [contenteditable=true]';
const button = (host, name) => host.getByRole('button', { name, exact: true });
const file = (name, text) => ({
  name,
  mimeType: name.endsWith('.md') ? 'text/markdown' : 'application/json',
  buffer: Buffer.from(text),
});
let browser;

async function scenario(name, verify, group) {
  if (process.argv.includes('--import-conflicts') && group !== 'imports') return;
  if (process.argv.includes('--session-races') && group !== 'sessions') return;
  if (process.argv.includes('--source-preview') && group !== 'preview') return;
  if (process.argv.includes('--material-integrity') && group !== 'materials') return;
  if (process.argv.includes('--capture-files') && group !== 'files') return;
  if (process.argv.includes('--selection-refresh') && group !== 'selection') return;
  if (
    process.argv.includes('--selection-races') &&
    ![
      restoreDuringRefresh,
      reopenDockAfterRemoteEdit,
      editDuringDockRefresh,
      editDuringRemoval,
    ].includes(verify)
  )
    return;
  const context = await browser.newContext({
    viewport: { width: 1440, height: 960 },
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  const errors = [];
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    return url.origin === site.base || ['blob:', 'data:'].includes(url.protocol)
      ? route.continue()
      : route.abort();
  });
  context.on('page', (page) => page.on('pageerror', (e) => errors.push(e.message)));
  const visit = async (route = 'notebook') => {
    const page = await context.newPage();
    await page.goto(site.base + '/#' + route);
    await page.waitForFunction(() => document.documentElement.dataset.startupState === 'ready');
    return page;
  };
  try {
    await verify(visit, context);
    assert.deepEqual(errors, []);
    console.log('PASS', name);
  } finally {
    await context.close();
  }
}

const saved = (page, kind = 'notebook') =>
  page.waitForFunction(
    (kind) =>
      document.getElementById(kind + '-status')?.textContent ===
      (kind === 'notebook' ? '已保存到本机' : '已保存到笔记本'),
    kind,
  );
const activeId = (page) =>
  page.locator('#notebook-list [aria-pressed=true]').getAttribute('data-note-id');
const stored = (page) =>
  page.evaluate(async () => {
    const { createNotebookStore } = await import('/notebook/store.js');
    const { drawingsIn } = await import('/graphics/model.js');
    const store = createNotebookStore();
    try {
      return (await store.list()).map((note) => ({
        id: note.id,
        title: note.title,
        markdown: note.markdown,
        revision: note.revision,
        assets: note.assets.map((a) => ({
          name: a.name,
          bytes: a.bytes.length < 32 ? [...a.bytes] : undefined,
        })),
        drawings: drawingsIn(note).map(({ drawing }) => drawing),
      }));
    } finally {
      await store.close();
    }
  });
async function create(page, title, body) {
  await page.locator('#notebook-new').click();
  await page.locator('#notebook-title').fill(title);
  await page.locator(editor).fill(body);
  await saved(page);
  return activeId(page);
}
async function action(page, name) {
  await page.locator('#notebook-actions').click();
  await button(page.locator('#notebook-actions-dialog'), name).click();
}
async function download(page, name = '备份全部笔记') {
  const [item] = await Promise.all([page.waitForEvent('download'), action(page, name)]);
  return readFile(await item.path());
}
async function upload(page, files) {
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    action(page, '导入笔记 / 备份'),
  ]);
  await chooser.setFiles(files);
}
async function imported(page, title) {
  await page.waitForFunction(
    (title) =>
      document.querySelector('#notebook-title')?.value === title &&
      document.querySelector('#notebook-status')?.textContent.includes('已导入'),
    title,
  );
}

// Delay just one completion callback. The real IndexedDB transaction still
// commits, and the UI remains interactive while waiting for notification.
async function holdNoteTransaction(page, method, store = 'notes') {
  await page.evaluate(
    ({ method, store }) => {
      const original = IDBObjectStore.prototype[method];
      IDBObjectStore.prototype[method] = function (...args) {
        const request = original.apply(this, args);
        if (this.name === store) {
          IDBObjectStore.prototype[method] = original;
          const tx = this.transaction,
            notify = tx.oncomplete;
          tx.oncomplete = (event) => {
            window.finishTransaction = () => notify.call(tx, event);
          };
        }
        return request;
      };
    },
    { method, store },
  );
}

async function captureDuringLookup(visit) {
  const page = await visit();
  const id = await create(page, '保留原始标题', '原始正文');
  const before = await stored(page);
  await chooseOperation(page, 'To Base64');
  const task = page.locator('#ct-encoding');
  const openResult = async (value) => {
    await task.locator('.ct-input').fill(value);
    await task.locator('.ct-run').click();
    await task.locator('[data-notebook-result]:enabled').click();
    await page.locator('#notebook-capture-save:enabled').waitFor();
    assert.equal(await page.locator('#notebook-destination').inputValue(), id);
  };
  await openResult('第一次');
  await holdNoteTransaction(page, 'get');
  await page.locator('#notebook-capture-save').click();
  await page.waitForFunction(() => !!window.finishTransaction);
  await task.locator('.ct-input').evaluate((input) => {
    input.value = '已变化';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    window.finishTransaction();
  });
  await page
    .locator('#notebook-capture-status')
    .filter({ hasText: /失效|改变/ })
    .waitFor();
  assert.deepEqual(await stored(page), before);
  await page.keyboard.press('Escape');
  await openResult('abc');
  await page.locator('#notebook-entry-title').fill('用户自选记录名');
  await page.locator('#notebook-capture-save').click();
  await button(page.locator('#notebook-capture'), '查看笔记').click();
  await page.locator(editor).filter({ hasText: '用户自选记录名' }).waitFor();
  const [savedNote] = await stored(page);
  assert.equal(savedNote.title, '保留原始标题');
  assert.match(savedNote.markdown, /原始正文[\s\S]*用户自选记录名/);
  assert.deepEqual(savedNote.assets[0].bytes, [...Buffer.from('YWJj')]);
  if (process.env.NOTEBOOK_SESSION_SCREENSHOT)
    await page.screenshot({ path: process.env.NOTEBOOK_SESSION_SCREENSHOT });
}

async function reopenDockAfterRemoteEdit(visit) {
  const page = await visit('encoding');
  const toggle = page.locator('#notebook-launcher');
  await toggle.click();
  await page.locator('#notebook-title:enabled').fill('侧栏记下的线索');
  await page.locator(editor).fill('第一窗');
  await saved(page);
  await button(page, '关闭笔记本侧栏').click();
  const other = await visit();
  await saved(other);
  await other.locator('#notebook-title').fill('第二窗整理的线索');
  await other.locator(editor).fill('另一窗补全的材料');
  await saved(other);
  await toggle.click();
  await page.locator('#notebook-list strong').filter({ hasText: '第二窗整理的线索' }).waitFor({
    state: 'attached',
  });
  await saved(page);
  assert.equal(await page.locator('#notebook-title').inputValue(), '第二窗整理的线索');
  assert.match(await page.locator(editor).innerText(), /另一窗补全的材料/);
  await button(page, '打开完整笔记本页面').click();
  await page.locator('#notebook-actions').waitFor();
  await page.locator('#notebook-title').fill('完整页继续整理');
  await saved(page);
  const [note] = await stored(page);
  assert.equal(note.title, '完整页继续整理');
  assert.match(note.markdown, /另一窗补全的材料/);
}

async function reopenAfterRemoteDeletion(visit, docked, replacement, editDuringRead = false) {
  const page = await visit(docked ? 'encoding' : 'notebook');
  const toggle = page.locator('#notebook-launcher');
  const title = page.locator('#notebook-title');
  const name = '同名笔记';
  if (docked) await toggle.click();
  else await page.locator('#notebook-new').click();
  await page.locator('#notebook-title:enabled').fill(name);
  await page.locator(editor).fill('第一窗原稿');
  await saved(page);
  const originalId = await activeId(page);
  if (docked) await button(page, '关闭笔记本侧栏').click();
  else await go(page, 'home');

  const other = await visit();
  await saved(other);
  assert.equal(await activeId(other), originalId);
  await other.locator('#notebook-delete-note').click();
  await button(other.locator('#notebook-delete'), '确认删除').click();
  await other.locator('#notebook-status').filter({ hasText: '已移入回收站' }).waitFor();
  const replacementId = replacement ? await create(other, name, '另一窗重建的原文') : null;
  if (editDuringRead) await holdNoteTransaction(page, 'getAll', 'note-index');
  if (docked) await toggle.click();
  else await go(page, 'notebook');
  if (editDuringRead) {
    await page.waitForFunction(() => !!window.finishTransaction);
    await page.locator(editor).fill('本窗重新打开时补充的线索');
    await page.evaluate(() => window.finishTransaction());
    await button(page, '另存草稿副本').click();
    await page.locator('#notebook-status').filter({ hasText: '已将草稿另存为副本' }).waitFor();
    const rows = await stored(page);
    assert.equal(rows.length, 2);
    assert.match(rows.find((n) => n.id === replacementId).markdown, /另一窗重建的原文/);
    assert.match(rows.find((n) => n.id !== replacementId).markdown, /本窗重新打开时补充的线索/);
  } else {
    await page
      .locator('#notebook-list [data-note-id="' + originalId + '"]')
      .waitFor({ state: 'detached' });
    await page
      .locator('#notebook-status')
      .filter({ hasText: /已保存到本机|笔记保存在此浏览器中/ })
      .waitFor();
    assert.doesNotMatch(await page.locator('#notebook-editor').textContent(), /第一窗原稿/);
    if (!replacement && !docked) {
      assert.equal(await title.inputValue(), '');
      assert(await title.isDisabled());
      assert(await title.isHidden());
      assert(await button(page, '新建第一篇笔记').isVisible());
      assert.equal(await page.locator(editor).count(), 0);
      assert.deepEqual(await stored(page), []);
      await create(page, '新一篇', '空库恢复编辑');
    } else {
      const currentId = await activeId(page);
      assert.notEqual(currentId, originalId);
      if (replacement) assert.equal(currentId, replacementId);
      assert.equal(await title.inputValue(), replacement ? name : '未命名笔记');
      if (replacement) assert.match(await page.locator(editor).innerText(), /另一窗重建的原文/);
      await page.locator(editor).fill('接着记录新材料');
      await saved(page);
      const records = await stored(page);
      assert.equal(records.length, 1);
      assert.equal(records[0].id, currentId);
      assert.match(records[0].markdown, /接着记录新材料/);
    }
  }
  const trashed = await page.evaluate(async (id) => {
    const { createNotebookStore } = await import('/notebook/store.js');
    const store = createNotebookStore();
    try {
      return await store.get(id, { includeDeleted: true });
    } finally {
      await store.close();
    }
  }, originalId);
  assert(trashed.deletedAt);
  assert.match(trashed.markdown, /第一窗原稿/);
}

async function restoreDuringRefresh(visit) {
  const page = await visit('encoding');
  const toggle = page.locator('#notebook-launcher');
  const close = button(page, '关闭笔记本侧栏');
  await toggle.click();
  await page.locator('#notebook-title:enabled').fill('待恢复');
  await page.locator(editor).fill('参加恢复的正文');
  await saved(page);
  const id = await activeId(page);
  await close.click();
  const other = await visit();
  await saved(other);
  const remove = async () => {
    await other.locator('#notebook-delete-note').click();
    await button(other.locator('#notebook-delete'), '确认删除').click();
    await other.locator('#notebook-status').filter({ hasText: '已移入回收站' }).waitFor();
  };
  // The index is already empty. Restore the ID before its detail read.
  await remove();
  await holdNoteTransaction(page, 'getAll', 'note-index');
  await toggle.click();
  await page.waitForFunction(() => !!window.finishTransaction);
  await button(other.locator('#panel-notebook'), '回收站').click();
  await button(other.locator('#notebook-trash'), '恢复 待恢复').click();
  await other.locator('#notebook-trash').getByText('回收站为空').waitFor();
  await other.keyboard.press('Escape');
  await other.locator('#notebook-list [data-note-id="' + id + '"]').click();
  await other.locator('#notebook-title:enabled').fill('原笔记已恢复');
  await saved(other);
  await page.evaluate(() => {
    window.finishTransaction();
    delete window.finishTransaction;
  });
  await page.waitForFunction(
    () => document.querySelector('#notebook-title').value === '原笔记已恢复',
  );
  await saved(page);
  assert.equal(await activeId(page), id);
  assert.match(await page.locator(editor).innerText(), /参加恢复的正文/);
  await close.click();

  // The ID really is gone. A note created during that detail read takes
  // precedence over auto-creating another blank note in the dock.
  await remove();
  await holdNoteTransaction(page, 'get');
  await toggle.click();
  await page.waitForFunction(() => !!window.finishTransaction);
  const replacement = await create(other, '读完前才创建', '最新一篇');
  await page.evaluate(() => window.finishTransaction());
  await page.waitForFunction(
    () => document.querySelector('#notebook-title').value === '读完前才创建',
  );
  await saved(page);
  assert.equal(await activeId(page), replacement);
  assert.match(await page.locator(editor).innerText(), /最新一篇/);
  assert.deepEqual(
    (await stored(page)).map((n) => n.id),
    [replacement],
  );
}

async function captureAfterRemoteEdit(visit) {
  const page = await visit();
  const id = await create(page, '收录前', '第一窗的正文');
  await chooseOperation(page, 'To Base64');
  const task = page.locator('#ct-encoding');
  await task.locator('.ct-input').fill('abc');
  await task.locator('.ct-run').click();
  await task.locator('[data-notebook-result]:enabled').click();
  await page.locator('#notebook-capture-save:enabled').click();
  const open = button(page.locator('#notebook-capture'), '查看笔记');
  await open.waitFor();
  const other = await visit();
  await saved(other);
  assert.equal(await activeId(other), id);
  await other.locator('#notebook-title').fill('第二窗已经改名');
  await saved(other);
  await open.click();
  await page.locator(editor).filter({ hasText: 'YWJj' }).waitFor();
  assert.equal(await activeId(page), id);
  assert.equal(await page.locator('#notebook-title').inputValue(), '第二窗已经改名');
  await page.locator('#notebook-title').fill('第一窗继续编辑');
  await saved(page);
  const [latest] = await stored(page);
  assert.equal(latest.title, '第一窗继续编辑');
  assert.deepEqual(latest.assets[0].bytes, [...Buffer.from('YWJj')]);
}

async function attachmentRoundTrip(visit) {
  const page = await visit();
  await create(page, '附件留存', '线索原文');
  const files = [file('甲`1.txt', '原文甲\r\n'), file('乙`2.txt', '原文乙\n')];
  const [picker] = await Promise.all([page.waitForEvent('filechooser'), action(page, '添加附件')]);
  await picker.setFiles(files);
  await page.locator('#notebook-attachments .notebook-attachment').nth(1).waitFor();
  await saved(page);
  const [original] = await stored(page);
  assert.deepEqual(
    original.assets,
    files.map((f) => ({ name: f.name, bytes: [...f.buffer] })),
  );
  const md = await download(page, '导出 Markdown');
  await upload(page, file('换过名称.md', md));
  await imported(page, original.title);
  const copy = (await stored(page)).find((n) => n.id !== original.id);
  assert.equal(copy.markdown, original.markdown);
  assert.deepEqual(copy.assets, original.assets);
  assert.equal(await page.locator('#notebook-attachments .notebook-attachment').count(), 2);
  if (process.env.NOTEBOOK_MATERIALS_SCREENSHOT)
    await page.screenshot({ path: process.env.NOTEBOOK_MATERIALS_SCREENSHOT });
}

async function captureFileChanges(visit) {
  const page = await visit();
  const id = await create(page, '选定的笔记', '旧材料保留');
  await chooseNativeTask(page, 'native:file-batch');
  await page
    .locator('#panel-file-batch input[type=file]')
    .first()
    .setInputFiles([file('one.txt', 'Zm9v'), file('two.txt', 'YmFy')]);
  await page.selectOption('#file-batch-operation', 'base64-decode');
  await page.locator('#file-batch-run').click();
  await page.locator('#file-batch-status').filter({ hasText: '成功 2 / 2' }).waitFor();
  const states = [];
  for (const [target, list, submit, status, preview] of [
    [
      'graphics',
      '#graphic-result-file',
      '#graphic-start',
      '#graphic-picker-status',
      '.graphic-capture-preview',
    ],
    [
      'notebook',
      '#notebook-result-file',
      '#notebook-capture-save',
      '#notebook-capture-status',
      '.notebook-capture-preview',
    ],
  ]) {
    await page.locator('#file-batch-record-' + target).click();
    await page.locator(submit + ':enabled').waitFor();
    assert.equal(await page.locator(preview).textContent(), 'foo');
    await page.evaluate(() => {
      // The file remains intact. Fail just the first attempt to read the second result.
      const read = File.prototype.arrayBuffer;
      File.prototype.arrayBuffer = async function () {
        if (this.name !== 'two.txt.decoded.bin') return read.call(this);
        delete File.prototype.arrayBuffer;
        throw new DOMException('本次文件读取失败', 'NotReadableError');
      };
    });
    await page.selectOption(list, '1');
    await page.locator(status).filter({ hasText: '本次文件读取失败' }).waitFor();
    assert(await page.locator(submit).isDisabled());
    const stalePreview = await page.locator(preview).textContent();
    await page.selectOption(list, '0');
    await page.locator(submit + ':enabled').waitFor();
    const staleError = await page.locator(status).textContent();
    await page.selectOption(list, '1');
    await page.locator(submit + ':enabled').waitFor();
    assert.equal(await page.locator(preview).textContent(), 'bar');
    states.push({ target, stalePreview, staleError });
    if (target === 'graphics') await page.keyboard.press('Escape');
  }
  await holdNoteTransaction(page, 'get');
  await page.locator('#notebook-capture-save').click();
  await page.waitForFunction(() => !!window.finishTransaction);
  const editableDuringSave = await page
    .locator('#notebook-capture input:enabled,#notebook-capture select:enabled')
    .evaluateAll((fields) => fields.map((f) => f.id));
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.finishTransaction());
  await page.locator('#file-batch-record-notebook').click();
  await page.locator('#notebook-capture-save:enabled').waitFor();
  assert.equal(await page.locator('#notebook-destination').inputValue(), id);
  await page.selectOption('#notebook-result-file', '1');
  await page.locator('#notebook-capture-save:enabled').click();
  await button(page.locator('#notebook-capture'), '查看笔记').waitFor();
  const [saved] = await stored(page);
  assert.deepEqual(saved.assets, [{ name: 'two.txt.decoded.bin', bytes: [...Buffer.from('bar')] }]);
  assert.deepEqual(
    { states, editableDuringSave },
    {
      states: ['graphics', 'notebook'].map((target) => ({
        target,
        stalePreview: '',
        staleError: '',
      })),
      editableDuringSave: [],
    },
  );
}

async function deletedCaptureDestination(visit) {
  const page = await visit();
  await create(page, '已收录的材料', '原文');
  await chooseOperation(page, 'To Base64');
  const task = page.locator('#ct-encoding');
  await task.locator('.ct-input').fill('abc');
  await task.locator('.ct-run').click();
  await task.locator('[data-notebook-result]:enabled').click();
  await page.locator('#notebook-capture-save:enabled').click();
  const view = button(page.locator('#notebook-capture'), '查看笔记');
  await view.waitFor();
  const other = await visit();
  await saved(other);
  await other.locator('#notebook-delete-note').click();
  await button(other.locator('#notebook-delete'), '确认删除').click();
  await other.locator('#notebook-status').filter({ hasText: '已移入回收站' }).waitFor();
  await view.click();
  await page.locator('#notebook-capture-status').filter({ hasText: '已被删除' }).waitFor();
  assert.deepEqual(await stored(page), []);
  await page.keyboard.press('Escape');
  await task.locator('[data-notebook-result]:enabled').click();
  await page.locator('#notebook-capture-save:enabled').waitFor();
  assert.equal(
    await page
      .locator('#notebook-destination')
      .evaluate((select) => select.selectedOptions[0]?.text),
    '新建笔记',
  );
  await page.keyboard.press('Escape');
  assert.deepEqual(await stored(page), []);
}

async function editDuringDockRefresh(visit) {
  const page = await visit('encoding');
  const toggle = page.locator('#notebook-launcher');
  await toggle.click();
  await page.locator('#notebook-title:enabled').fill('原笔记');
  await page.locator(editor).fill('最初正文');
  await saved(page);
  await button(page, '关闭笔记本侧栏').click();
  const other = await visit();
  await saved(other);
  await other.locator(editor).fill('第二窗已经提交');
  await saved(other);
  await holdNoteTransaction(page, 'get');
  await toggle.click();
  await page.waitForFunction(() => !!window.finishTransaction);
  await page.locator(editor).fill('本窗在读取时补充');
  await page.evaluate(() => window.finishTransaction());
  await button(page, '另存草稿副本').click();
  await page.locator('#notebook-status').filter({ hasText: '已将草稿另存为副本' }).waitFor();
  const records = await stored(page);
  assert.equal(records.length, 2);
  assert.match(records.find((n) => n.title === '原笔记').markdown, /第二窗已经提交/);
  assert.match(records.find((n) => n.title === '原笔记（副本）').markdown, /本窗在读取时补充/);
}

async function drawingTitleAndPreview(visit) {
  const page = await visit();
  await chooseOperation(page, 'From Base64');
  const task = page.locator('#ct-encoding'),
    head = 'a'.repeat(499),
    middle = head + '🎯' + 'b'.repeat(2498),
    source = middle + '🕵️‍♀️完整原文';
  await task.locator('.ct-input').fill(Buffer.from(source).toString('base64'));
  await task.locator('.ct-run').click();
  await task.locator('[data-notebook-result]:enabled').click();
  await page.locator('#notebook-capture-save:enabled').waitFor();
  assert.equal(
    await page.locator('.notebook-capture-preview').textContent(),
    head + '\n…（保存完整内容）',
  );
  await page.keyboard.press('Escape');
  await task.locator('[data-graphics-result]:enabled').click();
  await page.locator('#graphic-start:enabled').waitFor();
  assert.equal(await page.locator('.graphic-capture-preview').textContent(), head);
  await page.locator('#graphic-kind').selectOption('mindmap');
  const title = "A$&B$$C$'D";
  await page.locator('#graphic-name').fill(title);
  await page.locator('#graphic-start').click();
  await page.locator('#mindmap-editor me-root me-tpc').waitFor();
  await saved(page, 'mindmap');
  const [note] = await stored(page),
    [drawing] = note.drawings;
  assert.equal(drawing.title, title);
  assert(note.markdown.includes('![' + title + '](notebook-asset:' + drawing.previewId + ')'));
  assert.equal(drawing.scene.nodeData.children[0].topic, middle);
  assert.deepEqual(Buffer.from(drawing.sources[0].base64, 'base64'), Buffer.from(source));
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    button(page.locator('#panel-mindmap'), '导入图稿').click(),
  ]);
  const prefix = 'N'.repeat(119),
    name = prefix + '🕵️‍♀️线索.md';
  await chooser.setFiles(file(name, '# 记录\n\n内容'));
  await page.locator('#graphic-start:enabled').waitFor();
  assert.equal(await page.locator('#graphic-name').inputValue(), prefix);
  await page.locator('#graphic-start').click();
  await page.locator('#mindmap-sources').getByText(name, { exact: true }).waitFor();
  await button(page.locator('#panel-mindmap'), '返回笔记').click();
  await page.locator('#notebook-actions').waitFor();
  const [latest] = await stored(page);
  assert.equal(latest.id, note.id);
  assert.equal(latest.drawings.find((d) => d.title === prefix).sources[0].name, name);
}

async function editDuringRemoval(visit) {
  const page = await visit();
  const id = await create(page, '回收站留存', '移除前的正文');
  await page.locator('#notebook-delete-note').click();
  await holdNoteTransaction(page, 'put');
  await button(page.locator('#notebook-delete'), '确认删除').click();
  await page.waitForFunction(() => !!window.finishTransaction);
  await page.keyboard.press('Escape');
  await page.locator(editor).fill('等待删除期间的最后一笔');
  await page.evaluate(() => window.finishTransaction());
  await button(page, '另存草稿副本').click();
  await page.locator('#notebook-status').filter({ hasText: '已将草稿另存为副本' }).waitFor();
  const records = await stored(page);
  assert.equal(records.length, 1);
  assert.notEqual(records[0].id, id);
  assert.match(records[0].markdown, /等待删除期间的最后一笔/);
  const deleted = await page.evaluate(async (id) => {
    const { createNotebookStore } = await import('/notebook/store.js');
    const store = createNotebookStore();
    try {
      return await store.get(id, { includeDeleted: true });
    } finally {
      await store.close();
    }
  }, id);
  assert(deleted.deletedAt);
  assert.match(deleted.markdown, /移除前的正文/);
}

async function detachDuringSave(visit) {
  const page = await visit();
  const id = await create(page, '离开前', '起始正文');
  await holdNoteTransaction(page, 'put');
  await page.locator('#notebook-title').fill('第一次保存');
  await page.waitForFunction(() => !!window.finishTransaction);
  await page.locator('#notebook-title').fill('离开前最后的标题');
  await page.locator(editor).fill('离开前最后一笔');
  await page.locator('#panel-notebook').evaluate((panel) => panel.remove());
  await page.locator('#notebook-capture').waitFor({ state: 'detached' });
  await page.evaluate(() => window.finishTransaction());
  await page.waitForFunction(async (id) => {
    const { createNotebookStore } = await import('/notebook/store.js');
    const store = createNotebookStore();
    try {
      return (await store.get(id)).title === '离开前最后的标题';
    } finally {
      await store.close();
    }
  }, id);
  await page.reload();
  await saved(page);
  assert.equal(await page.locator('#notebook-title').inputValue(), '离开前最后的标题');
  assert.match(await page.locator(editor).innerText(), /离开前最后一笔/);
}

async function pendingStorage(visit, context) {
  await context.addInitScript(() => {
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (...args) {
      const req = open.apply(this, args);
      if (args[0] === 'mist-notebook-v1') {
        req.addEventListener(
          'success',
          (event) => {
            event.stopImmediatePropagation();
            window.finishNotebookRead = () => req.dispatchEvent(new Event('success'));
          },
          { capture: true, once: true },
        );
      }
      return req;
    };
  });
  const page = await visit('home');
  await page.evaluate(() => {
    location.hash = 'notebook';
  });
  await page.waitForFunction(() => !!window.finishNotebookRead);
  const panel = page.locator('#panel-notebook');
  await panel.waitFor();
  for (const name of ['批量管理', '历史版本', '新建第一篇笔记'])
    assert.equal(await button(panel, name).isVisible(), false, name);
  await page.evaluate(() => window.finishNotebookRead());
  await button(panel, '新建第一篇笔记').waitFor();
  assert.equal(await button(panel, '批量管理').isVisible(), false);
  assert.equal(await button(panel, '回收站').isVisible(), true);
}

async function storageUnavailable(visit, context) {
  await context.addInitScript(() =>
    Object.defineProperty(globalThis, 'indexedDB', {
      get() {
        throw new DOMException('denied', 'SecurityError');
      },
    }),
  );
  const page = await visit('home');
  await page.evaluate(() => {
    location.hash = 'notebook';
  });
  await page.locator('#notebook-status').filter({ hasText: '禁止访问本机笔记存储' }).waitFor();
  await page.evaluate(() => {
    location.hash = 'home';
  });
  await page.locator('#panel-home').waitFor();
}

async function latestAndDraft(visit) {
  const a = await visit(),
    id = await create(a, '两窗', '第一版');
  const b = await visit();
  await b.locator(editor).fill('第二版新内容，原来没有');
  await saved(b);
  const bytes = Buffer.from([0, 1, 255, 89]);
  await b.locator('#notebook-file').setInputFiles({
    name: '第二版附件.bin',
    mimeType: 'application/octet-stream',
    buffer: bytes,
  });
  await b.locator('#notebook-attachments .notebook-attachment').waitFor();
  await saved(b);
  const latest = await download(a);
  assert.deepEqual(JSON.parse(latest), JSON.parse(await download(b)));
  const [record] = JSON.parse(latest).notes;
  assert.equal(record.id, id);
  assert.match(record.markdown, /第二版新内容/);
  assert.deepEqual(Buffer.from(record.assets[0].base64, 'base64'), bytes);
  await a.locator(editor).fill('第一窗口冲突内容');
  await a.locator('#notebook-status').filter({ hasText: '其他窗口' }).waitFor();
  const conflict = JSON.parse(await download(a)).notes;
  assert.equal(conflict.length, 2);
  assert.deepEqual(
    conflict.find((n) => n.id === id),
    record,
  );
  const draft = conflict.find((n) => n.id !== id);
  assert.match(draft.title, /本窗口草稿/);
  assert.match(draft.markdown, /第一窗口冲突内容/);
  assert.match(await a.locator('#notebook-status').textContent(), /未保存/);
  await upload(b, file('恢复.json', latest));
  await imported(b, '两窗（导入）');
  const restored = (await stored(b)).find((n) => n.id !== id);
  assert.equal(restored.markdown, record.markdown);
  assert.deepEqual(restored.assets[0].bytes, [...bytes]);
  const dialog = a.locator('#notebook-manage');
  for (const name of ['整理笔记', '附件与图稿', '历史版本', '笔记关联', '批量管理']) {
    await button(a, name).click();
    await dialog.getByText(/其他窗口/).waitFor();
    assert.doesNotMatch(await dialog.innerText(), /正在读取/);
    await button(dialog, '关闭').click();
  }
  await button(a, '另存草稿副本').click();
  await a.locator('#notebook-status').filter({ hasText: '已将草稿另存为副本' }).waitFor();
  const notes = await stored(a),
    copyId = await activeId(a),
    copy = notes.find((n) => n.id === copyId);
  assert.equal(notes.length, 3);
  assert.equal(copy.title, '两窗（副本）');
  assert.equal(copy.markdown, draft.markdown);
  assert.equal(notes.find((n) => n.id === id).markdown, record.markdown);
  assert.deepEqual(notes.find((n) => n.id === id).assets[0].bytes, [...bytes]);
}

async function invisibleText(visit) {
  const page = await visit();
  const clue = 'A\u200bB\u200bC\u200cD\u200dE\ufeffF\u2060G\u00a0H\u2062\u2063\u2007I';
  await create(page, '隐藏字符', clue);
  assert.equal((await stored(page))[0].markdown.trimEnd(), clue.trimEnd());
  await page.reload();
  await page.locator(editor).focus();
  await page.keyboard.press('Control+End');
  await page.keyboard.insertText('继续输入');
  await saved(page);
  assert.equal((await stored(page))[0].markdown.trimEnd(), clue + '继续输入');
  const markdown = '  缩进  \r\n\r\n' + clue + '\r\n\r\n\r\n~~~text\r\n代码  \r\n~~~\r\n';
  await upload(page, file('原始线索.md', markdown));
  await imported(page, '原始线索');
  await page.locator('#notebook-title').fill('仅修改标题');
  await saved(page);
  assert.equal((await stored(page)).find((n) => n.title === '仅修改标题').markdown, markdown);
  for (const name of ['完整备份当前笔记', '备份全部笔记']) {
    assert.equal(
      JSON.parse(await download(page, name)).notes.find((n) => n.title === '仅修改标题').markdown,
      markdown,
    );
  }
}

async function holdFileRead(page, name) {
  // Delay exactly one real File read, without changing its contents.
  await page.evaluate((name) => {
    const readBytes = File.prototype.arrayBuffer;
    File.prototype.arrayBuffer = async function () {
      if (this.name !== name) return readBytes.call(this);
      delete File.prototype.arrayBuffer;
      const data = await readBytes.call(this);
      return new Promise((resolve) => {
        window.releaseImport = () => resolve(data);
      });
    };
  }, name);
}

async function importRace(visit) {
  const page = await visit(),
    id = await create(page, '笔记甲', '甲第一版');
  await holdFileRead(page, '备份.json');
  const now = new Date().toISOString();
  await upload(
    page,
    file(
      '备份.json',
      JSON.stringify({
        format: 'mist-notebook',
        version: 1,
        notes: [
          {
            id: 'another',
            title: '笔记乙',
            markdown: '乙第一版',
            revision: 1,
            created: now,
            updated: now,
            assets: [],
          },
        ],
      }),
    ),
  );
  await page.waitForFunction(() => !!window.releaseImport);
  await page.locator(editor).fill('甲在导入期间的最后输入');
  await page.evaluate(() => window.releaseImport());
  await imported(page, '笔记乙（导入）');
  const notes = await stored(page);
  assert.match(notes.find((n) => n.id === id).markdown, /甲在导入期间的最后输入/);
  assert.equal(notes.find((n) => n.id !== id).markdown, '乙第一版');
}

async function importConflict(visit, committed) {
  const a = await visit(),
    id = await create(a, '原稿', '起点'),
    b = await visit(),
    incoming = file('外部笔记.md', '外部原文');
  await saved(b);
  if (!committed) await holdFileRead(a, incoming.name);
  else
    // Pause only the notification for the list refresh, after the actual write.
    await a.evaluate(() => {
      const getAll = IDBObjectStore.prototype.getAll;
      IDBObjectStore.prototype.getAll = function (...args) {
        const request = getAll.apply(this, args);
        if (this.name === 'note-index') {
          IDBObjectStore.prototype.getAll = getAll;
          const tx = this.transaction,
            notify = tx.oncomplete;
          tx.oncomplete = (event) => {
            window.releaseImport = () => notify.call(tx, event);
          };
        }
        return request;
      };
    });
  await upload(a, incoming);
  await a.waitForFunction(() => !!window.releaseImport);
  const importedNotes = (records) => records.filter((n) => n.markdown === '外部原文');
  assert.equal(importedNotes(await stored(b)).length, Number(committed));
  await b.locator(editor).fill('另一窗先保存');
  await saved(b);
  assert.equal(await activeId(a), id);
  assert.match((await stored(a)).find((n) => n.id === id).markdown, /另一窗先保存/);
  await a.locator(editor).fill('本窗最后输入');
  await a.evaluate(() => window.releaseImport());
  const status = a.locator('#notebook-status');
  await status
    .filter({ hasText: committed ? /已导入 1 篇笔记.*无需重复导入/ : /尚未导入/ })
    .waitFor();
  assert.match(await status.textContent(), /其他窗口/);
  assert.equal(await activeId(a), id);
  assert.match(await a.locator(editor).innerText(), /本窗最后输入/);
  await button(a.locator('#panel-notebook'), '重试').click();
  await button(a, '另存草稿副本').click();
  await status.filter({ hasText: '已将草稿另存为副本' }).waitFor();
  const records = await stored(b);
  assert.equal(records.length, 2 + Number(committed));
  assert.equal(importedNotes(records).length, Number(committed));
  assert.match(records.find((n) => n.id === id).markdown, /另一窗先保存/);
  const copy = await activeId(a);
  assert.match(records.find((n) => n.id === copy).markdown, /本窗最后输入/);
  // Deliberately selecting the very same file still creates a fresh copy.
  await upload(a, incoming);
  await imported(a, '外部笔记');
  assert.equal(importedNotes(await stored(b)).length, 1 + Number(committed));
}

async function noResurrection(visit) {
  const a = await visit();
  await upload(a, file('彻底删除.md', '原始文字'));
  await imported(a, '彻底删除');
  assert((await stored(a))[0].revision > 0);
  const b = await visit();
  await b.locator(editor).waitFor();
  await b.locator('#notebook-delete-note').click();
  await button(b.locator('#notebook-delete'), '确认删除').click();
  await button(b.locator('#panel-notebook'), '回收站').click();
  await b.locator('#notebook-trash [aria-label^=彻底删除]').click();
  await button(b.locator('#notebook-purge'), '彻底删除').click();
  await b.locator('#notebook-trash').getByText('回收站为空').waitFor();
  await action(a, '备份全部笔记');
  await a.locator('#notebook-status').filter({ hasText: '没有可备份的笔记' }).waitFor();
  await a.locator(editor).fill('已彻底删除后的首次编辑');
  await a.locator('#notebook-status').filter({ hasText: '其他窗口' }).waitFor();
  assert.deepEqual(await stored(b), []);
}

async function splitRestore(visit) {
  const page = await visit();
  const result = await page.evaluate(async () => {
    const { createNotebookStore } = await import('/notebook/store.js');
    const { newNote, newId, exportBackup } = await import('/notebook/model.js');
    const a = newNote('甲'),
      b = newNote('乙');
    a.markdown = '[关联乙](notebook-note:' + b.id + ')';
    b.markdown = '[关联甲](notebook-note:' + a.id + ')';
    b.history = [{ ...b }];
    const batch = { id: newId(), parts: [[a.id], [b.id]] };
    const first = exportBackup([a], { ...batch, index: 0 }),
      second = exportBackup([b], { ...batch, index: 1 });
    const store = createNotebookStore();
    try {
      await store.importCopies([a, b]);
      const [y] = await store.importBackup(second);
      await store.close();
      let duplicate;
      try {
        await store.importBackup(second);
      } catch (error) {
        duplicate = error.message;
      }
      const [x] = await store.importBackup(first);
      const next = await store.importBackup([first, second]);
      const legacy = await store.importBackup([exportBackup([a]), exportBackup([b])]);
      const read = async (records) => Promise.all(records.map((n) => store.get(n.id)));
      return {
        duplicate,
        original: await read([a, b]),
        reverse: await read([x, y]),
        next: await read(next),
        legacy: await read(legacy),
      };
    } finally {
      await store.close();
    }
  });
  assert.match(result.duplicate, /已导入/);
  const ids = new Set();
  for (const [a, b] of [result.original, result.reverse, result.next, result.legacy]) {
    assert.equal(a.markdown, '[关联乙](notebook-note:' + b.id + ')');
    assert.equal(b.markdown, '[关联甲](notebook-note:' + a.id + ')');
    assert.equal(b.history[0].markdown, b.markdown);
    ids.add(a.id);
    ids.add(b.id);
  }
  assert.equal(ids.size, 8);
}

async function linkedDrawing(visit, kind) {
  const page = await visit();
  const isBoard = kind === 'whiteboard',
    title = '原件',
    copyTitle = title + '（副本）';
  const original = await create(page, title, '只应该写回副本');
  const source = page.locator('#' + kind + '-sources');
  const panel = page.locator('#panel-' + kind);
  const back = async () => {
    await button(panel, '返回笔记').click();
    await page.locator(editor).waitFor();
    await saved(page);
  };
  const open = async () => {
    await page.locator('#notebook-drawings [data-notebook-drawing]').first().click();
    await button(source, '写回关联笔记…').waitFor();
    await saved(page, kind);
  };
  await action(page, isBoard ? '正文加入线索白板' : '正文加入思维导图');
  await page.locator('#graphic-start:enabled').click();
  await button(source, '写回关联笔记…').waitFor();
  await saved(page, kind);
  const dialog = page.locator('#graphic-sync');
  if (isBoard) {
    const before = (await stored(page))[0].drawings[0];
    assert.equal(before.sources[0].id, before.scene.elements.find((e) => e.type === 'text').id);
    await button(source, '写回关联笔记…').click();
    await dialog.waitFor();
    assert.equal(
      (await page.locator('#graphic-sync-preview').inputValue()).trim(),
      '只应该写回副本',
    );
    await button(dialog, '取消').click();
    for (let i = 0; i < 2; i++) {
      const revision = (await stored(page))[0].revision;
      await button(source, '从笔记更新').click();
      await page.waitForFunction(
        async ([id, revision]) => {
          const { createNotebookStore } = await import('/notebook/store.js');
          const s = createNotebookStore();
          try {
            return (await s.get(id)).revision > revision;
          } finally {
            await s.close();
          }
        },
        [original, revision],
      );
      await saved(page, kind);
    }
    const after = (await stored(page))[0].drawings[0];
    assert.equal(after.sources[0].id, before.sources[0].id);
    assert.equal(after.scene.elements.filter((e) => e.type === 'text' && !e.isDeleted).length, 1);
    assert.equal(
      after.scene.elements.find((e) => e.type === 'text' && !e.isDeleted).id,
      before.sources[0].id,
    );
  }
  await back();
  const md = await download(page, '导出 Markdown');
  await page.locator(editor).focus();
  await page.keyboard.press('Control+Home');
  await page.keyboard.insertText('原件稍后补充的线索。');
  await saved(page);
  const initial = (await stored(page))[0];
  assert(initial.markdown.includes('原件稍后补充的线索'));
  const manager = page.locator('#notebook-manage');
  await button(page.locator('#panel-notebook'), '整理笔记').click();
  await button(manager, '复制笔记').click();
  await manager.getByText('已创建包含正文和全部附件的副本。').waitFor();
  await button(manager, '关闭').click();
  await page.locator('#notebook-list [data-note-id]').filter({ hasText: copyTitle }).click();
  await page.waitForFunction(
    (title) => document.querySelector('#notebook-title')?.value === title,
    copyTitle,
  );
  const copy = await activeId(page);
  assert.notEqual(copy, original);
  await open();
  await button(source, '写回关联笔记…').click();
  await dialog.waitFor();
  assert((await dialog.innerText()).includes('当前笔记「' + copyTitle + '」'));
  const projected = await page.locator('#graphic-sync-preview').inputValue();
  assert(projected.includes('只应该写回副本'));
  await button(dialog, '确认替换正文').click();
  await dialog.waitFor({ state: 'hidden' });
  await back();
  const records = await stored(page);
  assert.deepEqual(
    records.find((n) => n.id === original),
    initial,
  );
  assert.equal(records.find((n) => n.id === copy).markdown, projected);
  const written = await download(page, '导出 Markdown');
  for (const [name, bytes, restoredTitle] of [
    ['可移植图稿', md, title],
    ['写回后导出的图稿', written, copyTitle],
  ]) {
    const png = bytes.toString().match(/!\[.*\]\((data:image\/png;base64,[^\s)]+)\)/)?.[1];
    assert(png);
    assert(
      await page.evaluate(async (url) => {
        const image = new Image();
        image.src = url;
        await image.decode();
        return image.naturalWidth > 0 && image.naturalHeight > 0;
      }, png),
    );
    await upload(page, file(name + '.md', bytes));
    await imported(page, restoredTitle);
    const importedId = await activeId(page);
    assert(![original, copy].includes(importedId));
    const restored = (await stored(page)).find((n) => n.id === importedId);
    assert.equal(restored.title, restoredTitle);
    assert.equal(restored.assets.length, 2);
    assert.equal(restored.drawings[0].sources[0].noteId, importedId);
    await open();
    await button(source, '写回关联笔记…').click();
    await dialog.waitFor();
    assert((await dialog.innerText()).includes('当前笔记「' + restoredTitle + '」'));
    await button(dialog, '取消').click();
    await back();
  }
  const currentId = await activeId(page),
    activeCanvas = panel.locator('.graphic-engine-session:not([hidden])'),
    deletedCanvas = await activeCanvas.elementHandle();
  await button(page, '附件与图稿').click();
  await button(manager, '删除整张图稿').click();
  await manager.getByText('没有附件或图稿').waitFor();
  await button(manager, '关闭').click();
  await page.locator('#notebook-drawings [data-notebook-drawing]').waitFor({ state: 'detached' });
  await page.locator('[data-notebook-view-link="' + kind + '"]').click();
  await panel.waitFor();
  assert.equal(await panel.locator('#' + kind + '-title').isVisible(), false);
  assert.equal(await button(panel, '导出图稿').isDisabled(), true);
  // Other drawings in this scenario retain their independent undo sessions.
  assert.equal(await deletedCanvas.evaluate((canvas) => canvas.isConnected), false);
  assert.equal(await activeCanvas.count(), 0);
  assert.match(await panel.innerText(), /当前笔记尚未打开/);
  assert.deepEqual((await stored(page)).find((n) => n.id === currentId).drawings, []);
}

async function rejectedDrawingSource(visit) {
  const page = await visit(),
    text = '任意没有 Markdown 分节的原始采访笔记。'.repeat(546);
  await upload(page, file('采访原文.md', text));
  await imported(page, '采访原文');
  const before = await stored(page);
  assert.equal(before[0].markdown, text);
  for (const [label, limit] of [
    ['正文加入线索白板', '3,000'],
    ['正文加入思维导图', '10,000'],
  ]) {
    await action(page, label);
    await page.locator('#graphic-start:enabled').click();
    await page.locator('#graphic-picker-status').filter({ hasText: limit }).waitFor();
    await button(page.locator('#graphic-picker'), '取消').click();
    assert.deepEqual(await stored(page), before);
  }
  await page.reload();
  await page.locator(editor).waitFor();
  assert.deepEqual(await stored(page), before);
}

async function isolatedNotebook(visit) {
  const page = await visit('home');
  await page.route('**/editor-check.html', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!DOCTYPE html><html lang="zh-CN"><head><link rel="stylesheet" href="ui/components.css"></head><body><main id="main"></main></body></html>',
    }),
  );
  await page.goto(site.base + '/editor-check.html');
  return page;
}

async function detachDrawing(visit) {
  const page = await isolatedNotebook(visit);
  const results = await page.evaluate(async () => {
    const { mountNotebook } = await import('/notebook/page.js');
    const { mountGraphics } = await import('/graphics/page.js');
    const results = [];
    for (const step of ['update', 'focus']) {
      const routes = [];
      const options = { current: () => ({}), navigate: (route) => routes.push(route) };
      const notebook = mountNotebook(document.querySelector('main'), options);
      const graphics = mountGraphics(notebook.graphicsHost, {
        ...options,
        notebook: {
          ...notebook,
          [step](...args) {
            // Disconnect during the real transaction or selection, before it resolves.
            const pending = notebook[step](...args);
            notebook.panel.remove();
            return pending;
          },
        },
      });
      // Observe the returned promise too. An error handler on a detached dialog
      // must not hide a failure in the original creation request.
      await graphics.create('mindmap', null);
      results.push({ step, routes, detached: !document.querySelector('#graphic-picker') });
    }
    return results;
  });
  assert.deepEqual(results, [
    { step: 'update', routes: [], detached: true },
    { step: 'focus', routes: [], detached: true },
  ]);
  const notes = await stored(page);
  assert.equal(notes.length, 1);
  assert.equal(notes[0].drawings.length, 1);
  assert.equal(notes[0].drawings[0].kind, 'mindmap');
}

async function refreshTitle(visit) {
  const page = await isolatedNotebook(visit);
  const blocked = await page.evaluate(async () => {
    const { mountNotebook } = await import('/notebook/page.js');
    const { createNotebookStore } = await import('/notebook/store.js');
    const { newNote } = await import('/notebook/model.js');
    const store = createNotebookStore();
    const note = await store.save({ ...newNote('开始标题'), markdown: '保留正文' });
    await store.close();
    const notebook = mountNotebook(document.querySelector('main'), {
      navigate: async () => {},
      current: () => ({}),
    });
    await notebook.focus(note.id);
    notebook.panel.hidden = false;
    notebook.activate();
    return document.getElementById('notebook-title').disabled;
  });
  assert.equal(blocked, true);
  await page.waitForFunction(
    () =>
      !document.querySelector('#notebook-title').disabled ||
      document.querySelector('#notebook-status').dataset.state === 'error',
  );
  assert.equal(
    await page.locator('#notebook-title').isDisabled(),
    false,
    await page.locator('#notebook-status').textContent(),
  );
  await page.locator('#notebook-title').fill('等显示稳定后再输入');
  await saved(page);
  const [note] = await stored(page);
  assert.equal(note.title, '等显示稳定后再输入');
  assert.equal(note.markdown, '保留正文');
}

async function sourcePreview(visit) {
  const page = await visit('home');
  const input = '变化量☔'.repeat(256) + '测试';
  const source = Buffer.from(input).toString('base64');
  const preview = source.slice(0, 3000);
  assert.equal(source.length, 4104);
  await chooseOperation(page, 'To Base64');
  const task = page.locator('#ct-encoding');
  await task.locator('.ct-input').fill(input);
  await task.locator('.ct-run').click();
  await task.locator('[data-graphics-result]:enabled').click();
  await page.locator('#graphic-start:enabled').waitFor();
  await page.locator('#graphic-kind').selectOption('mindmap');
  await page.locator('#graphic-name').fill('来源链路图');
  await page.locator('#graphic-start').click();

  const panel = page.locator('#panel-mindmap'),
    node = panel.locator('me-parent me-tpc:visible').first(),
    dialog = page.locator('#graphic-export');
  const readDownload = async (host, name) => {
    const [item] = await Promise.all([page.waitForEvent('download'), button(host, name).click()]);
    return readFile(await item.path());
  };
  const layout = async (expected) => {
    await saved(page, 'mindmap');
    const text = node.locator(':scope > .text');
    assert.equal(await text.textContent(), expected);
    const sizes = await text.evaluate((span) => {
      const range = document.createRange();
      range.selectNodeContents(span);
      const box = span.parentElement;
      return {
        lines: range.getClientRects().length,
        width: box.clientWidth,
        scroll: box.scrollWidth,
        overflow: document.documentElement.scrollWidth - innerWidth,
      };
    });
    assert(
      sizes.lines > 2 && sizes.width > 0 && sizes.scroll <= sizes.width,
      JSON.stringify(sizes),
    );
    assert(sizes.overflow <= 0);
    return sizes.lines;
  };
  const exportFile = async (format, transparent = false) => {
    await button(panel, '导出设置').click();
    await dialog.locator('#graphic-export-format').selectOption(format);
    if (transparent) await dialog.locator('#graphic-export-background').selectOption('transparent');
    const result = await readDownload(dialog, '下载');
    await button(dialog, '关闭').click();
    return result;
  };
  const checkSvg = async (expected, transparent = false, otherTopics = []) => {
    const svg = await exportFile('svg', transparent);
    const values = await page.evaluate(
      ({ xml, expected, otherTopics }) => {
        const doc = new DOMParser().parseFromString(xml, 'image/svg+xml');
        const labels = [...doc.querySelectorAll('text')];
        const target = labels.find((label) => label.textContent === expected);
        return {
          root: labels.find((label) => label.textContent === '来源链路图')?.textContent,
          complete: otherTopics.every((value) =>
            labels.some((label) => label.textContent === value),
          ),
          background: doc.documentElement.firstElementChild?.localName === 'rect',
          rows: new Set(
            [...(target?.querySelectorAll('tspan') ?? [])].map((t) => t.getAttribute('y')),
          ).size,
        };
      },
      { xml: svg.toString(), expected, otherTopics },
    );
    assert.equal(values.root, '来源链路图');
    assert(values.complete);
    assert.equal(values.background, !transparent);
    return values.rows;
  };
  const lines = await layout(preview);
  assert.equal(await checkSvg(preview), lines);
  const png = await readDownload(panel, '导出图片');
  await button(panel, '返回笔记').click();
  await page.reload();
  await saved(page);
  const thumbnail = page.locator('#notebook-editor .vditor-ir [data-type="img"] img').last();
  const painted = await thumbnail.evaluate(
    async (thumbnail, data) => {
      const exported = new Image();
      exported.src = data;
      return Promise.all(
        [thumbnail, exported].map(async (image) => {
          await image.decode();
          const canvas = new OffscreenCanvas(image.naturalWidth, image.naturalHeight);
          const ctx = canvas.getContext('2d');
          ctx.drawImage(image, 0, 0);
          // Count rows containing glyphs throughout the drawing, excluding the
          // outline and connector. A tall empty rectangle is still a valid PNG.
          const { width, height } = canvas;
          const pixels = ctx.getImageData(0, 0, width, height).data;
          let rows = 0;
          for (let y = 0; y < height; y++) {
            let changes = 0;
            for (let x = 1; x < width; x++) {
              const i = 4 * (y * width + x);
              if (Math.abs(pixels[i] - pixels[i - 4]) > 40) changes++;
            }
            if (changes > 20) rows++;
          }
          return rows;
        }),
      );
    },
    'data:image/png;base64,' + png.toString('base64'),
  );
  for (const rows of painted)
    assert(rows > lines * 3, 'missing lines in the saved or exported PNG');
  await thumbnail.click();
  await layout(preview);
  assert.deepEqual(
    await readDownload(page.locator('#mindmap-sources'), '下载原始内容'),
    Buffer.from(source),
  );
  const menu = async (name) => {
    await node.click({ button: 'right' });
    await panel.locator('.context-menu:not([hidden])').getByText(name, { exact: true }).click();
  };
  const heading = '混排 <线索> &amp; 文字',
    body = 'MWiWv9'.repeat(521) + '<end> & ☔',
    edited = heading + '\n\n' + body;
  await menu('编辑节点');
  await panel.locator('[contenteditable="plaintext-only"]:visible').fill(heading);
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.insertText(body);
  await page.keyboard.press('Enter');
  await layout(edited);
  const native = JSON.parse(await exportFile('native'));
  assert.equal(native.nodeData.children[0].topic, edited);
  const extra = ['短句 <b> &amp;', '保留回车\r\n' + 'MW9'.repeat(85), ''];
  native.nodeData.children[0].children = extra.map((topic, i) => ({ id: 'extra' + i, topic }));
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    button(panel, '导入图稿').click(),
  ]);
  await chooser.setFiles(file('导入的脑图.mind-elixir.json', JSON.stringify(native)));
  await page.locator('#graphic-start:enabled').click();
  await page.locator('#graphic-picker').waitFor({ state: 'hidden' });
  await page
    .locator('#mindmap-sources')
    .getByText('导入的脑图.mind-elixir.json', { exact: true })
    .waitFor();
  await layout(edited);
  await menu('专注');
  assert.equal(await panel.locator('me-root me-tpc:visible > .text').textContent(), edited);
  assert((await checkSvg(edited, true, extra)) > 3);
}

async function importedDrawing(visit) {
  const page = await visit();
  await create(page, '图稿归属', '原文');
  await button(page.locator('#panel-notebook'), '插入脑图').click();
  await page.locator('#mindmap-editor me-root me-tpc').waitFor();
  await saved(page, 'mindmap');
  const title = page.locator('#mindmap-title');
  await title.fill('已有脑图');
  await saved(page, 'mindmap');
  const prior = (await stored(page))[0].drawings[0];
  const text = '# 要导入的根节点\n\n- 导入线索甲\n- 导入线索乙\n';
  const load = async () => {
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      button(page.locator('#panel-mindmap'), '导入图稿').click(),
    ]);
    await chooser.setFiles(file('新的导图.md', text));
    await page.locator('#graphic-start:enabled').waitFor();
  };
  const start = async () => {
    await page.locator('#graphic-start').click();
    await page.locator('#graphic-picker').waitFor({ state: 'hidden' });
    await page.locator('#mindmap-sources').getByText('新的导图.md', { exact: true }).waitFor();
    await saved(page, 'mindmap');
  };
  await load();
  await page.locator('#graphic-target').selectOption({ index: 1 });
  await start();
  const merged = (await stored(page))[0].drawings[0];
  assert.equal(merged.id, prior.id);
  assert.equal(merged.title, '已有脑图');
  assert.equal(merged.scene.nodeData.topic, prior.scene.nodeData.topic);
  assert.equal(
    merged.scene.nodeData.children.length,
    (prior.scene.nodeData.children || []).length + 1,
  );
  for (const clue of ['要导入的根节点', '导入线索甲', '导入线索乙'])
    assert(JSON.stringify(merged.scene.nodeData).includes(clue));
  assert.deepEqual(Buffer.from(merged.sources.at(-1).base64, 'base64'), Buffer.from(text));
  await load();
  await page.locator('#graphic-name').fill('新图稿自选标题');
  await start();
  assert.equal(await title.inputValue(), '新图稿自选标题');
  const second = (await stored(page))[0].drawings.find((d) => d.id !== prior.id);
  assert.equal(second.title, '新图稿自选标题');
  // Hold the first real preview while a switch is pending. A second edit
  // must be saved before the next canvas replaces this one.
  await page.evaluate(() => {
    const blob = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (fn, ...args) {
      HTMLCanvasElement.prototype.toBlob = blob;
      return blob.call(
        this,
        (value) => {
          window.releasePreview = () => fn(value);
        },
        ...args,
      );
    };
  });
  await title.fill('第二张第一版');
  await page.locator('#notebook-drawings [data-notebook-drawing="' + prior.id + '"]').click();
  await page.waitForFunction(() => !!window.releasePreview);
  await page.locator('#mindmap-editor me-root me-tpc:visible').click({ button: 'right' });
  await page
    .locator('#mindmap-editor .context-menu:not([hidden])')
    .getByText('编辑节点', { exact: true })
    .click();
  await page
    .locator('#mindmap-editor [contenteditable="plaintext-only"]:visible')
    .fill('新增核心线索');
  await page.keyboard.press('Enter');
  await title.fill('第二张最新修改');
  await page.evaluate(() => window.releasePreview());
  await page.waitForFunction(() => document.querySelector('#mindmap-title')?.value === '已有脑图');
  await saved(page, 'mindmap');
  await page.reload();
  await page.locator('#notebook-drawings [data-notebook-drawing="' + second.id + '"]').click();
  await page.waitForFunction(
    () => document.querySelector('#mindmap-title')?.value === '第二张最新修改',
  );
  await saved(page, 'mindmap');
  const reopened = (await stored(page))[0].drawings.find((d) => d.id === second.id);
  assert.equal(reopened.title, '第二张最新修改');
  assert.equal(reopened.scene.nodeData.topic, '新增核心线索');
}

try {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  for (const docked of [true, false])
    for (const replacement of [false, true])
      await scenario(
        (docked ? 'dock' : 'full page') +
          ' when another tab deletes the active note' +
          (replacement ? ' and creates a namesake' : ''),
        (visit) => reopenAfterRemoteDeletion(visit, docked, replacement),
        'selection',
      );
  await scenario(
    'typing while a deleted selection is being checked preserves the local draft',
    (visit) => reopenAfterRemoteDeletion(visit, true, true, true),
    'selection',
  );
  await scenario(
    'a restore or a new note committed between selection reads wins over creating a blank',
    restoreDuringRefresh,
  );
  await scenario(
    'batch result changes retire previews, read errors and cancelled saves',
    captureFileChanges,
    'files',
  );
  await scenario(
    'a deleted capture stays in trash and the next target is explicit',
    deletedCaptureDestination,
    'files',
  );
  await scenario(
    'an edit during a dock refresh remains available as its own copy',
    editDuringDockRefresh,
    'files',
  );
  await scenario(
    'a reopened clean dock loads edits from a second tab',
    reopenDockAfterRemoteEdit,
    'materials',
  );
  await scenario(
    'viewing a capture after an edit in a second tab uses the latest committed note',
    captureAfterRemoteEdit,
    'materials',
  );
  await scenario(
    'two escaped attachment names survive a real Markdown round trip',
    attachmentRoundTrip,
    'materials',
  );
  await scenario(
    'graphic title, long filename and complete source bytes survive preview limits',
    drawingTitleAndPreview,
    'materials',
  );
  await scenario(
    'source text wraps in the editor, notebook preview and exported artwork',
    sourcePreview,
    'preview',
  );
  await scenario(
    'capture rejects a stale lease after lookup and keeps the chosen title',
    captureDuringLookup,
    'sessions',
  );
  await scenario(
    'input during removal remains copyable alongside the trashed note',
    editDuringRemoval,
    'sessions',
  );
  await scenario(
    'unmount drains the final edit during a pending write',
    detachDuringSave,
    'sessions',
  );
  await scenario(
    'unmount cancels drawing creation and navigation without losing an existing commit',
    detachDrawing,
    'sessions',
  );
  await scenario(
    'the title accepts edits only after the selected document is synchronized',
    refreshTitle,
    'sessions',
  );
  for (const kind of ['mindmap', 'whiteboard'])
    await scenario(kind + ' copy, editor writeback and Markdown reopening', (visit) =>
      linkedDrawing(visit, kind),
    );
  await scenario(
    'existing and new import targets, final edit during pending canvas switch',
    importedDrawing,
    'sessions',
  );
  await scenario('oversize linked sources leave the notebook untouched', rejectedDrawingSource);
  await scenario('unavailable storage is confined to the notebook', storageUnavailable);
  await scenario(
    'pending storage does not present an empty notebook or bulk actions',
    pendingStorage,
  );
  await scenario(
    'latest bytes and separate conflict draft survive backup and restore',
    latestAndDraft,
  );
  await scenario('authored invisible text and untouched Markdown are preserved', invisibleText);
  await scenario('last accepted edit during file import is durable', importRace, 'imports');
  for (const committed of [true, false])
    await scenario(
      'a conflicting draft ' + (committed ? 'after' : 'before') + ' the import commit',
      (visit) => importConflict(visit, committed),
      'imports',
    );
  await scenario('a stale first edit cannot resurrect a purged import', noResurrection);
  await scenario(
    'cross-part links survive reverse order, restarts and independent restores',
    splitRestore,
  );
} finally {
  await browser?.close();
  await site.close();
}
