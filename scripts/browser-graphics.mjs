import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import assert from 'node:assert/strict';
import { chooseOperation } from './browser-navigation.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const { expect } = createRequire(import.meta.url)('playwright/test');
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
});
try {
  for (const [width, motion, prefix] of [
    [1440, 'no-preference', ''],
    [390, 'reduce', '/tools'],
  ]) {
    const ctx = await browser.newContext({
        viewport: { width, height: 1000 },
        reducedMotion: motion,
      }),
      errors = [],
      external = [];
    await ctx.route('**/*', async (route) => {
      const u = new URL(route.request().url());
      if (u.hostname !== 'arg.test') {
        external.push(u.href);
        return route.abort();
      }
      const path = u.pathname.slice(prefix.length).replace(/^\/$/, '/index.html');
      try {
        await route.fulfill({
          body: await readFile(resolve('public', '.' + path)),
          headers: { 'permissions-policy': 'unload=()' },
          contentType:
            {
              '.html': 'text/html',
              '.js': 'text/javascript',
              '.css': 'text/css',
              '.json': 'application/json',
              '.woff2': 'font/woff2',
              '.wasm': 'application/wasm',
            }[extname(path)] || 'application/octet-stream',
        });
      } catch {
        await route.fulfill({ status: 404, body: 'Not found' });
      }
    });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    page.setDefaultTimeout(20000);
    const go = async (hash) => {
      await page.evaluate((h) => {
        location.hash = h;
      }, hash);
      const root = hash.split(/[?/]/)[0];
      await page.locator('#panel-' + root).waitFor({ state: 'visible' });
      if (root === 'notebook')
        await page.locator('[data-notebook-view-link="notes"][aria-pressed="true"]').waitFor();
    };
    const saved = (kind) =>
      page
        .waitForFunction(
          (k) =>
            document.querySelector('#panel-' + k)?.getClientRects().length &&
            document.querySelector('#' + k + '-status')?.textContent === '已保存到笔记本',
          kind,
        )
        .catch(async (cause) => {
          const status = await page
            .locator('#' + kind + '-status, #notebook-status')
            .allTextContents();
          throw new Error(JSON.stringify({ route: new URL(page.url()).hash, status, errors }), {
            cause,
          });
        });
    const docs = () =>
      page.evaluate(async () => {
        const { createNotebookStore } = await import('./notebook/store.js'),
          { drawingsIn } = await import('./graphics/model.js');
        const s = createNotebookStore();
        try {
          return (await s.list()).flatMap(drawingsIn);
        } finally {
          s.close();
        }
      });
    const addText = async (kind, text) => {
      if (kind === 'mindmap') {
        await page
          .locator('#mindmap-editor')
          .getByRole('button', { name: '添加线索', exact: true })
          .click();
        await page
          .locator('#mindmap-editor')
          .getByRole('button', { name: '添加文字线索', exact: true })
          .click();
      } else
        await page
          .locator('#panel-' + kind)
          .getByRole('button', { name: '添加文字', exact: true })
          .click();
      await page.locator('#graphic-text').fill(text);
      await page.locator('#graphic-text-dialog').getByRole('button', { name: '加入图稿' }).click();
      await saved(kind);
    };
    await page.goto(
      `https://arg.test${prefix}/#basics/letters?task=native%3Aa1z26&op=A1Z26+Cipher+Decode`,
    );
    await page.waitForFunction(() => document.documentElement.dataset.startupState === 'ready');
    await page.locator('#basics-input').fill('1 2 3');
    await page.locator('#basics-run').click();
    await page
      .waitForFunction(() => document.querySelector('#basics-status').textContent === '转换完成')
      .catch(async (cause) => {
        throw new Error(
          '基础转换未完成：' +
            JSON.stringify(
              await page.evaluate(() => ({
                status: document.querySelector('#basics-status')?.textContent,
                route: location.hash,
                value: document.querySelector('#basics-input')?.value,
              })),
            ) +
            '; errors=' +
            JSON.stringify(errors),
          { cause },
        );
      });
    await page.locator('#panel-basics [data-notebook-result]').click();
    await expect(page.locator('#notebook-capture')).toBeVisible();
    await page.locator('#notebook-capture-save:enabled').click();
    await expect(page.locator('#notebook-capture-status')).toContainText('已加入');
    await page.locator('#notebook-capture').getByRole('button', { name: '查看笔记' }).click();
    await page.getByRole('button', { name: '打开完整笔记本页面', exact: true }).click();
    await page
      .locator('#panel-notebook')
      .getByRole('button', { name: '插入线索白板', exact: true })
      .click();
    await saved('whiteboard');
    await page.locator('#whiteboard-title').fill('灯塔调查');
    await saved('whiteboard');
    assert.equal(
      await page.locator('#panel-whiteboard [data-continue-result]').count(),
      0,
      'notebook drawings have no cross-tool output action',
    );
    await expect(page.locator('#panel-notebook')).toBeVisible();
    await expect(page.locator('#panel-notebook > .page-heading h1')).toHaveText('笔记本');
    assert.equal(
      await page
        .locator('#panel-whiteboard')
        .evaluate((node) => node.closest('#notebook-graphics') !== null),
      true,
    );
    assert.equal(new URL(page.url()).hash, '#notebook/whiteboard');
    await expect(page.locator('#notebook-list')).toBeVisible();
    assert.equal(await page.locator('#panel-whiteboard .capability-workspace-context').count(), 0);
    await page.locator('.workspace-search-trigger').click();
    await page.locator('.workspace-search input').fill('线索白板');
    await expect(page.locator('.workspace-search-results button')).toHaveCount(1);
    await expect(page.locator('.workspace-search-results button')).toContainText('笔记本');
    await page.keyboard.press('Escape');
    console.log('Loaded whiteboard', width);
    await addText('whiteboard', '图片 → 红色通道\nA-Z == !=');
    const board = (await docs()).find((e) => e.drawing.kind === 'whiteboard');
    assert(
      board.drawing.scene.elements.some((e) => e.type === 'text' && e.text.includes('红色通道')),
    );
    assert(board.drawing.scene.elements.every((e) => e.roughness === 0));
    assert(
      board.drawing.scene.elements
        .filter((e) => e.type === 'text')
        .every((e) => e.fontFamily === 2),
    );
    // Real editor toolbar and pointer drawing, not a mock image.
    const canvas = page.locator('#whiteboard-editor canvas.interactive');
    await canvas.scrollIntoViewIfNeeded();
    await page
      .locator('#whiteboard-editor label')
      .filter({ has: page.locator('[data-testid="toolbar-rectangle"]') })
      .click();
    const box = await canvas.boundingBox();
    await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.4);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.6, { steps: 5 });
    await page.mouse.up();
    await expect
      .poll(
        async () =>
          (await docs()).some((e) => e.drawing.scene.elements?.some((n) => n.type === 'rectangle')),
        { timeout: 20000 },
      )
      .toBe(true);
    assert(
      (await docs())
        .find((e) => e.drawing.kind === 'whiteboard')
        .drawing.scene.elements.some((e) => e.type === 'rectangle' && e.roughness === 0),
    );
    if (width === 1440) {
      const black = page.locator('#whiteboard-editor [data-testid="color-top-pick-#1e1e1e"]');
      assert.equal(
        await black.evaluate((n) => getComputedStyle(n).filter),
        'none',
        'palette must display its literal HEX, just like the canvas',
      );
      await black.click();
      await page
        .locator('#whiteboard-editor')
        .getByRole('button', { name: '背景', exact: true })
        .click();
      await page
        .locator('#whiteboard-editor .color-picker-input[aria-label="背景"]')
        .fill('ffffff');
      await page.keyboard.press('Enter');
      await page.keyboard.press('Escape');
      await expect
        .poll(
          async () =>
            (await docs())
              .find((e) => e.drawing.kind === 'whiteboard')
              .drawing.scene.elements.find((e) => e.type === 'rectangle')?.backgroundColor,
        )
        .toBe('#ffffff');
      assert.equal(
        (await docs())
          .find((e) => e.drawing.kind === 'whiteboard')
          .drawing.scene.elements.find((e) => e.type === 'rectangle').strokeColor,
        '#1e1e1e',
      );
      const displayed = await page.locator('#whiteboard-editor canvas').evaluateAll((nodes) => {
        const result = { black: 0, white: 0 };
        for (const n of nodes) {
          if (getComputedStyle(n).filter !== 'none') throw Error('canvas changes drawing colors');
          const data = n.getContext('2d').getImageData(0, 0, n.width, n.height).data;
          for (let i = 0; i < data.length; i += 4) {
            if (data[i + 3] !== 255) continue;
            if (data[i] === 30 && data[i + 1] === 30 && data[i + 2] === 30) result.black++;
            if (data[i] === 255 && data[i + 1] === 255 && data[i + 2] === 255) result.white++;
          }
        }
        return result;
      });
      assert(
        displayed.black > 0 && displayed.white > 0,
        'canvas contains actual dark stroke and white fill',
      );
    }
    const image = Buffer.concat([
      Buffer.from(
        await page.evaluate(() => {
          const c = document.createElement('canvas');
          c.width = 100;
          c.height = 60;
          const x = c.getContext('2d');
          x.fillStyle = '#e9ab00';
          x.fillRect(0, 0, 100, 60);
          return c.toDataURL().split(',')[1];
        }),
        'base64',
      ),
      Buffer.from('504b0506000000000000000000000000000000000000', 'hex'),
    ]);
    await page
      .locator('#whiteboard-image')
      .setInputFiles({ name: '原图及ZIP.png', mimeType: 'image/png', buffer: image });
    await page
      .waitForFunction(() =>
        document.querySelector('#whiteboard-sources').textContent.includes('原图及ZIP'),
      )
      .catch(async (e) => {
        console.log(
          'image failure',
          await page.locator('#whiteboard-status').textContent(),
          errors,
        );
        throw e;
      });
    await saved('whiteboard');
    assert.deepEqual(
      Buffer.from(
        (await docs()).find((e) => e.drawing.kind === 'whiteboard').drawing.sources.at(-1).base64,
        'base64',
      ),
      image,
    );
    const [png] = await Promise.all([
      page.waitForEvent('download'),
      page
        .locator('#panel-whiteboard')
        .getByRole('button', { name: '导出图片', exact: true })
        .click(),
    ]);
    const pngBytes = await readFile(await png.path());
    assert.deepEqual(pngBytes.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    if (width === 1440) {
      const exported = await page.evaluate(
        async (bytes) => {
          const image = await createImageBitmap(
              new Blob([new Uint8Array(bytes)], { type: 'image/png' }),
            ),
            canvas = document.createElement('canvas');
          canvas.width = image.width;
          canvas.height = image.height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(image, 0, 0);
          image.close();
          const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data,
            result = { black: 0, white: 0 };
          for (let i = 0; i < data.length; i += 4) {
            if (data[i + 3] !== 255) continue;
            if (data[i] === 30 && data[i + 1] === 30 && data[i + 2] === 30) result.black++;
            if (data[i] === 255 && data[i + 1] === 255 && data[i + 2] === 255) result.white++;
          }
          return result;
        },
        [...pngBytes],
      );
      assert(
        exported.black > 0 && exported.white > 0,
        'PNG and notebook preview retain literal black/white scene colors',
      );
    }
    if (process.env.GRAPHICS_SCREENSHOT)
      await page
        .locator('#panel-whiteboard')
        .screenshot({ path: process.env.GRAPHICS_SCREENSHOT + `-whiteboard-${width}.png` });
    await page.locator('#panel-whiteboard').getByRole('button', { name: '返回笔记' }).click();
    await page.locator('[data-edit-drawing]').first().waitFor();
    assert(await page.locator('#notebook-attachments img').count());
    await page
      .locator('#notebook-editor .vditor-ir__link')
      .filter({ hasText: '可编辑图稿' })
      .first()
      .click();
    await saved('whiteboard');
    // Failed persistence retains draft and retries; quick navigation flushes.
    await page.evaluate(() => {
      window.originalPut = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function () {
        throw new DOMException('full', 'QuotaExceededError');
      };
    });
    await page.locator('#whiteboard-title').fill('未丢失的图稿');
    await page.waitForFunction(
      () =>
        document.querySelector('#whiteboard-status').dataset.state === 'error' ||
        document.querySelector('#whiteboard-status').textContent.includes('空间不足'),
    );
    await page.evaluate(() => (IDBObjectStore.prototype.put = window.originalPut));
    await page
      .locator('#panel-whiteboard')
      .getByRole('button', { name: '重试保存 / 加载' })
      .click();
    await saved('whiteboard');
    await page.locator('#whiteboard-title').fill('立即切页');
    await go('mindmap');
    assert.equal(
      (await docs()).find((e) => e.drawing.kind === 'whiteboard').drawing.title,
      '立即切页',
    );
    await go('notebook');
    await page
      .locator('#panel-notebook')
      .getByRole('button', { name: '插入脑图', exact: true })
      .click();
    await saved('mindmap');
    await page.locator('#mindmap-title').fill('调查思路');
    await saved('mindmap');
    console.log('Loaded mindmap', width);
    assert.equal(
      await page.locator('#panel-mindmap [data-continue-result]').count(),
      0,
      'mindmap editing stays inside the notebook',
    );
    await addText('mindmap', '图片线索');
    await addText('mindmap', '音频线索');
    assert(
      (await docs()).find((e) => e.drawing.kind === 'mindmap').drawing.scene.nodeData.children
        .length >= 1,
    );
    assert.equal(
      await page.locator('#panel-mindmap .graphic-edit-actions').count(),
      0,
      'editing belongs inside the real canvas',
    );
    const mindUI = page.locator('#mindmap-editor'),
      root = mindUI.locator('me-root me-tpc');
    const menuFor = async (node) => {
      await node.click();
      if (width === 1440) await node.click({ button: 'right' });
      else await mindUI.getByRole('button', { name: '打开原生节点菜单', exact: true }).click();
      await mindUI.locator('.context-menu:not([hidden])').waitFor();
    };
    const menuItem = (name) => mindUI.locator('.context-menu').getByText(name, { exact: true });
    const editNode = async (node, text) => {
      await menuFor(node);
      await menuItem('编辑节点').click();
      await mindUI.locator('[contenteditable="plaintext-only"]').fill(text);
      await page.keyboard.press('Enter');
      await saved('mindmap');
    };
    await editNode(root, '线索总览');
    assert.equal(
      (await docs()).find((e) => e.drawing.kind === 'mindmap').drawing.scene.nodeData.topic,
      '线索总览',
    );
    await mindUI.getByRole('button', { name: '向下展开', exact: true }).click();
    await saved('mindmap');
    assert.equal(
      (await docs()).find((e) => e.drawing.kind === 'mindmap').drawing.scene.direction,
      3,
    );
    await editNode(root, '撤销测试');
    await mindUI.getByRole('button', { name: '撤销', exact: true }).click();
    await saved('mindmap');
    assert.equal(
      (await docs()).find((e) => e.drawing.kind === 'mindmap').drawing.scene.nodeData.topic,
      '线索总览',
    );
    await mindUI.getByRole('button', { name: '重做', exact: true }).click();
    await saved('mindmap');
    assert.equal(
      (await docs()).find((e) => e.drawing.kind === 'mindmap').drawing.scene.nodeData.topic,
      '撤销测试',
    );
    await mindUI
      .locator('me-tpc')
      .filter({ has: page.locator('.text', { hasText: '图片线索' }) })
      .click();
    await page.keyboard.press('Tab');
    await mindUI.locator('[contenteditable="plaintext-only"]').fill('原生子节点');
    await page.keyboard.press('Enter');
    await saved('mindmap');
    await menuFor(
      mindUI.locator('me-tpc').filter({ has: page.locator('.text', { hasText: '原生子节点' }) }),
    );
    await menuItem('插入同级节点').click();
    await mindUI.locator('[contenteditable="plaintext-only"]').fill('原生同级节点');
    await page.keyboard.press('Enter');
    await saved('mindmap');
    const child = mindUI
      .locator('me-tpc')
      .filter({ has: page.locator('.text', { hasText: '原生子节点' }) });
    await menuFor(child);
    await menuItem('节点属性').click();
    const props = mindUI.getByRole('region', { name: '节点属性面板' });
    await props.getByRole('spinbutton', { name: '节点字号' }).fill('24');
    await props.getByRole('spinbutton', { name: '节点宽度' }).fill('220');
    await props.getByRole('textbox', { name: '节点标签' }).fill('待验证, 图片');
    await props.getByRole('textbox', { name: '节点备注' }).fill('来自图片的线索');
    await props.getByRole('button', { name: '应用到选中节点' }).click();
    await saved('mindmap');
    await props.getByRole('button', { name: '关闭属性' }).click();
    const walk = (node) => [node, ...(node.children || []).flatMap(walk)];
    const styled = walk(
      (await docs()).find((e) => e.drawing.kind === 'mindmap').drawing.scene.nodeData,
    ).find((e) => e.topic === '原生子节点');
    assert.equal(styled.style.fontSize, '24');
    assert.equal(styled.style.width, '220px');
    assert.equal(styled.note, '来自图片的线索');
    assert(
      !styled.style.color && !styled.style.background && !styled.branchColor,
      'changing size and note must not overwrite inherited native colors',
    );
    await child.click();
    await mindUI.getByRole('button', { name: '节点属性', exact: true }).click();
    await props.getByRole('button', { name: '给此节点添加本地图片' }).click();
    await page
      .locator('#mindmap-image')
      .setInputFiles({ name: '脑图本地图片.png', mimeType: 'image/png', buffer: image });
    await expect
      .poll(
        async () =>
          walk(
            (await docs()).find((e) => e.drawing.kind === 'mindmap').drawing.scene.nodeData,
          ).find((e) => e.id === styled.id)?.image?.width,
      )
      .toBeGreaterThan(0);
    await props.getByRole('button', { name: '关闭属性' }).click();
    const sibling = mindUI
      .locator('me-tpc')
      .filter({ has: page.locator('.text', { hasText: '原生同级节点' }) });
    await menuFor(child);
    await menuItem('连接').click();
    await sibling.click();
    await expect
      .poll(
        async () =>
          (await docs()).find((e) => e.drawing.kind === 'mindmap').drawing.scene.arrows.length,
      )
      .toBe(1);
    await child.click();
    await mindUI.getByRole('button', { name: '多选', exact: true }).click();
    await sibling.click();
    await expect(mindUI.locator('me-tpc.selected')).toHaveCount(2);
    await mindUI.getByRole('button', { name: '打开原生节点菜单', exact: true }).click();
    await menuItem('摘要').click();
    await mindUI.locator('[contenteditable="plaintext-only"]').fill('待验证线索');
    await page.keyboard.press('Enter');
    await expect
      .poll(
        async () =>
          (await docs()).find((e) => e.drawing.kind === 'mindmap').drawing.scene.summaries.length,
      )
      .toBe(1);
    await mindUI.getByRole('button', { name: '多选', exact: true }).click();
    await menuFor(child);
    await menuItem('专注').click();
    await editNode(root, '原生子节点（专注编辑）');
    const focused = (await docs()).find((e) => e.drawing.kind === 'mindmap').drawing;
    assert.equal(focused.scene.nodeData.topic, '撤销测试', 'focus never replaces the saved root');
    assert.equal(focused.scene.direction, 3, 'focus never overwrites the full document layout');
    assert(
      walk(focused.scene.nodeData).some((e) => e.topic === '原生同级节点'),
      'focus retains off-screen branches',
    );
    await menuFor(root);
    await menuItem('取消专注').click();
    await root.click();
    await page.keyboard.press('Control+k');
    await page.keyboard.press('0');
    await expect
      .poll(async () =>
        (await docs())
          .find((e) => e.drawing.kind === 'mindmap')
          .drawing.scene.nodeData.children.every((e) => e.expanded === false),
      )
      .toBe(true);
    await page.keyboard.press('Control+k');
    await page.keyboard.press('=');
    await expect
      .poll(async () =>
        (await docs())
          .find((e) => e.drawing.kind === 'mindmap')
          .drawing.scene.nodeData.children.every((e) => e.expanded === true),
      )
      .toBe(true);
    await menuFor(root);
    await menuItem('切换紧凑布局').click();
    await expect
      .poll(
        async () => (await docs()).find((e) => e.drawing.kind === 'mindmap').drawing.scene.compact,
      )
      .toBe(true);
    await mindUI.getByRole('button', { name: '适应画布', exact: true }).click();
    const brain = (await docs()).find((e) => e.drawing.kind === 'mindmap');
    assert.equal(brain.noteId, board.noteId);
    await go('basics/letters?task=native%3Aa1z26&op=A1Z26+Cipher+Encode');
    await page.locator('#basics-direction').selectOption('decode');
    await page.locator('#basics-input').fill('1 2 3');
    await page.locator('#basics-run').click();
    await page.waitForFunction(
      () => document.querySelector('#basics-status').textContent === '转换完成',
    );
    await page.locator('#panel-basics [data-graphics-result]').click();
    await page.locator('#graphic-start:enabled').waitFor();
    await page.locator('#graphic-kind').selectOption('mindmap');
    await page.locator('#graphic-target').selectOption(brain.noteId + '/' + brain.drawing.id);
    await page.locator('#graphic-start').click();
    await saved('mindmap');
    await expect
      .poll(
        async () =>
          (await docs()).find((e) => e.drawing.id === brain.drawing.id).drawing.sources.at(-1)
            ?.text,
        { timeout: 20000 },
      )
      .toBe('abc');
    const nativeSource = (await docs())
      .find((e) => e.drawing.id === brain.drawing.id)
      .drawing.sources.at(-1);
    assert.equal(
      new URLSearchParams(nativeSource.route.split('?')[1]).get('op'),
      'A1Z26 Cipher Decode',
    );
    await page.locator('#panel-mindmap').getByRole('button', { name: '返回笔记' }).click();
    await page.locator('#notebook-editor .vditor-ir [data-type="img"] img').last().click();
    await saved('mindmap');
    if (width === 1440) {
      await page.setViewportSize({ width: 390, height: 1000 });
      await expect
        .poll(async () =>
          root.evaluate((node) => {
            const canvas = node.closest('.graphic-engine').getBoundingClientRect(),
              rect = node.getBoundingClientRect();
            return (
              rect.left >= canvas.left &&
              rect.right <= canvas.right &&
              rect.top >= canvas.top &&
              rect.bottom <= canvas.bottom
            );
          }),
        )
        .toBe(true);
      await page.setViewportSize({ width, height: 1000 });
    }
    if (process.env.GRAPHICS_SCREENSHOT)
      await page
        .locator('#panel-notebook')
        .screenshot({ path: process.env.GRAPHICS_SCREENSHOT + `-mindmap-${width}.png` });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      true,
    );
    // Existing real tool results enter the same editable drawing, with provenance.
    await go('encoding');
    await page.waitForSelector('#ct-encoding .ct-run:enabled');
    await chooseOperation(page, 'To Base64');
    const task = page.locator('#ct-encoding');
    await task.locator('.ct-input').fill('秘密');
    await task.locator('.ct-run').click();
    await page.waitForFunction(() =>
      document.querySelector('#ct-encoding .ct-status').textContent.includes('处理完成'),
    );
    await task.locator('[data-graphics-result]').click();
    await page.locator('#graphic-start:enabled').waitFor();
    await page.locator('#graphic-target').selectOption(board.noteId + '/' + board.drawing.id);
    await page.locator('#graphic-start').click();
    await expect
      .poll(
        async () =>
          (await docs())
            .find((e) => e.drawing.kind === 'whiteboard')
            .drawing.scene.elements.some((e) => e.text?.includes('56eY5a+G')),
        { timeout: 20000 },
      )
      .toBe(true);
    await page.locator('#panel-whiteboard').getByRole('button', { name: '返回笔记' }).click();
    await page.locator('[data-edit-drawing]').first().waitFor();
    await page.locator('#notebook-actions').click();
    const [backup] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: '备份全部笔记', exact: true }).click(),
    ]);
    const raw = await readFile(await backup.path());
    const json = JSON.parse(raw);
    assert.equal(
      json.notes[0].assets.filter((a) => a.mime === 'application/vnd.mist-drawing+json').length,
      2,
    );
    await page
      .locator('#notebook-import')
      .setInputFiles({ name: '备份.json', mimeType: 'application/json', buffer: raw });
    await page.waitForFunction(() =>
      document.querySelector('#notebook-status').textContent.includes('已导入'),
    );
    assert.equal((await docs()).length, 4);
    await page.reload();
    await page.locator('[data-edit-drawing]').first().click();
    await saved('whiteboard');
    assert.equal((await docs()).length, 4);
    for (const entry of (await docs()).filter((e) => e.drawing.kind === 'mindmap')) {
      const node = walk(entry.drawing.scene.nodeData).find((e) => e.id === styled.id);
      assert.equal(node.style.width, '220px');
      assert.equal(node.note, '来自图片的线索');
      assert(node.image);
      assert.equal(entry.drawing.scene.arrows.length, 1);
      assert.equal(entry.drawing.scene.summaries.length, 1);
    }
    await go('encoding');
    await chooseOperation(page, 'To Base64');
    await task.locator('.ct-source').selectOption('text');
    await task.locator('.ct-input').fill('过期来源');
    await task.locator('.ct-run').click();
    await page.waitForFunction(() =>
      document.querySelector('#ct-encoding .ct-status').textContent.includes('处理完成'),
    );
    await task.locator('[data-graphics-result]').click();
    await page.locator('#graphic-start:enabled').waitFor();
    await task.locator('.ct-input').evaluate((n) => {
      n.value = '已改变';
      n.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.locator('#graphic-start').click();
    await expect(page.locator('#graphic-picker-status')).toContainText('已变化');
    await page.keyboard.press('Escape');
    assert.equal((await docs()).length, 4);
    // The same notebook shell owns text and drawings; changing notes cannot show
    // another note's retained canvas or create an accidental duplicate drawing.
    await go('notebook');
    await page.locator('#notebook-new').click();
    await page.waitForFunction(
      () => document.querySelector('#notebook-status').textContent === '已保存到本机',
    );
    await page.locator('#notebook-title').fill('第二份调查');
    await page.waitForFunction(
      () => document.querySelector('#notebook-status').textContent === '已保存到本机',
    );
    await page.locator('[data-notebook-view-link="mindmap"]').click();
    await page.locator('#panel-mindmap').waitFor({ state: 'visible' });
    assert.equal((await docs()).length, 4);
    await expect(page.locator('#mindmap-editor')).toBeHidden();
    await page
      .locator('#panel-notebook')
      .getByRole('button', { name: '插入脑图', exact: true })
      .click();
    await saved('mindmap');
    assert.equal((await docs()).length, 5);
    await page.locator('#mindmap-title').fill('第二份笔记的脑图');
    await page.locator('[data-note-id="' + brain.noteId + '"]').click();
    await page.locator('[data-notebook-view-link="notes"][aria-pressed="true"]').waitFor();
    await page.locator('[data-notebook-drawing="' + brain.drawing.id + '"]').click();
    await saved('mindmap');
    assert.equal(await page.locator('#mindmap-title').inputValue(), '调查思路');
    assert.equal((await docs()).length, 5);
    assert(
      (await docs()).some(
        (entry) => entry.drawing.title === '第二份笔记的脑图' && entry.noteId !== brain.noteId,
      ),
      'changing notes flushes the correct drawing',
    );
    await page.locator('#notebook-actions').click();
    await page.locator('#notebook-actions-dialog').waitFor({ state: 'visible' });
    await expect(page.locator('[data-notebook-view-link="notes"]')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.keyboard.press('Escape');
    // Deleting from a live drawing first leaves its editor and flushes through
    // the notebook service; cancellation and deletion keep every other note intact.
    const records = () =>
      page.evaluate(async () => {
        const { createNotebookStore } = await import('./notebook/store.js'),
          { exportBackup } = await import('./notebook/model.js');
        const store = createNotebookStore();
        try {
          return JSON.parse(exportBackup(await store.list())).notes;
        } finally {
          await store.close();
        }
      });
    await page.locator('[data-notebook-drawing="' + brain.drawing.id + '"]').click();
    await saved('mindmap');
    const beforeDelete = await records(),
      deleteNote = beforeDelete.find((note) => note.id === brain.noteId),
      remainingNotes = beforeDelete.filter((note) => note.id !== brain.noteId);
    assert(deleteNote);
    assert(remainingNotes.length > 0);
    await page.locator('#mindmap-title').fill('删除前仍需保存的脑图');
    await page.getByRole('button', { name: '删除笔记', exact: true }).click();
    await expect(page.locator('#notebook-delete')).toBeVisible();
    await expect(page.locator('[data-notebook-view-link="notes"]')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.locator('#notebook-delete-title')).toHaveText(
      '删除「' + deleteNote.title + '」？',
    );
    await expect(page.locator('#mindmap-editor')).toBeHidden();
    assert.equal(
      (await docs()).find((entry) => entry.drawing.id === brain.drawing.id).drawing.title,
      '删除前仍需保存的脑图',
      'the drawing is saved before its note deletion dialog opens',
    );
    await page
      .locator('#notebook-delete')
      .getByRole('button', { name: '取消', exact: true })
      .focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#notebook-delete')).toBeHidden();
    assert(
      (await records()).some((note) => note.id === brain.noteId),
      'cancelling preserves the note and its drawings',
    );
    await page.locator('[data-notebook-drawing="' + brain.drawing.id + '"]').click();
    await saved('mindmap');
    await page.getByRole('button', { name: '删除笔记', exact: true }).click();
    await expect(page.locator('#notebook-delete')).toBeVisible();
    await page
      .locator('#notebook-delete')
      .getByRole('button', { name: '确认删除', exact: true })
      .click();
    await expect(page.locator('#notebook-delete')).toBeHidden();
    await expect(page.locator('[data-note-id="' + brain.noteId + '"]')).toHaveCount(0);
    assert.deepEqual(
      await records(),
      remainingNotes,
      'deleting one note preserves all other text, attachment bytes, drawing scenes and previews',
    );
    assert(!(await docs()).some((entry) => entry.noteId === brain.noteId));
    const selectedAfterDelete = await page
        .locator('#notebook-list [aria-pressed="true"]')
        .getAttribute('data-note-id'),
      remainingMindmap = (await docs()).find(
        (entry) => entry.noteId === selectedAfterDelete && entry.drawing.kind === 'mindmap',
      );
    await page.locator('[data-notebook-view-link="mindmap"]').click();
    await expect(page.locator('#panel-mindmap')).toBeVisible();
    if (remainingMindmap) {
      await saved('mindmap');
      assert.equal(
        await page.locator('#mindmap-title').inputValue(),
        remainingMindmap.drawing.title,
        'the next note opens its own drawing',
      );
    } else await expect(page.locator('#mindmap-editor')).toBeHidden();
    await go('notebook');
    await page.reload();
    await expect(page.locator('#notebook-list [data-note-id]')).toHaveCount(remainingNotes.length);
    assert.deepEqual(
      await records(),
      remainingNotes,
      'leaving and reloading cannot save a deleted drawing back into its note',
    );
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    await ctx.close();
    console.log('PASS graphics workflow', width, motion, prefix);
  }
} finally {
  await browser.close();
}
