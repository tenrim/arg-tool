import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { unzipSync } from '../public/vendor/round2/fflate.js';
import { createRequire } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';
import {
  jpeg,
  thumbnail,
  xmp,
  withAttachments,
  withPngXmp,
  wideStrings,
} from '../tests/fixtures/image-survey.mjs';
import { chooseNativeTask } from './browser-navigation.mjs';
import { startBrowserTestSite } from './browser-test-site.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const site = await startBrowserTestSite({ env: { ...process.env, FORENSICS_ENABLED: '1' } });
const browser = await chromium.launch({
  downloadsPath: resolve('.tmp-expansion-tests/image-survey-live'),
  executablePath: process.env.CHROMIUM_PATH || undefined,
});
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(site.base);
  await chooseNativeTask(page, 'native:forensics-image-survey');
  const panel = page.locator('#panel-forensics-image-survey');
  if (process.argv.includes('--jpeg')) await checkJpeg(page, panel);
  else await checkPng(page, panel);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await site.close();
}

async function checkPng(page, panel) {
  const data = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 16;
    c.getContext('2d').fillRect(0, 0, 8, 8);
    return c.toDataURL().split(',')[1];
  });
  const clue = 'MIST_IMAGE_SURVEY_PROOF';
  const testXmp = process.argv.includes('--xmp');
  const png = Buffer.from(data, 'base64');
  const buffer = Buffer.concat([testXmp ? withPngXmp(png) : png, Buffer.from(clue)]);
  await panel
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'fixture.jpg', mimeType: 'image/jpeg', buffer });
  await panel.locator('select').selectOption('deep');
  await panel.getByRole('button', { name: '上传并分析图片' }).click();
  await panel.getByText(/^PNG · \d+ 项检查$/).waitFor();
  await panel
    .getByText(/^检查完成 \d+ 项，未检出 \d+ 项，不适用 \d+ 项，检查失败 \d+ 项/)
    .waitFor({ timeout: 255000 });
  const failures = await panel
    .locator('.image-survey-results > *')
    .evaluateAll((cards) =>
      cards
        .filter((c) => c.querySelector('.image-survey-heading [data-state=error]'))
        .map((c) => [
          c.getAttribute('aria-label'),
          c.querySelector('pre')?.textContent.slice(0, 155),
        ]),
    );
  assert.deepEqual(failures, []);
  const stats = await panel.getByText(/^检查完成 \d+ 项，未检出/).innerText();
  assert.ok(
    stats.endsWith('检查失败 0 项，有提示 ' + (testXmp ? 2 : 1) + ' 项，未执行 0 项。'),
    stats,
  );
  const zsteg = panel.getByRole('region', { name: 'PNG／BMP 隐写检测与提取', exact: true });
  assert.match(await zsteg.innerText(), /结束块后还有 23 字节/);
  assert.ok((await zsteg.innerText()).includes(clue));
  const total = Number((await panel.getByText(/^PNG · \d+ 项检查$/).innerText()).match(/\d+/)[0]);
  assert.equal(
    stats
      .match(/\d+/g)
      .map(Number)
      .reduce((a, b) => a + b),
    total,
  );
  const digests = new Set();
  for (const [title, count] of [
    ['通道与位平面', 40],
    ['八组颜色重映射', 8],
    ['StegoVeritas 图像增强', 21],
  ]) {
    const detail = panel.getByRole('region', { name: title, exact: true });
    await detail.getByText('检查完成', { exact: true }).waitFor();
    const previews = await detail.locator('img').count();
    const downloads = detail.locator('a[download$=".png"]');
    assert.equal(await downloads.count(), count);
    const sums = await downloads.evaluateAll(async (links) =>
      Promise.all(
        links.map(async (link) => {
          const raw = await (await fetch(link.href)).arrayBuffer();
          return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', raw))).join(',');
        }),
      ),
    );
    const before = digests.size;
    sums.forEach((sum) => digests.add(sum));
    assert.equal(previews, digests.size - before, title);
    assert.ok(previews > 0 || (await detail.getByText(/已合并 .* 个重复文件/).count()));
  }
  assert.ok(digests.size < 69);
  console.log('各检查项统计', stats, '69 张图层合并显示为', digests.size, '张。');
  const tail = panel.getByRole('region', { name: '图片尾随数据', exact: true });
  assert.equal(await tail.count(), 1, (await panel.innerText()).slice(0, 520));
  assert.equal(
    await tail.locator('a[download="trailing_data.bin"]').count(),
    1,
    await tail.innerText(),
  );
  const artifact = tail.getByRole('link', { name: /trailing.*\.bin/i }).first();
  assert.equal(await artifact.evaluate(async (a) => (await fetch(a.href)).text()), clue);
  assert.equal(await panel.getByRole('region', { name: 'JSteg 隐写提取', exact: true }).count(), 0);
  const download = page.waitForEvent('download');
  await panel.getByRole('button', { name: '打包下载已返回结果' }).click();
  const file = await download;
  assert.equal(file.suggestedFilename(), '图片隐写分析.zip');
  const archive = unzipSync(new Uint8Array(await readFile(await file.path())));
  const paths = Object.keys(archive);
  assert.equal(
    paths.filter((n) => /-(?:decomposer|color_remapping|stegoveritas)\/files\/.*\.png$/.test(n))
      .length,
    69,
  );
  assert.equal(
    new TextDecoder().decode(archive[paths.find((n) => n.endsWith('/trailing_data.bin'))]),
    clue,
  );
  if (testXmp) {
    const packet = paths.find((n) => n.endsWith('/files/metadata.xmp'));
    assert.ok(packet);
    assert.deepEqual(Buffer.from(archive[packet]), xmp);
    assert.ok(paths.some((n) => n.endsWith('/files/logs/xmp/logs/01-stderr.bin')));
    const card = panel.getByRole('region', { name: '完整文件元数据', exact: true });
    assert.match(await card.innerText(), /原始 XMP 已保留.*23 字节/);
    assert.match(await card.innerText(), /ExifTool Version Number/);
    assert.equal(await card.locator('a[download="metadata.xmp"]').count(), 1);
  }
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await tail.getByRole('button', { name: '进入具体功能：图片尾随数据' }).click();
  const target = page.locator('#panel-forensics-stegoveritas');
  await target.getByText('fixture.jpg', { exact: false }).waitFor();
  assert.equal(await target.locator('select').first().inputValue(), 'trailing');
  await chooseNativeTask(page, 'native:forensics-image-survey');
  await zsteg.getByRole('button', { name: /进入具体功能/ }).click();
  const single = page.locator('#panel-forensics-zsteg');
  assert.equal(await single.locator('select').first().inputValue(), 'all');
  await single.getByRole('button', { name: '上传并处理' }).click();
  await single
    .getByText(/PNG 结束块后还有 23 字节/)
    .first()
    .waitFor({ timeout: 45000 });
  const content = await single.getByRole('textbox', { name: '完整诊断输出' }).inputValue();
  assert.ok(content.includes(clue) && content.includes('extradata:0'));
  if (testXmp) {
    await chooseNativeTask(page, 'native:forensics-image-survey');
    const card = panel.getByRole('region', { name: '完整文件元数据', exact: true });
    await card.getByRole('button', { name: /进入具体功能/ }).click();
    const exif = page.locator('#panel-forensics-exiftool');
    await exif.locator('select:has(option[value="xmp"])').selectOption('xmp');
    await delay(2050); // Respect the service's two-second admission interval.
    await exif.getByRole('button', { name: '上传并处理' }).click();
    await exif
      .getByText(/原始 XMP 已保留.*23 字节/)
      .first()
      .waitFor({ timeout: 45000 });
    const packetDownload = page.waitForEvent('download');
    await exif.locator('a[download="metadata.xmp"]').click();
    const packetFile = await packetDownload;
    assert.equal(packetFile.suggestedFilename(), 'metadata.xmp');
    assert.deepEqual(await readFile(await packetFile.path()), xmp);
    console.log('真实 PNG 同时保留 XMP、尾随数据和诊断，综合 ZIP 与单项下载逐字节一致。');
  }
  console.log(
    '真实隔离分析通过：错扩展名 PNG、40 个位平面、8 个重映射、21 个增强视图、原始尾部载荷、ZIP 和手机宽度。',
  );
}

async function checkJpeg(page, panel) {
  const buffer = Buffer.concat([withAttachments(jpeg, thumbnail), wideStrings()]);
  await panel.locator('select').selectOption('deep');
  await panel.locator('input[type=password]').fill('sample');
  await panel.locator('input[type=file]').first().setInputFiles({
    name: 'mixed.jpg',
    mimeType: 'image/jpeg',
    buffer,
  });
  const start = Date.now();
  await panel.getByRole('button', { name: '上传并分析图片' }).click();
  const status = await panel
    .getByText(/^检查完成 .*未检出 .*未执行/)
    .innerText({ timeout: 255000 });
  assert.equal(
    status,
    '检查完成 11 项，未检出 4 项，不适用 1 项，检查失败 0 项，未能判定 2 项，未执行 0 项。',
  );
  const openstego = panel.getByRole('region', { name: 'OpenStego 隐写提取', exact: true });
  const jpseek = panel.getByRole('region', { name: 'JPHide／JPSeek 隐写提取', exact: true });
  const steghide = panel.getByRole('region', { name: 'Steghide 隐写提取', exact: true });
  assert.match(await openstego.innerText(), /未能判定/);
  assert.match(await openstego.innerText(), /两种模式均未能提取/);
  assert.match(await jpseek.innerText(), /未能判定/);
  assert.match(await jpseek.innerText(), /JPSeek 未能完整还原文件。已保留 10 字节/);
  assert.match(await steghide.innerText(), /使用当前口令未能提取数据/);
  const download = page.waitForEvent('download');
  await panel.getByRole('button', { name: '打包下载已返回结果' }).click();
  const archive = unzipSync(new Uint8Array(await readFile(await (await download).path())));
  const entry = (suffix) => {
    const path = Object.keys(archive).find((key) => key.endsWith(suffix));
    assert.ok(path, suffix);
    return Buffer.from(archive[path]);
  };
  assert.deepEqual(entry('ThumbnailImage.jpeg'), thumbnail);
  assert.deepEqual(entry('metadata.xmp'), xmp);
  assert.deepEqual(entry('trailing_data.bin'), wideStrings());
  assert.equal(JSON.parse(entry('-openstego/report.json')).status, 'error');
  // This fixture has no JPHide attachment. The engine keeps ten candidate
  // bytes even with an incomplete recovery and a nominally successful exit.
  const recovery = JSON.parse(entry('-jpseek/report.json'));
  assert.match(recovery.output.trim(), /^File not completely recovered\.?$/);
  const candidate = entry('/files/jpseek/jpseek.out');
  assert.equal(candidate.length, 10);
  const direct = page.waitForEvent('download');
  await jpseek.locator('a[download="jpseek.out"]').click();
  assert.deepEqual(await readFile(await (await direct).path()), candidate);
  const strings = entry('-strings/report.json').toString();
  const rendered = await panel.innerText();
  for (const term of ['MIST_ASCII', '迷雾测试盒子', 'LITTLE16', 'BIG16', 'LITTLE32', 'BIG32']) {
    assert.ok(strings.includes(term), 'ZIP 缺少 ' + term);
    assert.ok(rendered.includes(term), '结果卡片缺少 ' + term);
  }
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  console.log(
    '深入 JPEG 验收通过',
    status,
    '缩略图、XMP、尾部字节、字符串、口令诊断、JPSeek 部分恢复和 ZIP 均已核对，耗时',
    Math.round((Date.now() - start) / 1000),
    '秒。',
  );
}
