import { startBrowserTestSite } from './browser-test-site.mjs';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');
const site = await startBrowserTestSite();
const browser = await chromium
  .launch({ executablePath: process.env.CHROMIUM_PATH || undefined })
  .catch(async (error) => {
    await site.close();
    throw error;
  });
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
    reducedMotion: 'reduce',
  });
  page.setDefaultTimeout(20000);
  await page.goto(site.base + '/?layout=chronicle#notebook');
  await page.locator('#notebook-new').click();
  await page.locator('#notebook-editor .vditor-ir [contenteditable=true]').waitFor();
  const result = await page.evaluate(async () => {
    const { Box } = await import('/ui/index.js'),
      { createGraphicEngine } = await import('/graphics/engines.js'),
      lib = await import('/vendor/graphics/excalidraw/excalidraw-entry.js'),
      { createNotebookStore } = await import('/notebook/store.js');
    const store = createNotebookStore();
    const elements = lib.convertToExcalidrawElements([
        {
          type: 'rectangle',
          x: 20,
          y: 20,
          width: 200,
          height: 100,
          roughness: 2,
          fillStyle: 'hachure',
        },
        { type: 'text', x: 20, y: 150, text: '字体保留', fontFamily: 1 },
      ]),
      scene = {
        elements,
        files: {},
        appState: {
          viewBackgroundColor: '#ffffff',
          currentItemStrokeColor: '#ff0000',
          scrollX: 80,
          scrollY: 50,
          zoom: { value: 1.2 },
        },
      };
    await store.workspaceSet('whiteboard-library', [
      { id: 'saved-library', created: Date.now(), status: 'unpublished', elements: [elements[0]] },
    ]);
    const host = Box({ className: 'graphic-engine', attrs: { style: 'width:900px;height:650px' } });
    document.body.append(host);
    // Observe real window registrations through both editor lifetimes. A normal
    // pagehide listener must survive closing one or both whiteboards.
    const listeners = new Set();
    const add = window.addEventListener,
      remove = window.removeEventListener;
    const recordAdd = (window.addEventListener = function (...args) {
      if (args[0] === 'pagehide') listeners.add(args[1]);
      return Reflect.apply(add, this, args);
    });
    const recordRemove = (window.removeEventListener = function (...args) {
      if (args[0] === 'pagehide') listeners.delete(args[1]);
      return Reflect.apply(remove, this, args);
    });
    const engine = await createGraphicEngine('whiteboard', host, scene, {
      library: await store.workspaceGet('whiteboard-library'),
      saveLibrary: (items) => store.workspaceSet('whiteboard-library', items),
    });
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const after = engine.get(),
      svg = await engine.svg({ transparent: true }),
      png = await engine.png({ transparent: true, size: 1024 }),
      image = await createImageBitmap(new Blob([png], { type: 'image/png' })),
      canvas = Box({ tag: 'canvas' });
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    const alpha = ctx.getImageData(0, 0, 1, 1).data[3],
      longEdge = Math.max(image.width, image.height);
    image.close();
    await engine.setLibrary([
      {
        id: 'new-library',
        name: '新素材',
        created: Date.now(),
        status: 'unpublished',
        elements: [elements[0]],
      },
    ]);
    await new Promise((resolve, reject) => {
      const deadline = Date.now() + 5000;
      async function check() {
        const items = await store.workspaceGet('whiteboard-library');
        if (items?.[0]?.id === 'new-library') resolve();
        else if (Date.now() > deadline) reject(Error('素材库修改未保存'));
        else requestAnimationFrame(check);
      }
      check();
    });
    let selectedRejected = false;
    try {
      await engine.svg({ selectedOnly: true });
    } catch {
      selectedRejected = true;
    }
    const secondHost = Box({ className: 'graphic-engine' });
    document.body.append(secondHost);
    const second = await createGraphicEngine('whiteboard', secondHost, {
      elements: [],
      files: {},
      appState: {},
    });
    const addFirst = async (board) => {
      await board.add({ id: crypto.randomUUID(), noteId: 'source', text: '首次添加的文字' });
      return board.get().elements.at(-1).strokeColor;
    };
    const firstColor = await addFirst(second),
      savedColor = await addFirst(engine);
    const sizes = [longEdge];
    for (const size of [2048, 4096]) {
      const image = await createImageBitmap(
        new Blob([await second.png({ size })], { type: 'image/png' }),
      );
      sizes.push(Math.max(image.width, image.height));
      image.close();
    }
    const counts = [listeners.size];
    let calls = 0;
    const other = () => calls++;
    window.addEventListener('pagehide', other, false);
    window.removeEventListener('unload', other, false);
    engine.destroy();
    counts.push(listeners.size);
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
    second.destroy();
    counts.push(listeners.size);
    const restored =
      window.addEventListener === recordAdd && window.removeEventListener === recordRemove;
    window.removeEventListener('pagehide', other, false);
    counts.push(listeners.size);
    window.addEventListener = add;
    window.removeEventListener = remove;
    secondHost.remove();
    host.remove();
    await store.close();
    return {
      after,
      svg,
      alpha,
      selectedRejected,
      counts,
      calls,
      restored,
      firstColor,
      savedColor,
      sizes,
    };
  });
  assert.equal(result.firstColor, '#f0f3f8');
  assert.equal(result.savedColor, '#ff0000');
  assert.deepEqual(result.sizes, [1024, 2048, 4096]);
  assert.deepEqual(result.counts, [2, 2, 1, 0], 'one pagehide callback per editor until destroy');
  assert.equal(result.calls, 1, 'an unrelated listener still receives pagehide');
  assert.equal(result.restored, true, 'the last whiteboard restores both window methods');
  assert.equal(result.after.elements[0].roughness, 2);
  assert.equal(result.after.elements[0].fillStyle, 'hachure');
  assert.equal(result.after.elements[1].fontFamily, 1);
  assert.equal(result.after.appState.viewBackgroundColor, '#ffffff');
  assert.equal(result.after.appState.currentItemStrokeColor, '#ff0000');
  assert.equal(result.after.appState.zoom.value, 1.2);
  assert.equal(result.after.appState.scrollX, 80);
  assert.equal(result.alpha, 0);
  assert(result.selectedRejected);
  await page.getByRole('button', { name: '插入线索白板', exact: true }).click();
  await page.waitForFunction(
    () => document.querySelector('#whiteboard-status')?.textContent === '已保存到笔记本',
  );
  const board = page.locator('#whiteboard-editor > .graphic-engine-session:not([hidden])');
  await board.locator('label[title=素材库]').click();
  await board.locator('.library-unit').first().waitFor();
  assert((await board.locator('.library-unit').count()) > 0);
  await page
    .locator('#panel-whiteboard')
    .getByRole('button', { name: '添加文字', exact: true })
    .click();
  await page.locator('#graphic-text').fill('保留撤销');
  await page
    .locator('#graphic-text-dialog')
    .getByRole('button', { name: '加入图稿', exact: true })
    .click();
  await page.waitForFunction(
    () => document.querySelector('#whiteboard-status')?.textContent === '已保存到笔记本',
  );
  const count = async () =>
    page.evaluate(async () => {
      const { createNotebookStore } = await import('/notebook/store.js'),
        { drawingsIn } = await import('/graphics/model.js');
      const s = createNotebookStore();
      try {
        return drawingsIn((await s.list())[0]).find((e) => e.drawing.kind === 'whiteboard').drawing
          .scene.elements.length;
      } finally {
        await s.close();
      }
    });
  assert.equal(await count(), 1);
  await page
    .locator('#panel-whiteboard')
    .getByRole('button', { name: '返回笔记', exact: true })
    .click();
  await page.locator('#notebook-editor .vditor-ir [contenteditable=true]').waitFor();
  await page.locator('[data-notebook-drawing]').first().click();
  await board.getByTestId('button-undo').click();
  await page.waitForFunction(
    () => document.querySelector('#whiteboard-status')?.textContent === '已保存到笔记本',
  );
  assert.equal(await count(), 0);
  console.log(
    'PASS graphic contracts: existing style/viewport, transparent export, selected-only guard, persistent library update/restore, undo after navigation',
  );
} finally {
  try {
    await browser.close();
  } finally {
    await site.close();
  }
}
