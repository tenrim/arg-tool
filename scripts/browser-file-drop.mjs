import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtemp, writeFile, unlink, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument } from '../public/vendor/document-tools/pdf-lib.mjs';
import { startBrowserTestSite } from './browser-test-site.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const site = await startBrowserTestSite();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const page = await browser.newPage();
const cdp = await page.context().newCDPSession(page);
const dir = await mkdtemp(join(tmpdir(), 'mist-file-drop-'));
const pdf = join(dir, 'clue.pdf'),
  text = join(dir, 'known.txt'),
  image = join(dir, 'red.svg'),
  audio = join(dir, 'tone.wav'),
  video = join(dir, 'clip.webm');
const errors = [],
  uploads = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('request', (r) => {
  if (r.method() === 'POST') uploads.push(r.url());
});
async function drag(paths, target) {
  await target.scrollIntoViewIfNeeded();
  const rect = await target.boundingBox();
  const payload = {
    x: rect.x + rect.width / 2,
    y: rect.y + Math.min(rect.height / 2, 15),
    data: { items: [], files: paths, dragOperationsMask: 1 },
  };
  for (const type of ['dragEnter', 'dragOver', 'drop'])
    await cdp.send('Input.dispatchDragEvent', { type, ...payload });
}
async function go(hash, panel) {
  await page.goto(site.base + '/#' + hash);
  await page.waitForFunction(
    () =>
      document.documentElement.dataset.startupState === 'ready' &&
      !document.querySelector('#app-startup'),
  );
  await page.locator('#panel-' + panel).waitFor({ state: 'visible' });
}
try {
  const doc = await PDFDocument.create();
  doc.addPage().drawText('DRAGGED');
  await writeFile(pdf, await doc.save());
  await writeFile(text, 'ARG');
  await go('home', 'home');
  await drag([pdf], page.locator('#panel-home h1,#panel-home h2').first());
  const pdfPanel = page.locator('#panel-forensics-pdfinfo');
  await pdfPanel.getByText(/clue\.pdf（/).waitFor();
  assert.equal(await pdfPanel.locator('#pdfinfo-location').inputValue(), 'local');
  await pdfPanel.getByRole('button', { name: '读取 PDF 信息', exact: true }).click();
  assert.match(await pdfPanel.getByLabel('PDF 信息', { exact: true }).inputValue(), /页数：1/);
  const head = pdfPanel.locator('h1,h2').first();
  await drag([text], head);
  await page.getByText('文件格式不符合当前入口的要求。', { exact: true }).waitFor();
  assert.equal(
    await pdfPanel
      .locator('input[type=file]')
      .first()
      .evaluate((n) => n.files[0].name),
    'clue.pdf',
  );
  await drag([pdf, pdf], head);
  await page.getByText('当前入口不支持这组文件，请核对数量和格式。', { exact: true }).waitFor();
  await go('file-versions?task=native%3Afile-versions', 'file-versions');
  const versions = page.locator('#panel-file-versions');
  await drag([text], versions.locator('h1,h2').first());
  const chooser = page.getByRole('dialog', { name: '选择文件放入的位置' });
  await chooser.getByRole('button', { name: '选择旧版本文件或 ZIP' }).click();
  const inputs = versions.locator('input[type=file]:not([webkitdirectory])');
  assert.equal(await inputs.first().evaluate((n) => n.files[0].name), 'known.txt');
  await drag([pdf], versions.getByRole('button', { name: '选择新版本文件或 ZIP' }));
  assert.equal(await inputs.nth(1).evaluate((n) => n.files[0].name), 'clue.pdf');
  await go('home', 'home');
  await drag([text, pdf], page.locator('#panel-home h1,#panel-home h2').first());
  const batch = page.locator('#panel-file-batch');
  await batch.waitFor();
  await page.waitForFunction(
    () => document.querySelector('#panel-file-batch input[type=file]').files.length === 2,
  );
  await go('encoding/base?task=topic%3Abase-family&op=To+Base64', 'encoding');
  const engine = page.locator('#panel-encoding .ct-tool:visible');
  await engine.locator('.ct-input').waitFor();
  await drag([text], engine.locator('.ct-input'));
  assert.equal(await engine.locator('.ct-source').inputValue(), 'file');
  await engine.locator('.ct-run').click();
  await page.waitForFunction(
    () =>
      document.querySelector('#panel-encoding .ct-result')?.textContent.includes('QVJH') ||
      [...document.querySelectorAll('#panel-encoding .ct-result textarea')].some(
        (t) => t.value === 'QVJH',
      ),
  );
  assert.deepEqual(errors, []);
  assert.deepEqual(uploads, []);
  await writeFile(
    image,
    '<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"><rect width="2" height="2" fill="red"/></svg>',
  );
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=duration=0.2', audio]);
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'color=size=16x16:duration=0.2',
    '-c:v',
    'libvpx',
    video,
  ]);
  for (const [file, selector, expected] of [
    [image, '#image-info', 'red.svg · SVG'],
    [audio, '#audio-info', 'tone.wav / 0.20 秒'],
    [video, '#video-file', 'clip.webm'],
    [text, '#file-output', 'known.txt'],
  ]) {
    await go('home', 'home');
    await drag([file], page.locator('#panel-home h1,#panel-home h2').first());
    await page.waitForFunction(
      ([sel, want]) => {
        const control = document.querySelector(sel);
        return (
          control?.closest('.panel:not([hidden])') &&
          (control.files?.[0]?.name || control.value || control.textContent).includes(want)
        );
      },
      [selector, expected],
    );
  }
  await go('forensics-pdfinfo?task=native%3Aforensics-pdfinfo', 'forensics-pdfinfo');
  await pdfPanel.locator('#pdfinfo-location').selectOption('server');
  await drag([pdf], head);
  await pdfPanel.getByText(/clue\.pdf（/).waitFor();
  assert.deepEqual(uploads, []);
  await Promise.all([
    page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/forensics/run')),
    pdfPanel.getByRole('button', { name: '上传并用 Poppler 读取' }).click(),
  ]);
  assert.deepEqual(errors, []);
  assert.equal(uploads.length, 1);
  console.log(
    'PASS Chromium file drags: six home routes, local PDF, rejected inputs, compare destinations, multi-file batch, Base64 bytes; only the explicit server action uploads.',
  );
} finally {
  await browser.close();
  await site.close();
  for (const path of [pdf, text, image, audio, video]) await unlink(path).catch(() => {});
  await rmdir(dir);
}
