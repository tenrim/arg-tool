import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from '../test-tools/node_modules/playwright/index.mjs';
import { startBrowserTestSite } from './browser-test-site.mjs';
import { chooseNativeTask } from './browser-navigation.mjs';
import { CODEC_TASKS } from '../public/puzzle-codecs/catalog.js';
import { eyeSamples } from '../public/puzzle-codecs/tables/eyes.js';

const site = await startBrowserTestSite();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const page = await browser.newPage({
  viewport: { width: 1440, height: 970 },
  reducedMotion: 'reduce',
});
page.setDefaultTimeout(8000);
const errors = [];
page.on('pageerror', (e) => {
  errors.push(e.message);
  console.error('page', e.message);
});
page.on('console', (entry) => {
  if (entry.text().includes('ResizeObserver loop')) errors.push(entry.text());
});
const field = (id, key) => page.locator('#' + id + '-' + key);
async function select(id, key, value) {
  const target = field(id, key);
  await target.selectOption(value, { force: true });
  assert.equal(await target.inputValue(), value, id + ' ' + key);
}
async function open(id, direction) {
  await chooseNativeTask(page, 'native:' + id, direction);
  await field(id, 'run').waitFor({ state: 'visible' });
  if (direction)
    await page.waitForFunction(
      ([id, v]) => document.getElementById(id + '-direction')?.value === v,
      [id, direction],
    );
}
async function convert(id) {
  await field(id, 'run').click();
  await page.waitForFunction((id) => !document.getElementById(id + '-run').disabled, id);
  const text = await field(id, 'output').inputValue();
  const status = await field(id, 'status').textContent();
  assert.ok(text.length && status.includes('处理完成'), id + ' ' + status);
  assert.ok(await field(id, 'record-notebook').isEnabled(), id + ' 笔记租约');
  return text;
}
async function download(button) {
  const [file] = await Promise.all([page.waitForEvent('download'), button.click()]);
  const chunks = [];
  for await (const chunk of await file.createReadStream()) chunks.push(chunk);
  await file.delete();
  return Buffer.concat(chunks);
}
async function downloadPng(id) {
  const png = await download(field(id, 'png'));
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
  const pixels = await page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const { width, height } = image;
    // Preserve alpha when inspecting the download, even if the exporter is opaque.
    const ctx = new OffscreenCanvas(width, height).getContext('2d');
    ctx.drawImage(image, 0, 0);
    image.close();
    const rgba = ctx.getImageData(0, 0, width, height).data;
    let transparent = 0;
    let ink = false;
    for (let i = 0; i < rgba.length; i += 4) {
      if (rgba[i + 3] !== 255) transparent++;
      if (rgba[i] < 80 && rgba[i + 1] < 80 && rgba[i + 2] < 80) ink = true;
    }
    return { corner: [...rgba.subarray(0, 4)], transparent, ink };
  }, png.toString('base64'));
  assert.deepEqual(pixels.corner, [255, 255, 255, 255], id + ' 导出白底');
  assert.equal(pixels.transparent, 0, id + ' PNG 全图不透明');
  assert.ok(pixels.ink, id + ' PNG 保留深色图案');
  return png;
}
async function example(id) {
  await field(id, 'clear').click();
  await field(id, 'example').click();
  await page.waitForFunction((id) => document.getElementById(id + '-input').value.length > 0, id);
  return field(id, 'input').inputValue();
}
async function measure(id, width) {
  const problem = await page.locator('#panel-' + id).evaluate((el) => {
    const frame = el.querySelector('.codec-host');
    const rect = (s) => el.querySelector(s).getBoundingClientRect();
    const input = rect('.ui-conversion-input textarea'),
      output = rect('.ui-conversion-result textarea');
    const issues = [];
    const ids = [...frame.querySelectorAll('[id]')].map((n) => n.id);
    if (new Set(ids).size !== ids.length)
      issues.push('控件 id 重复 ' + ids.filter((id, i) => ids.indexOf(id) !== i).join(','));
    if (
      frame.scrollWidth > frame.clientWidth + 3 ||
      document.documentElement.scrollWidth > innerWidth + 3
    )
      issues.push('页面横向溢出 ' + frame.scrollWidth + '/' + frame.clientWidth);
    if (innerWidth >= 1280 && Math.abs(input.top - output.top) > 2)
      issues.push('输入输出错行 ' + input.top + '/' + output.top);
    return issues;
  });
  assert.deepEqual(problem, [], id + ' ' + width + ' ' + problem.join(' | '));
}

async function firstOpen() {
  const id = 'base128';
  await open(id, 'encode');
  const modules = await page.evaluate(() =>
    performance
      .getEntriesByType('resource')
      .filter((e) => e.name.includes('/puzzle-codecs/'))
      .map((e) => new URL(e.name).pathname.split('/puzzle-codecs/')[1]),
  );
  assert.ok(modules.includes('workbench.js') && modules.includes('byte-io.js'));
  assert.deepEqual(
    modules.filter((path) =>
      /^(?:tables\/|(?:keypad|eye-panel|drawing|engine|conversion|multibase|worker)\.js$)/.test(
        path,
      ),
    ),
    [],
  );
  console.log('首开编码页主线程资源', modules.join(', '));
  for (const width of [320, 380, 390]) {
    await page.setViewportSize({ width, height: 780 });
    await measure(id, width);
    const cols = await field(id, 'source').evaluate((el) => [
      el.offsetWidth,
      el.getBoundingClientRect().top,
      document.getElementById('base128-direction').getBoundingClientRect().top,
    ]);
    if (width <= 380) assert.ok(cols[0] > width * 0.65 && cols[1] > cols[2], cols.join('/'));
    else assert.equal(cols[1], cols[2]);
  }
  await page.setViewportSize({ width: 1440, height: 970 });
  assert.deepEqual(
    await field(id, 'option-chunk').evaluate((n) => {
      const start = n.value;
      n.stepUp();
      const next = n.valueAsNumber;
      n.value = '8';
      const wrong = n.validity.stepMismatch;
      n.value = start;
      return [n.step, next, wrong];
    }),
    ['7', 14, true],
  );
  await field(id, 'input').fill('OLDER');
  await open('base2048', 'encode');
  assert.equal(await field('base2048', 'input').inputValue(), 'OLDER');
  await field('base2048', 'input').fill('NEWER');
  await open(id, 'encode');
  assert.equal(await field(id, 'input').inputValue(), 'NEWER');
  await page.evaluate(async () => {
    (await import('./preferences.js')).setPreferences({ rememberParameters: true });
  });
  await select(id, 'source', 'file');
  await field(id, 'file').setInputFiles({
    name: 'old.bin',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from([0, 255]),
  });
  const store = 'arg.ui.tool-parameters.v1';
  assert.doesNotMatch(
    await page.evaluate((k) => localStorage.getItem(k) || '', store),
    /"base128-source":"file"/,
  );
  await select(id, 'source', 'text');
  assert.equal(await field(id, 'file').evaluate((n) => n.files.length), 0);
  await page.evaluate(
    (k) =>
      localStorage.setItem(
        k,
        JSON.stringify({
          'native:base128|': { 'base128-source': 'file', 'base128-option-chunk': 14 },
        }),
      ),
    store,
  );
  await page.reload();
  await field(id, 'run').waitFor({ state: 'visible' });
  assert.equal(await field(id, 'source').inputValue(), 'text');
  assert.equal(
    await field(id, 'option-chunk').inputValue(),
    '14',
    '仅排除文件来源，其他偏好仍正常恢复',
  );
  await page.evaluate(async (k) => {
    (await import('./preferences.js')).setPreferences({ rememberParameters: false });
    localStorage.removeItem(k);
  }, store);
  await select(id, 'direction', 'decode');
  await field(id, 'input').fill('保留原文');
  const busy = await field(id, 'example').evaluate((button) => {
    button.click();
    const stop = document.getElementById('base128-stop');
    const state = [button.disabled, document.getElementById('base128-run').disabled, stop.disabled];
    stop.click();
    return state;
  });
  assert.deepEqual(busy, [true, true, false]);
  assert.equal(await field(id, 'input').inputValue(), '保留原文');
  assert.ok(await field(id, 'example').isEnabled());
  const [worker] = await Promise.all([
    page.waitForEvent('worker', (w) => w.url().includes('/puzzle-codecs/worker.js')),
    example(id),
  ]);
  assert.ok(worker.url().endsWith('/puzzle-codecs/worker.js'));
  await convert(id);
  console.log('窄屏分栏、文件偏好、新草稿接管、示例 Worker 忙碌与取消通过');
}
async function inputFidelity() {
  // Use the actual panel controller before visiting this route. Playwright's
  // textarea.fill would already normalize the source and miss this regression.
  const state = await page.evaluate(async () => {
    const { mountWorkbench } = await import('./puzzle-codecs/workbench.js');
    const { codecTask } = await import('./puzzle-codecs/catalog.js');
    const panel = document.createElement('section'),
      body = document.createElement('div');
    panel.append(body);
    document.body.append(panel);
    try {
      const api = await mountWorkbench({ panel, body, task: codecTask('base36-bytes') });
      const get = (k) => panel.querySelector('#base36-bytes-' + k);
      api.adoptInput({ kind: 'text', source: 'text', text: 'A\r\nB\rC' });
      const raw = api.getInputModel().text;
      get('run').click();
      const end = performance.now() + 8000;
      while (get('run').disabled && performance.now() < end)
        await new Promise((r) => setTimeout(r, 20));
      const encoded = get('output').value;
      get('input').dispatchEvent(new Event('input', { bubbles: true }));
      const edited = api.getInputModel().text;
      api.adoptInput({ kind: 'bytes', source: 'result', bytes: Uint8Array.of(0, 255) });
      const bytes = [...api.getInputModel().bytes];
      const transfer = new DataTransfer();
      transfer.items.add(new File(['example'], 'replace.txt'));
      get('file').files = transfer.files;
      get('file').dispatchEvent(new Event('change', { bubbles: true }));
      const incoming = api.getInputModel().file.name;
      api.loadClue('73', {});
      const handoff = [
        get('file').files.length,
        api.getInputModel(),
        get('output').value,
        get('record-notebook').disabled,
      ];
      api.adoptInput({ kind: 'file', source: 'file', file: transfer.files[0] });
      api.adoptInput({ kind: 'text', source: 'base64', text: 'MDE=' });
      return { raw, encoded, edited, bytes, incoming, handoff, newValue: api.getInputModel() };
    } finally {
      panel.remove();
    }
  });
  assert.deepEqual(state, {
    raw: 'A\r\nB\rC',
    encoded: 0x410d0a420d43n.toString(36),
    edited: 'A\nB\nC',
    bytes: [0, 255],
    incoming: 'replace.txt',
    handoff: [0, { kind: 'text', source: 'text', text: '73' }, '', true],
    newValue: { kind: 'text', source: 'base64', text: 'MDE=' },
  });
  console.log('工作台实际转换保留 CRLF/CR，编辑、字节、文件与候选接管后来源互斥');
}
async function walkthrough() {
  for (const { id, group } of CODEC_TASKS) {
    try {
      await open(id);
      const input = await example(id);
      const output = await convert(id);
      await measure(id, 1440);
      if (id === 'base-padding') assert.match(output, /01000001/);
      if (id === 'noita-eyes') assert.equal(input, eyeSamples.E1);
      if (group === 'game-scripts') {
        const img = page.locator('#panel-' + id + ' .codec-extras img');
        await img.evaluate((node) => node.decode());
        assert.ok(await img.evaluate((el) => el.naturalWidth > 0));
        await downloadPng(id);
        if (['trunic', 'tuneic', 'animal-flute'].includes(id)) {
          const audio = page.locator('#panel-' + id + ' audio');
          await page.waitForFunction(
            (id) => document.querySelector('#panel-' + id + ' audio')?.duration > 0,
            id,
          );
          assert.ok((await audio.count()) === 1);
          const wave = await download(page.getByRole('button', { name: '下载 WAV', exact: true }));
          assert.equal(wave.subarray(0, 4).toString(), 'RIFF');
        }
      }
      await field(id, 'use').click();
      const round = await convert(id);
      await measure(id, 1440);
      if (id === 'base-padding') assert.equal(round, input);
      else if (id === 'fez') assert.equal(round, '[K/Q][U/V]IZ');
      else if (id === 'trunic' || id === 'tuneic')
        assert.equal(round.replace(/\s/g, ''), input.replace(/\s/g, ''));
      else assert.equal(round, input, id + ' 反向');
      await page.setViewportSize({ width: 360, height: 780 });
      await measure(id, 360);
      await page.setViewportSize({ width: 1440, height: 970 });
      console.log('双向与窄屏', id);
    } catch (e) {
      console.error(id, e.message);
      throw e;
    }
  }
}
async function checkArtwork() {
  const id = 'noita-eyes';
  const panel = page.locator('#panel-' + id);
  const count = await panel.evaluate(async (node) => {
    const { THEMES, setPreferences } = await import('./preferences.js');
    const pictures = [
      '.codec-pad img',
      '.codec-eye-panel .codec-array img',
      '.codec-extras .codec-array img',
    ].map((s) => node.querySelector(s));
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext('2d');
    for (const image of pictures) {
      await image.decode();
      ctx.clearRect(0, 0, 1, 1);
      ctx.drawImage(image, 0, 0);
      if (ctx.getImageData(0, 0, 1, 1).data[3] !== 0) throw Error('预览不透明 ' + image.alt);
    }
    let n = 0;
    try {
      for (const theme of Object.keys(THEMES))
        for (const colorMode of ['dark', 'light']) {
          setPreferences({ theme, colorMode });
          const root = document.documentElement.dataset;
          if (root.uiMode !== colorMode || root.uiTheme !== theme) throw Error(theme + ' 未应用');
          for (const image of pictures) {
            const style = getComputedStyle(image);
            if (
              style.backgroundColor !== 'rgba(0, 0, 0, 0)' ||
              style.filter.includes('invert') !== (colorMode === 'dark')
            )
              throw Error(
                theme + ' ' + colorMode + ' ' + style.backgroundColor + ' ' + style.filter,
              );
          }
          n++;
        }
    } finally {
      setPreferences({ theme: 'chronicle', colorMode: 'dark' });
    }
    return n;
  });
  assert.equal(count, 12);
  await page.keyboard.press('Tab');
  const fold = panel.locator('.codec-eye-panel .codec-fold summary').first();
  await fold.focus();
  assert.ok(
    await fold.evaluate(
      (n) =>
        n.matches(':focus-visible') &&
        parseFloat(getComputedStyle(n).outlineWidth) >= 2 &&
        n.offsetHeight >= 44,
    ),
  );
  const zoom = page.locator('#eye-preview-zoom');
  await page.setViewportSize({ width: 320, height: 780 });
  await zoom.click();
  assert.equal(await zoom.getAttribute('aria-pressed'), 'true');
  assert.equal(await zoom.textContent(), '适应宽度');
  assert.ok(
    await panel
      .locator('.codec-eye-panel .codec-unscaled')
      .evaluate((n) => n.scrollWidth > n.clientWidth),
  );
  await measure(id, 320);
  await zoom.click();
  assert.equal(await zoom.textContent(), '原始尺寸');
  await page.setViewportSize({ width: 1440, height: 970 });
  console.log('六套主题深浅色：键盘、输入预览和结果透明，折叠焦点、原始尺寸和适宽通过');
}
async function checkArtworkDownloads() {
  const svg = page.getByRole('button', { name: '下载 SVG', exact: true });
  for (const button of [svg, field('noita-eyes', 'png')])
    assert.equal(await button.getAttribute('data-variant'), 'quiet');
  assert.match((await download(svg)).toString(), /<rect width="100%" height="100%" fill="#ffffff"/);
}
async function checkRepeatedDrop(png) {
  await field('noita-eyes', 'input').evaluate((input, data) => {
    const buffer = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const file = new File([buffer], 'second.png', { type: 'image/png' });
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(file);
    input.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
  }, png.toString('base64'));
  assert.equal(await page.locator('dialog[aria-label="选择文件放入的位置"][open]').count(), 0);
  assert.equal(
    await page.locator('#eye-screenshot').evaluate((n) => n.files[0]?.name),
    'second.png',
  );
  console.log('白底 PNG／SVG 下载与展开后再次投放图片通过');
}
async function checkZoomNavigation() {
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: width === 320 ? 780 : 970 });
    for (const id of ['custom-base', 'base-padding', 'noita-eyes']) {
      await open(id);
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      );
    }
    await page.locator('#eye-preview-zoom').waitFor({ state: 'visible' });
    await field('noita-eyes', 'zoom').waitFor({ state: 'visible' });
  }
  assert.deepEqual(errors, []);
  console.log('眼睛阵列、自定义进制、补位检查切换与窗口缩放无布局循环告警');
}
async function readEyePng(name, expected) {
  const id = 'noita-eyes';
  const png = await downloadPng(id);
  const scan = page.locator('details').filter({ has: page.locator('#eye-screenshot') });
  await field(id, 'file').setInputFiles({ name: 'output.png', mimeType: 'image/png', buffer: png });
  assert.ok(await scan.evaluate((n) => n.open), '拖入图片后应直接显示阵列预览');
  assert.equal(
    await page.locator('#eye-screenshot').evaluate((n) => n.files[0]?.name),
    'output.png',
  );
  assert.equal(
    await page.locator('#eye-screenshot ~ [data-ui=file-name]').textContent(),
    'output.png',
  );
  if (name === 'E1') await checkRepeatedDrop(png);
  assert.equal(await field(id, 'input').inputValue(), expected, '先预览，读取前不覆盖手打材料');
  await page.locator('#eye-layout').selectOption('print', { force: true });
  await field(id, 'input').fill('');
  await page.locator('#eye-scan').click();
  await page.waitForFunction(() => !document.getElementById('noita-eyes-run').disabled);
  assert.equal(await field(id, 'input').inputValue(), expected, name + ' 导出 PNG 逐行读回');
}
async function eyes() {
  const id = 'noita-eyes';
  await open(id, 'decode');
  await field(id, 'input').fill('012\n120');
  const small = page.locator('.codec-eye-panel .codec-array img');
  assert.ok(
    await small.evaluate(async (n) => {
      await n.decode();
      return n.width === n.naturalWidth && n.naturalWidth > 0;
    }),
    '小阵列不强制放大',
  );
  assert.ok(await page.locator('#eye-preview-zoom').isHidden(), '未缩放的小图无需还原尺寸');
  for (const [name, rows] of Object.entries(eyeSamples)) {
    await page.locator('#eye-sample').selectOption(name, { force: true });
    await page.locator('#eye-insert').click();
    assert.equal(await field(id, 'input').inputValue(), rows);
    const out = await convert(id);
    assert.equal(out.endsWith(' '), name === 'W2');
    assert.ok((await page.locator('.codec-eye-panel').innerText()).includes('逐行一致'));
    if (name === 'E1') {
      await checkZoomNavigation();
      await checkArtwork();
      await field(id, 'zoom').click();
      assert.ok(await page.locator('.codec-unscaled').isVisible());
      await checkArtworkDownloads();
    }
    await readEyePng(name, rows);
  }
  console.log(
    '全部',
    Object.keys(eyeSamples).length,
    '组 Noita 原题 PNG 下载后由识别 Worker 逐行还原',
  );
  const expected = await field(id, 'input').inputValue();
  await field(id, 'input').fill(expected.slice(0, -1));
  assert.match(await page.locator('.codec-eye-panel').innerText(), /缺/);
  await field(id, 'clear').click();
  assert.equal(await page.locator('#eye-screenshot').inputValue(), '');
  assert.equal(
    await page.locator('#eye-screenshot ~ [data-ui=file-name]').textContent(),
    '尚未选择文件',
  );
  await page.locator('#panel-noita-eyes [data-puzzle-key="↑ 1"]').click();
  assert.equal(await field(id, 'input').inputValue(), '1');
}

async function desk() {
  const bytes = 'base36-bytes';
  await open(bytes, 'encode');
  await select(bytes, 'option-charset', 'latin1');
  await field(bytes, 'example').click();
  assert.equal(await field(bytes, 'input').inputValue(), 'Aé');
  await convert(bytes);
  await field(bytes, 'use').click();
  assert.equal(await convert(bytes), 'Aé');
  assert.deepEqual(await download(field(bytes, 'save')), Buffer.from([65, 233]));
  await open(bytes, 'encode');
  await select(bytes, 'option-charset', 'utf-8');
  await select(bytes, 'source', 'hex');
  await field(bytes, 'input').fill('0x0 0x1 0x2 0x3');
  await field(bytes, 'run').click();
  await field(bytes, 'status').filter({ hasText: '每字节需要两位' }).waitFor();
  assert.equal(await field(bytes, 'output').inputValue(), '');
  await field(bytes, 'input').fill('0x00 0x01 0x02 0x03');
  await convert(bytes);
  await field(bytes, 'use').click();
  await convert(bytes);
  assert.deepEqual(await download(field(bytes, 'save')), Buffer.from([0, 1, 2, 3]));
  const id = 'custom-base';
  await open(id, 'encode');
  await field(id, 'clear').click();
  await field(id, 'input').fill('丁甲乙丙甲丁甲');
  await select(id, 'order', 'freq');
  await field(id, 'extract').click();
  await page.getByRole('button', { name: '采用提取字表' }).click();
  assert.equal(await field(id, 'option-alphabet').inputValue(), '甲丁乙丙');
  await field(id, 'option-alphabet').fill('蓝天\n白云\n大地\n微风');
  await select(id, 'option-unit', 'words');
  await field(id, 'input').fill('迷雾🙂');
  await field(id, 'option-separator').fill('·');
  assert.match(await convert(id), /·/);
  await field(id, 'use').click();
  assert.equal(await convert(id), '迷雾🙂');
  assert.deepEqual(await download(field(id, 'save')), Buffer.from('迷雾🙂'));
  await select(id, 'format', 'hex');
  assert.match(await field(id, 'output').inputValue(), /e8 bf b7/i);
  await field(id, 'input').fill('不在表内');
  await field(id, 'run').click();
  await page.waitForFunction(() => !document.getElementById('custom-base-run').disabled);
  assert.equal(await field(id, 'output').inputValue(), '');
  assert.ok(await field(id, 'record-notebook').isDisabled());
  await select(id, 'option-unit', 'char');
  await select(id, 'order', 'first');
  await select(id, 'option-padType', 'auto');
  await field(id, 'option-separator').fill('|');
  await field(id, 'input').fill('春|夏|秋|冬');
  await field(id, 'extract').click();
  await page.getByRole('button', { name: '采用提取字表' }).click();
  assert.equal(await field(id, 'option-alphabet').inputValue(), '春夏秋冬');
  await convert(id);
  assert.deepEqual(await download(field(id, 'save')), Buffer.from([27]));
  await select(id, 'option-padType', 'none');
  await select(id, 'option-unit', 'emoji');
  await field(id, 'input').fill('🇨|🇳|🇺|🇸');
  await field(id, 'extract').click();
  await page.getByRole('button', { name: '采用提取字表' }).click();
  assert.equal(await field(id, 'option-unit').inputValue(), 'words');
  assert.equal(await field(id, 'option-alphabet').inputValue(), '🇨\n🇳\n🇺\n🇸');
  await convert(id);
  assert.deepEqual(await download(field(id, 'save')), Buffer.from([27]));
  await select(id, 'option-unit', 'char');
  await field(id, 'option-alphabet').fill('春夏秋冬');
  await field(id, 'option-separator').fill('');

  await open('base128', 'decode');
  assert.equal(
    await field('base128', 'option-variant').inputValue(),
    'auto',
    '首次解码可自动比较实现',
  );
  await select('base128', 'direction', 'encode');
  await field('base128', 'input').fill('@@@@@@');
  assert.equal(await convert('base128'), 'WG842106');
  await field('base128', 'use').click();
  assert.equal(await field('base128', 'option-variant').inputValue(), 'latin');
  assert.equal(await convert('base128'), '@@@@@@');
  assert.deepEqual(await download(field('base128', 'save')), Buffer.from('@@@@@@'));
  await open('base2048', 'encode');
  await open('base128', 'decode');
  assert.equal(await field('base128', 'input').inputValue(), 'WG842106');
  assert.equal(await field('base128', 'option-variant').inputValue(), 'latin');
  await field('base128', 'input').fill('cÏgrY5aÄ0');
  assert.equal(await field('base128', 'option-variant').inputValue(), 'auto');
  await select('base128', 'direction', 'encode');
  await select('base128', 'direction', 'decode');
  assert.equal(await field('base128', 'option-variant').inputValue(), 'auto');
  await field('base128', 'input').fill('cÏgrY5aÄ0');
  assert.equal(await convert('base128'), 'MISTARG');
  await field('base128', 'use').click();
  await select('base128', 'option-variant', 'cyrillic');
  await field('base128', 'input').fill('MISTARGMISTARG!');
  await convert('base128');
  const blocks = await download(
    page.getByRole('button', { name: '下载 rpuntaie 分块文件', exact: true }),
  );
  assert.equal(
    blocks.toString('latin1'),
    '# vim: fileencoding=iso-8859-5\n\ncÏgrY5aÄ\ncÏgrY5aÄ\nG11',
  );
  await select('base128', 'direction', 'decode');
  assert.equal(
    await field('base128', 'option-variant').inputValue(),
    'cyrillic',
    '用户手动指定字表后应保留',
  );
  await field('base128', 'file').setInputFiles({
    name: 'original.b128',
    mimeType: 'application/octet-stream',
    buffer: blocks,
  });
  assert.equal(await convert('base128'), 'MISTARGMISTARG!');
  await select('base128', 'option-variant', 'auto');
  await select('base128', 'direction', 'encode');
  await select('base128', 'direction', 'decode');
  assert.equal(await field('base128', 'option-variant').inputValue(), 'auto');
  await open('ecoji', 'decode');
  assert.equal(await field('ecoji', 'option-version').inputValue(), 'auto');
  await select('ecoji', 'direction', 'encode');
  await select('ecoji', 'source', 'text');
  await field('ecoji', 'input').fill('迷雾');
  await convert('ecoji');
  await field('ecoji', 'use').click();
  assert.equal(await field('ecoji', 'option-version').inputValue(), '2');
  assert.equal(await convert('ecoji'), '迷雾');
  await field('ecoji', 'clear').click();
  assert.equal(await field('ecoji', 'option-version').inputValue(), 'auto');
  await open('base16384', 'encode');
  await field('base16384', 'file').setInputFiles({
    name: 'all.bin',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(Array.from({ length: 256 }, (_, i) => i)),
  });
  assert.equal(await field('base16384', 'source').inputValue(), 'file');
  await convert('base16384');
  await field('base16384', 'use').click();
  await convert('base16384');
  assert.deepEqual(
    await download(field('base16384', 'save')),
    Buffer.from(Array.from({ length: 256 }, (_, i) => i)),
  );
  await open('proquint', 'decode');
  await open('base16384', 'decode');
  assert.ok(await field('base16384', 'record-notebook').isEnabled(), '切离后保留结果');
  await field('base16384', 'input').fill('慒挵弅恇');
  assert.equal(await convert('base16384'), 'MISTARG');
  await field('base16384', 'record-notebook').click();
  await page.locator('#notebook-capture-save:enabled').click();
  await page.waitForFunction(
    () => document.querySelector('#notebook-capture-status').textContent === '已加入笔记本',
  );
  await page.keyboard.press('Escape');
  const notes = await page.evaluate(async () => {
    const { createNotebookStore } = await import('./notebook/store.js');
    const store = createNotebookStore();
    try {
      return await store.list();
    } finally {
      await store.close();
    }
  });
  assert.match(JSON.stringify(notes), /MISTARG/, '实际保存的笔记应含解码文字');
  await field('base16384', 'input').evaluate((el) => {
    const button = document.querySelector('#base16384-run');
    button.click();
    document.querySelector('#base16384-stop').click();
    el.value = '替换材料';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  assert.equal(await field('base16384', 'output').inputValue(), '');
  assert.ok(await field('base16384', 'record-notebook').isDisabled());
}
async function dropFile() {
  const id = 'base2048';
  await open(id, 'encode');
  await field(id, 'clear').click();
  const path = fileURLToPath(new URL('../public/licenses/puzzle-codecs/r128.txt', import.meta.url));
  const cdp = await page.context().newCDPSession(page);
  try {
    const target = field(id, 'input');
    await target.scrollIntoViewIfNeeded();
    const rect = await target.boundingBox();
    for (const type of ['dragEnter', 'dragOver', 'drop']) {
      await cdp.send('Input.dispatchDragEvent', {
        type,
        x: rect.x + 12,
        y: rect.y + 12,
        data: { items: [], files: [path], dragOperationsMask: 1 },
      });
    }
    await page.waitForFunction(() => document.getElementById('base2048-source').value === 'file');
    await convert(id);
    await field(id, 'use').click();
    await convert(id);
    assert.deepEqual(await download(field(id, 'save')), await readFile(path));
  } finally {
    await cdp.detach();
  }
}
async function keys() {
  for (const [id, key, expected] of [
    ['noita-runes', 'A', 'A'],
    ['fez', 'K/Q', '[K/Q]'],
    ['dni', '4', '4'],
    ['galactic', 'L', 'L'],
    ['animal-flute', '↘', '2'],
  ]) {
    await open(id, 'decode');
    await field(id, 'clear').click();
    await page.locator('#panel-' + id + ' [data-puzzle-key="' + key + '"]').click();
    assert.equal(await convert(id), expected);
  }
  await open('dni', 'decode');
  await field('dni', 'input').fill('1 2');
  assert.equal(await convert('dni'), '27');
  await page.locator('#panel-dni [data-puzzle-key="3"]').click();
  assert.equal(await convert('dni'), '678');
  await open('fez', 'encode');
  for (const [mode, text, expected] of [
    ['moves', '上右下', '上右'],
    ['numbers', '0,10,3', '0,10'],
    ['letters', '[K/Q][U/V]', '[K/Q]'],
  ]) {
    await select('fez', 'option-fezSet', mode);
    await field('fez', 'input').fill(text);
    await convert('fez');
    await page.locator('#panel-fez').getByRole('button', { name: '撤回末格' }).click();
    assert.equal(await field('fez', 'input').inputValue(), expected);
    assert.ok(await field('fez', 'save').isDisabled());
    await convert('fez');
  }
  await open('trunic', 'encode');
  await field('trunic', 'input').fill('/s/');
  await convert('trunic');
  await field('trunic', 'use').click();
  assert.equal(await convert('trunic'), 's');
  await open('trunic', 'decode');
  await field('trunic', 'clear').click();
  const rune = page.locator('#panel-trunic');
  await rune.locator('[data-puzzle-key="右上"]').click();
  await rune.getByRole('button', { name: '录入符文' }).click();
  assert.equal(await convert('trunic'), 'aɪ');
  await open('tuneic', 'decode');
  await field('tuneic', 'clear').click();
  for (const name of ['1', '2'])
    await page.locator('#panel-tuneic').getByRole('button', { name, exact: true }).click();
  assert.equal(await convert('tuneic'), 's');
}
async function byteChains() {
  const chains = await page.evaluate(async () => {
    const { createAnalysisSession } = await import('./clue-analysis/session.js');
    const { codecAdapters } = await import('./clue-analysis/codec-adapters.js');
    const { cyberChefAdapter } = await import('./clue-analysis/chef-adapter.js');
    const { chefPuzzleAdapters } = await import('./clue-analysis/chef-puzzle-adapters.js');
    const { convertPuzzle } = await import('./puzzle-codecs/engine.js');
    const chef = cyberChefAdapter({ textOnly: true });
    const charset = chefPuzzleAdapters(chef).find((a) => a.id === 'character-encodings');
    const test = createAnalysisSession({
      adapters: [...codecAdapters(), { ...chef, accepts: ['bytes'] }, charset],
      limits: {
        depth: 2,
        attempts: 512,
        proposals: 512,
        nodes: 512,
        totalMs: 80000,
        taskMs: 18000,
      },
    });
    const gzip = new Uint8Array(
      await new Response(
        new Blob(['MIST-TEST']).stream().pipeThrough(new CompressionStream('gzip')),
      ).arrayBuffer(),
    );

    const rows = [];
    try {
      for (const id of ['base16384', 'base32768', 'ecoji', 'multibase']) {
        for (const [bytes, expected, op] of [
          [Uint8Array.of(196, 227, 186, 195), '你好', 'Decode text'],
          [gzip, 'MIST-TEST', 'Gunzip'],
        ]) {
          const { text } = await convertPuzzle({ id, bytes, options: { prefix: 'f' } });
          const report = await test.analyze({ type: 'text', text });
          const first = report.edges.find((e) => e.adapter === 'codec/' + id);
          const artifact = report.nodes[first?.to]?.artifact;
          const second = report.edges.find(
            (e) =>
              e.from === first?.to &&
              report.nodes[e.to]?.artifact?.text === expected &&
              e.step.params?.recipe?.[0]?.op === op,
          );
          if (
            report.errors.length ||
            report.limits.some((l) => l !== 'depth') ||
            !second ||
            artifact?.type !== 'bytes' ||
            artifact.bytes.length !== bytes.length ||
            !bytes.every((v, i) => artifact.bytes[i] === v)
          )
            throw Error([id, op, JSON.stringify(report.errors), report.limits].join(' '));
          rows.push([id, op, expected].join(' → '));
        }
      }
      return rows;
    } finally {
      test.dispose();
    }
  });
  assert.equal(chains.length, 8);
  console.log('原始字节链', chains.join(' / '));
}
async function clues() {
  // Exercise the real worker pool for all new paths independently of other engines.
  const trials = await page.evaluate(async () => {
    const { CODEC_TASKS } = await import('./puzzle-codecs/catalog.js');
    const { codecAdapters } = await import('./clue-analysis/codec-adapters.js');
    const { createAnalysisSession } = await import('./clue-analysis/session.js');
    const { convertPuzzle } = await import('./puzzle-codecs/engine.js');
    const session = createAnalysisSession({
      adapters: codecAdapters(),
      limits: { depth: 1, attempts: 60, proposals: 32, taskMs: 8000 },
    });
    const samples = {
      tuneic: 'mɪst',
      trunic: 'mɪst',
      dni: '2026',
      'animal-flute': '12345678',
      proquint: 'MIST',
      'base-padding': 'TQ== TQ==',
    };
    const outputs = {
      tuneic: 'mɪ s t',
      trunic: 'mɪ s t',
      'animal-flute': '1 2 3 4 5 6 7 8',
      'base-padding': 'A',
    };
    const hits = [];
    for (const { id } of CODEC_TASKS) {
      const original = samples[id] || 'MISTARG';
      const options = {
        secret: 'A',
        format: 'base64',
        prefix: 'f',
        alphabet: '天地玄黄宇宙洪荒',
        policy: 'ten',
      };
      const encoded = await convertPuzzle({ id, text: original, options });
      const prefix = ['custom-base', 'base36-bytes'].includes(id)
        ? [{ adapter: 'codec/' + id, params: { options } }]
        : undefined;
      const report = await session.analyze({ type: 'text', text: encoded.text }, { prefix });
      if (
        report.errors.length ||
        !report.edges.some(
          (e) =>
            e.adapter === 'codec/' + id &&
            report.nodes[e.to]?.artifact?.text === (outputs[id] || original),
        )
      )
        throw Error(id + ' ' + JSON.stringify(report.errors));
      hits.push(id);
    }
    return hits;
  });
  assert.equal(trials.length, 25);
  await chooseNativeTask(page, 'native:cipher-detect');
  const input = field('analysis', 'input');
  const candidates = page.locator('#analysis-candidates button');
  async function analyze(source, depth) {
    await select('analysis', 'depth', depth);
    await input.fill(source);
    await field('analysis', 'magic').click();
    await page.waitForFunction(() => !document.getElementById('analysis-magic').disabled, null, {
      timeout: 60000,
    });
  }
  await analyze('fc4e3bac3', '2');
  const chinese = candidates.filter({ has: page.locator('span', { hasText: /^你好$/ }) });
  assert.equal(await chinese.count(), 1, '首批候选应能看到 Multibase 继续解出 GBK 的中文结果');
  await chinese.click();
  assert.equal(await field('analysis', 'output').inputValue(), '你好');
  assert.ok(await page.locator('[data-clue-open="native:multibase"]').isVisible());
  await analyze('慒挵弅恇', '1');
  await candidates.filter({ hasText: 'MISTARG' }).first().click();
  assert.equal(await field('analysis', 'output').inputValue(), 'MISTARG');
  await page.locator('[data-clue-open="native:base16384"]').click();
  await page.waitForFunction(
    () =>
      !document.getElementById('panel-base16384').hidden &&
      document.getElementById('base16384-input').value === '慒挵弅恇',
  );
  assert.equal(await field('base16384', 'direction').inputValue(), 'decode');
  assert.equal(await convert('base16384'), 'MISTARG');
  await chooseNativeTask(page, 'native:cipher-detect');
  const known = page
    .locator('details')
    .filter({ has: page.locator('#analysis-conditional-operation') });
  if (!(await known.evaluate((n) => n.open))) await known.locator('summary').first().click();
  await select('analysis', 'depth', '2');
  await select('analysis', 'conditional-operation', 'codec/custom-base');
  await field('analysis-codec', 'alphabet').fill('晨午晚夜');
  await input.fill('午晨晨午');
  await known.getByRole('button', { name: '按这些条件解码并继续分析' }).click();
  await page.waitForFunction(() => !document.getElementById('analysis-magic').disabled, null, {
    timeout: 60000,
  });
  assert.match(await candidates.first().innerText(), /自定义 Base-N/);
  assert.ok((await candidates.count()) > 1, '保留后续候选');
  assert.equal(await field('analysis', 'output').inputValue(), 'A');
  await page.evaluate(() => {
    window.codecNavigationPayloads = [];
    for (const name of ['arg:opencapability', 'arg:panelchange'])
      document.addEventListener(name, (e) =>
        window.codecNavigationPayloads.push(JSON.stringify(e.detail)),
      );
  });
  await page.locator('[data-clue-open="native:custom-base"]').click();
  await page.waitForFunction(
    () => document.getElementById('custom-base-input')?.value === '午晨晨午',
  );
  assert.equal(await field('custom-base', 'option-alphabet').inputValue(), '晨午晚夜');
  assert.equal(await convert('custom-base'), 'A');
  assert.ok(!decodeURIComponent(page.url()).includes('晨'));
  const navigation = await page.evaluate(() => window.codecNavigationPayloads);
  assert.ok(navigation.length > 0, '导航已完成');
  assert.ok(
    navigation.every((json) => !json.includes('晨') && !json.includes('午')),
    '全局事件不得包含题面或字表',
  );
  console.log('分析 Worker 25 项，自动与已知条件，带参与原文跳转通过');
}
try {
  // Set this before navigation so the startup graph cannot fill the browser's
  // default resource buffer and hide accidentally eager imports.
  await page.addInitScript(() => {
    performance.setResourceTimingBufferSize(5000);
    // Chromium reports resize loops as Window ErrorEvents without a JS exception.
    window.addEventListener('error', (event) => {
      if (event.message?.startsWith('ResizeObserver loop'))
        console.error(location.hash, event.message);
    });
  });
  await page.goto(site.base);
  await page.waitForFunction(
    () => document.documentElement.dataset.startupState === 'ready',
    null,
    { timeout: 60000 },
  );
  const initial = await page.evaluate(
    () =>
      performance
        .getEntriesByType('resource')
        .filter((e) => e.name.includes('/puzzle-codecs/tables/')).length,
  );
  assert.equal(initial, 0, '冷启动不应下载游戏字库或编码数据表');
  await firstOpen();
  await inputFidelity();
  await open('fez', 'encode');
  const gameScripts = await page.evaluate(() =>
    performance
      .getEntriesByType('resource')
      .map((e) => new URL(e.name).pathname)
      .filter((path) => path.startsWith('/puzzle-codecs/')),
  );
  assert.ok(gameScripts.includes('/puzzle-codecs/keypad.js'));
  assert.ok(
    !gameScripts.includes('/puzzle-codecs/eye-panel.js'),
    '普通游戏文字工具不载入 Noita 专用面板',
  );
  await page.goto('about:blank');
  await page.goto(site.base);
  await page.waitForFunction(
    () => document.documentElement.dataset.startupState === 'ready',
    null,
    { timeout: 60000 },
  );
  await walkthrough();
  await eyes();
  await desk();
  await dropFile();
  await keys();
  await byteChains();
  await clues();
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await site.close();
}
