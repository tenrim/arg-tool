import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { startBrowserTestSite } from './browser-test-site.mjs';
import { unzipSync } from '../public/vendor/round2/fflate.js';
import { PDFDocument, PDFName, PDFString, rgb } from '../public/vendor/document-tools/pdf-lib.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const site = await startBrowserTestSite(),
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const page = await browser.newPage({
  viewport: { width: Number(process.env.MATERIAL_VIEWPORT || 1280), height: 850 },
});
const pageErrors = [];
const uploads = [];
page.on('request', (request) => {
  if (['POST', 'PUT', 'PATCH'].includes(request.method()))
    uploads.push(new URL(request.url()).pathname);
});
page.setDefaultTimeout(10000);
page.on('pageerror', (error) => pageErrors.push(error.message));
const route = async (hash) => {
  await page.goto(site.base + '/#' + hash);
  await page.waitForFunction(
    () =>
      document.documentElement.dataset.startupState === 'ready' &&
      !document.getElementById('app-startup'),
  );
};
const section = async (name) => {
  const s = page.locator('summary:visible').filter({ hasText: name }).first();
  await s.waitFor();
  const d = s.locator('..');
  assert(await d.evaluate((e) => e.open), name + ' 应直接显示');
  return d;
};
const pick = (file, mime, buffer) => ({ name: file, mimeType: mime, buffer: Buffer.from(buffer) });
const save = async (button) => {
  const [d] = await Promise.all([page.waitForEvent('download'), button.click()]);
  return new Uint8Array(await readFile(await d.path()));
};
async function run(d, label) {
  await d.getByRole('button', { name: label, exact: true }).click();
  const status = d.locator('[data-ui="status"]').first();
  await page.waitForFunction(
    (el) => ['success', 'error'].includes(el.dataset.state),
    await status.elementHandle(),
    { timeout: 30000 },
  );
  assert.equal(await status.innerText(), '处理完成。', label + ' · ' + (await status.innerText()));
}
try {
  async function search(term, capability) {
    await route('home');
    await page.locator('#workspace-search-input').fill(term);
    const first = page.locator('.workspace-search-popover [role=option]').first();
    await first.waitFor();
    assert.equal(await first.getAttribute('data-capability'), capability, term);
    await first.click();
  }
  await search('文件夹去重', 'native:file-batch');
  const png = Buffer.from(
    await page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 11;
      c.height = 7;
      const g = c.getContext('2d');
      g.fillStyle = 'red';
      g.fillRect(0, 0, 5, 7);
      return c.toDataURL().split(',')[1];
    }),
    'base64',
  );
  const batch = page.locator('#panel-file-batch'),
    pickBatch = batch.locator('input[type=file]').first();
  async function returnToBatch() {
    await route('home');
    await page.locator('#panel-home:visible').waitFor();
    await page.goBack();
    await batch.waitFor();
  }
  assert.equal(await batch.locator('#file-batch-operation').inputValue(), 'folder');
  await pickBatch.setInputFiles([pick('A.png', 'image/png', png), pick('B.png', 'image/png', png)]);
  const folder = await section('文件夹去重与批量改名');
  await folder.getByRole('textbox').fill('图-{n}{ext}');
  await run(folder, '预览文件清单');
  const zip = unzipSync(await save(folder.getByText('下载处理后文件夹 ZIP')));
  assert.deepEqual(Buffer.from(zip['文件/图-001.png']), png);
  assert.equal(JSON.parse(new TextDecoder().decode(zip['映射.json']))[1].duplicate, true);
  await returnToBatch();
  assert.deepEqual(unzipSync(await save(folder.getByText('下载处理后文件夹 ZIP'))), zip);
  const start = folder.locator('input[type=number]');
  await start.fill('');
  await start.pressSequentially('1e');
  assert.ok(await start.evaluate((field) => field.validity.badInput));
  await folder.getByRole('button', { name: '预览文件清单' }).click();
  await folder.locator('[data-ui=status][data-state=error]').waitFor();
  assert.match(await folder.innerText(), /起始序号需为非负整数/);
  assert.equal(await folder.getByText('下载处理后文件夹 ZIP').count(), 0);
  await start.fill('0');
  await run(folder, '预览文件清单');
  assert.match(await folder.innerText(), /图-000\.png/);
  const operation = batch.locator('#file-batch-operation');
  const quality = batch.locator('#file-batch-quality');
  await operation.selectOption('image-jpeg');
  await quality.fill('');
  await operation.selectOption('image-png');
  assert.ok(await quality.isHidden());
  await batch.locator('#file-batch-run').click();
  await batch.locator('#file-batch-status').filter({ hasText: '成功 2 / 2' }).waitFor();
  const converted = await save(batch.getByRole('button', { name: '下载', exact: true }).first());
  assert.equal(Buffer.from(converted).toString('ascii', 1, 4), 'PNG');
  await operation.selectOption('image-webp');
  assert.ok(await quality.isVisible());
  await batch.locator('#file-batch-run').click();
  await batch.locator('#file-batch-status').filter({ hasText: '成功 0 / 2' }).waitFor();
  assert.match(await batch.innerText(), /质量须为/);
  await search('图片联系表', 'native:file-batch');
  await batch.locator('summary').filter({ hasText: '图片联系表' }).waitFor();
  assert.equal(await batch.locator('#file-batch-operation').inputValue(), 'contact');
  await pickBatch.setInputFiles([pick('A.png', 'image/png', png), pick('B.png', 'image/png', png)]);
  const sheet = await section('图片联系表');
  await run(sheet, '生成带文件名的联系表');
  assert.equal((await save(sheet.getByText('下载联系表 PNG')))[1], 80);
  await sheet.getByText('查看选中项').click();
  assert.deepEqual(Buffer.from(await save(sheet.getByText('下载原图'))), png);
  await returnToBatch();
  assert.ok(
    await sheet.locator('img').evaluate((node) => node.complete && node.naturalWidth === 11),
  );
  assert.deepEqual(Buffer.from(await save(sheet.getByText('下载原图'))), png);
  await sheet.locator('input[type=number]').fill('2');
  assert.equal(await sheet.getByText('下载联系表 PNG').count(), 0);
  console.log('PASS folder and image sheet');
  await search('网格切图', 'native:fragments');
  const grid = await section('按网格切分图片');
  await grid.locator('input[type=file]').setInputFiles(pick('a.png', 'image/png', png));
  await run(grid, '预览并切分');
  const tiles = unzipSync(await save(grid.getByText('下载网格碎片 ZIP')));
  assert.equal(Object.keys(tiles).length, 9);
  assert.equal(
    new DataView(tiles['R03-C03.png'].buffer, tiles['R03-C03.png'].byteOffset).getUint32(16),
    4,
  );
  await grid.getByText('添加到当前拼接台').click();
  await page.waitForFunction(() => document.querySelector('#frag-select').options.length === 9);
  console.log('PASS grid and board');
  await search('CSV 表格分析', 'topic:table-data');
  const csv = await section('CSV 表格分析');
  await page.locator('textarea.ct-input:visible').fill('id,name\n001,"A,B"\n001,"A,B"\n002,\n');
  await run(csv, '分析当前输入');
  await csv.getByLabel('整行去重').check();
  let csvOut = new TextDecoder().decode(await save(csv.getByText('导出当前 CSV')));
  assert.match(csvOut, /001,"A,B"/);
  assert.equal(csvOut.split('001').length, 2);
  console.log('PASS CSV');
  await search('字体预览', 'native:character-tables');
  const font = await section('自定义字体与字形表');
  await font
    .locator('input[type=file]')
    .setInputFiles('public/vendor/graphics/excalidraw/fonts/Assistant/Assistant-Regular.woff2');
  await run(font, '读取字体');
  assert.match(new TextDecoder().decode(await save(font.getByText('下载完整码点表'))), /U\+0041/);
  console.log('PASS WOFF2 font');
  await search('SVG', 'native:image');
  const external = [];
  await page.route('https://example.invalid/**', async (route) => {
    external.push(route.request().url());
    await route.abort();
  });
  await page
    .locator('#image-input')
    .setInputFiles(
      pick(
        'map.svg',
        'image/svg+xml',
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 30"><g id="clue"><rect x="25" width="10" height="10"/></g><text x="2" y="10">MIST</text><image id="external" href="https://example.invalid/preview.png"/></svg>',
      ),
    );
  const svg = await section('SVG 图层与结构检查');
  await run(svg, '查看 SVG 结构');
  await svg.getByRole('button', { name: /rect.*超出画框/ }).click();
  assert.equal(await svg.getByRole('button', { name: /image.*仅结构.*external/ }).count(), 1);
  assert.deepEqual(external, []);
  console.log('PASS SVG');
  const doc = await PDFDocument.create();
  const first = doc.addPage([140, 100]);
  doc.setTitle('Archive 0012');
  const xmp =
    '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" /></rdf:RDF></x:xmpmeta>';
  doc.catalog.set(
    PDFName.of('Metadata'),
    doc.context.register(doc.context.stream(xmp, { Type: 'Metadata', Subtype: 'XML' })),
  );
  first.node.addAnnot(
    doc.context.register(
      doc.context.obj({
        Type: 'Annot',
        Subtype: 'Link',
        Rect: [0, 0, 16, 12],
        A: { S: 'URI', URI: PDFString.of('https://example.org/clue') },
      }),
    ),
  );
  first.drawText('MIST-123', { x: 5, y: 56, size: 12, color: rgb(0, 0, 0) });
  first.drawImage(await doc.embedPng(png), { x: 12, y: 14, width: 11, height: 7 });
  doc.addPage([160, 100]);
  await doc.attach(Uint8Array.of(1, 2, 3), 'clue.bin');
  const pdf = pick('source.pdf', 'application/pdf', await doc.save());
  await search('PDF 提取', 'native:forensics-pdfinfo');
  const pdfPanel = page.locator('#panel-forensics-pdfinfo');
  await pdfPanel.locator('input[type=file]').first().setInputFiles(pdf);
  const location = pdfPanel.locator('#pdfinfo-location');
  assert.equal(await location.inputValue(), 'local');
  const infoMode = pdfPanel.locator('select').filter({ has: page.locator('option[value="box"]') });
  assert.equal(await infoMode.inputValue(), 'extract');
  for (const [mode, expected] of [
    ['default', /页数：2[\s\S]*标题：Archive 0012/],
    ['box', /第 2 页[\s\S]*MediaBox  0  0  160  100/],
    ['meta', /<rdf:RDF/],
    ['url', /第 1 页  https:\/\/example.org\/clue/],
  ]) {
    await infoMode.selectOption(mode, { force: true });
    await pdfPanel.getByRole('button', { name: '读取 PDF 信息', exact: true }).click();
    const report = pdfPanel.getByLabel('PDF 信息', { exact: true });
    await report.waitFor();
    assert.match(await report.inputValue(), expected);
  }
  assert.deepEqual(uploads, []);
  await location.selectOption('server', { force: true });
  assert.equal(await infoMode.locator('option[value=extract]').count(), 0);
  await pdfPanel.getByText('上传并用 Poppler 读取', { exact: true }).click();
  await pdfPanel.getByText('服务器分析服务尚未启用，本地工具仍可使用', { exact: true }).waitFor();
  assert.deepEqual(uploads, ['/api/forensics/run']);
  await location.selectOption('local', { force: true });
  await pdfPanel.getByRole('button', { name: '读取 PDF 信息', exact: true }).click();
  await pdfPanel.getByLabel('PDF 信息', { exact: true }).waitFor();
  await infoMode.selectOption('extract');
  assert.equal(await pdfPanel.locator('summary').filter({ hasText: 'PDF 本地提取' }).count(), 0);
  await pdfPanel.getByRole('button', { name: '提取文字、图片和附件', exact: true }).click();
  const contents = unzipSync(await save(pdfPanel.getByText('下载全部提取结果 ZIP')));
  assert.match(new TextDecoder().decode(contents['第1页/文字.txt']), /MIST-123/);
  assert.deepEqual(contents['附件/1-clue.bin'], Uint8Array.of(1, 2, 3));
  assert(Object.keys(contents).some((x) => x.includes('解码图像')));
  assert(Object.keys(contents).some((x) => x.includes('原始图像流')));
  assert(await pdfPanel.getByText(/没有可提取的文字层/).isVisible());
  assert.equal(
    (await save(pdfPanel.getByRole('button', { name: '下载整页渲染 PNG' }).first()))[1],
    80,
  );
  console.log('PASS PDF extraction');
  await search('PDF 页面比较', 'native:file-versions');
  const versions = page.locator('#panel-file-versions input[type=file]:not([webkitdirectory])');
  await versions.nth(0).setInputFiles(pdf);
  await versions.nth(1).setInputFiles(pdf);
  const compare = await section('PDF 页面视觉比较');
  await compare.getByLabel('新版页码').fill('2');
  for (const mode of ['side', 'overlay', 'difference', 'blink']) {
    await compare.locator('select').selectOption(mode, { force: true });
    await run(compare, '比较选定页面');
    assert.equal((await save(compare.getByText('下载当前视图 PNG')))[1], 80);
  }
  await compare.locator('canvas').evaluate((sheet) => {
    const encode = sheet.toBlob.bind(sheet);
    sheet.toBlob = (callback, type) =>
      encode((blob) => (window.finishComparison = () => callback(blob)), type);
  });
  await compare.getByText('下载当前视图 PNG').click();
  await page.waitForFunction(() => !!window.finishComparison);
  await compare.getByLabel('新版页码').fill('1');
  assert.equal(await compare.locator('canvas').count(), 0);
  const staleDownload = await page.evaluate(async () => {
    const click = HTMLAnchorElement.prototype.click;
    let requested = false;
    HTMLAnchorElement.prototype.click = function () {
      if (this.download === 'PDF页面比较.png') requested = true;
      else click.call(this);
    };
    try {
      window.finishComparison();
      await Promise.resolve();
      return requested;
    } finally {
      HTMLAnchorElement.prototype.click = click;
      delete window.finishComparison;
    }
  });
  assert.equal(staleDownload, false);
  console.log('PASS PDF compare');
  await search('视频联系表', 'topic:video');
  const video = execFileSync('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'testsrc=s=32x32:r=2:d=2',
    '-c:v',
    'libvpx',
    '-f',
    'webm',
    'pipe:1',
  ]);
  await page.locator('#video-file').setInputFiles(pick('counter.webm', 'video/webm', video));
  await page.locator('#video-range').selectOption('clip', { force: true });
  await page.locator('#video-duration').fill('2');
  await page.locator('#video-run-sheet').click();
  await page.locator('summary').filter({ hasText: '视频帧时间联系表' }).waitFor({ timeout: 90000 });
  const frames = await section('视频帧时间联系表');
  assert.equal((await save(frames.getByText('下载联系表 PNG')))[1], 80);
  await frames.locator('select').selectOption('1', { force: true });
  await frames.getByText('查看选中项').click();
  await page.waitForFunction(() => {
    const v = document.querySelector('.material-workspace video');
    return v && Math.abs(v.currentTime - 1) < 0.1;
  });
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(uploads, ['/api/forensics/run']);
  console.log('PASS video sheet and seek');
} catch (error) {
  console.error(
    '当前路由',
    page.url(),
    '启动状态',
    await page.locator('html').getAttribute('data-startup-state'),
    '页面异常',
    pageErrors,
  );
  throw error;
} finally {
  await browser.close();
  await site.close();
}
