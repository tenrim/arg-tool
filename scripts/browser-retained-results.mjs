import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { startBrowserTestSite } from './browser-test-site.mjs';
import { go, chooseOperation, chooseNativeTask } from './browser-navigation.mjs';
import { defaults } from '../public/chef-tools/parameter-model.js';
import { execFileSync } from 'node:child_process';
import { inflateSync } from 'node:zlib';
import { encodePNG } from '../public/animation/core.js';
import { unzipSync } from '../public/vendor/round2/fflate.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const selected = process.argv.slice(2);
const site = await startBrowserTestSite();
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  downloadsPath: resolve('.tmp-expansion-tests/retained-results'),
});
const page = await browser.newPage({ reducedMotion: 'reduce' });
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
page.setDefaultTimeout(12000);
const $ = (selector) => page.locator(selector);
const button = (label, scope = page) => scope.getByRole('button', { name: label, exact: true });
const file = (name, mimeType, value) => ({ name, mimeType, buffer: Buffer.from(value) });
const save = async (locator) => {
  const [download] = await Promise.all([page.waitForEvent('download'), locator.click()]);
  return readFile(await download.path());
};
const ready = () =>
  page.waitForFunction(
    () =>
      document.documentElement.dataset.startupState === 'ready' &&
      !document.getElementById('app-startup'),
  );
async function run(id, input) {
  if (input !== undefined) await $('#' + id + '-input').fill(input);
  await $('#' + id + '-run').click();
  await page.waitForFunction((id) => !document.getElementById(id + '-run').disabled, id);
  return $('#' + id + '-output').inputValue();
}
async function back(open, check) {
  await check();
  await go(page, 'home');
  await open();
  await check();
}
async function text() {
  for (const [task, id, input] of [
    ['a1z26', 'basics', 'ARG'],
    ['roman', 'roman', '1999'],
    ['number-integer', 'number-integer', '221'],
    ['keyboard-ninekey', 'keyboard', 'hello world'],
  ]) {
    const open = () => chooseNativeTask(page, 'native:' + task);
    await open();
    const result = await run(id, input);
    assert.ok(result, task);
    const note = $('#panel-' + id + ' [data-notebook-result]:visible').first();
    await back(open, async () => {
      assert.equal(await $('#' + id + '-output').inputValue(), result, task);
      assert.ok(await $('#' + id + '-save').isEnabled());
      assert.ok(await note.isEnabled());
    });
    await $('#' + id + '-input').fill(input + '1');
    assert.equal(await $('#' + id + '-output').inputValue(), '');
    assert.ok(await note.isDisabled());
    console.log('PASS', task, result.slice(0, 48));
  }
}
async function chef() {
  await chooseNativeTask(page, 'native:cyberchef');
  await $('#cyberchef-stage[data-ready=true]').waitFor();
  const catalogue = JSON.parse(await readFile('public/vendor/cyberchef/catalogue.json', 'utf8'));
  const recipe = ['From Base64', 'ROT13', 'Reverse'].map((op) => ({
    op,
    args: defaults(catalogue.operations[op]),
  }));
  await $('#chef-import-recipe').setInputFiles(
    file('check.json', 'application/json', JSON.stringify(recipe)),
  );
  await page.waitForFunction(() => document.querySelectorAll('.chef-step').length === 3);
  await $('#chef-input').fill('SEVMTE8=');
  await $('#chef-run').click();
  await page.waitForFunction(() => document.getElementById('chef-cancel').hidden);
  await back(
    () => chooseNativeTask(page, 'native:cyberchef'),
    async () => {
      assert.equal(await $('#chef-output').inputValue(), 'BYYRU');
      assert.ok(await $('#chef-result-notebook').isEnabled());
      assert.deepEqual(await save($('#chef-download')), Buffer.from('BYYRU'));
    },
  );
  await $('#chef-input').fill('QQ==');
  assert.ok(await $('#chef-result-notebook').isDisabled());
  const open = () => chooseOperation(page, 'From Base64');
  await open();
  const ct = $('#ct-encoding');
  await ct.locator('.ct-input').fill('77u/QUJD');
  await ct.locator('.ct-run').click();
  await ct.locator('.ct-output').waitFor();
  await back(open, async () => {
    assert.equal(await ct.locator('.ct-output').inputValue(), '\uFEFFABC');
    assert.ok(await $('#ct-encoding-result-notebook').isEnabled());
    assert.deepEqual(await save(ct.locator('.ct-download')), Buffer.from('\uFEFFABC'));
  });
  await chooseOperation(page, 'To Base64');
  assert.ok(await ct.locator('.ct-download').isDisabled());
  assert.ok(await $('#ct-encoding-result-notebook').isDisabled());
}
async function audio() {
  for (const [task, id, download, recording] of [
    ['audio-spectrum', 'audio-spectrum', 'spectrum-download', 'audio-spectrum'],
    ['audio-sstv', 'sstv-run', 'sstv-download', 'sstv-result'],
  ]) {
    const open = () => chooseNativeTask(page, 'native:' + task);
    await open();
    await $('#audio-input').setInputFiles('tests/fixtures/sstv-test.mp3');
    await page.waitForFunction(() => !document.getElementById('audio-export').disabled);
    await $('#' + id).click();
    await page.waitForFunction((id) => !document.getElementById(id).disabled, download, {
      timeout: 120000,
    });
    const result = await save($('#' + download));
    await back(open, async () => {
      assert.ok(await $('#' + download).isEnabled());
      assert.ok(await $('#' + recording + '-notebook').isEnabled());
      assert.deepEqual(await save($('#' + download)), result);
    });
    await $('#audio-channel').selectOption('left');
    assert.ok(await $('#' + download).isDisabled());
    assert.ok(await $('#' + recording + '-notebook').isDisabled());
    console.log('PASS', task, result.length);
  }
}
async function unicode() {
  await chooseNativeTask(page, 'native:codepoint');
  await $('#basics-direction').selectOption('decode');
  await $('#basics-base').selectOption('10');
  for (const [input, expected] of [
    ['233', 'é'],
    ['195 169', 'Ã©'],
    ['233 20013', 'é中'],
    ['65279 65', '\uFEFFA'],
    ['128 159 255', '\u0080\u009fÿ'],
  ]) {
    assert.equal(await run('basics', input), expected, input);
    assert.deepEqual(await save($('#basics-save')), Buffer.from(expected));
  }
  await chooseNativeTask(page, 'native:utf8');
  await $('#basics-direction').selectOption('decode');
  assert.equal(await run('basics', 'ef bb bf 41'), '\uFEFFA');
  assert.deepEqual(await save($('#basics-save')), Buffer.from('\uFEFFA'));
  assert.equal(await run('basics', 'ff'), '');
  assert.ok(await $('#basics-save').isDisabled());
  for (const op of ['URL Encode', 'To HTML Entity', 'Escape Unicode Characters', 'Escape string']) {
    await chooseOperation(page, op);
    await $('#basics-direction').selectOption('encode');
    const encoded = await run('basics', 'é');
    await $('#basics-direction').selectOption('decode');
    assert.equal(await run('basics', encoded), 'é', op);
  }
  const id = 'text-steganography';
  await chooseNativeTask(page, 'native:' + id);
  const panel = $('#panel-' + id);
  for (const engine of ['stegcloak', 'watermark']) {
    await panel.getByLabel('隐写格式').first().selectOption(engine);
    await panel.getByLabel('方向').first().selectOption('encode');
    await panel.getByLabel('需要隐藏的内容').fill('\uFEFF全');
    const hidden = await run(id, 'cover text');
    await panel.getByLabel('方向').first().selectOption('decode');
    assert.equal(await run(id, hidden), '\uFEFF全');
    assert.deepEqual(await save(button('下载 TXT', panel)), Buffer.from('\uFEFF全'));
  }
}
async function presets() {
  await page.evaluate(async () =>
    (await import('/preferences.js')).setPreferences({
      showParameterPresets: true,
      rememberParameters: true,
    }),
  );
  const codepoint = () => chooseNativeTask(page, 'native:codepoint');
  await codepoint();
  await $('#basics-direction').selectOption('encode');
  await $('#basics-base').selectOption('16');
  assert.equal(await run('basics', 'AB'), '41 42');
  await back(codepoint, async () => {
    assert.equal(await $('#basics-base').inputValue(), '16');
    assert.equal(await $('#basics-output').inputValue(), '41 42');
  });
  await chooseNativeTask(page, 'native:file-batch', 'base64-encode');
  const form = $('#panel-file-batch [data-parameter-presets]');
  const open = async () => {
    if (!(await form.evaluate((n) => n.open))) await form.locator('summary').click();
  };
  await open();
  await form.getByText(/当前没有可安全保存的参数/).waitFor();
  const store = button('保存当前参数', form);
  assert.ok(await store.isDisabled());
  await $('#file-batch-operation').selectOption('image-webp');
  await open();
  const edge = $('#file-batch-max-edge');
  await edge.fill('737');
  await form.getByLabel('预设名称').fill('测试预设');
  await store.click();
  await edge.fill('888');
  await button('应用', form).click();
  assert.equal(await edge.inputValue(), '737');
  await form.getByLabel('预设名称').fill('已改名');
  await button('重命名所选预设', form).click();
  const read = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem('arg.ui.parameter-presets.v1') || '[]'));
  const before = await read();
  assert.equal(before.length, 1);
  assert.equal(before[0].name, '已改名');
  assert.deepEqual(Object.keys(before[0].values).sort(), [
    'file-batch-max-edge',
    'file-batch-quality',
  ]);
  await go(page, 'settings');
  const backup = await save(button('导出设置与收藏'));
  assert.ok(!backup.toString().includes('已改名'));
  await page.getByText('重置与清理', { exact: true }).click();
  await button('清除已记住的工具参数').click();
  assert.ok(
    await page.evaluate(
      () =>
        !localStorage.getItem('arg.ui.tool-parameters.v1') &&
        !localStorage.getItem('arg.ui.tool-selections.v1'),
    ),
  );
  await page.reload();
  await ready();
  assert.deepEqual(await read(), before);
  await $('#settings-import').setInputFiles(file('settings.json', 'application/json', backup));
  await page.waitForFunction(() =>
    document.getElementById('settings-status').textContent.includes('已导入'),
  );
  assert.deepEqual(await read(), before);
  await chooseNativeTask(page, 'native:file-batch', 'image-webp');
  await open();
  await form.locator('select').selectOption(before[0].id);
  await button('应用', form).click();
  assert.equal(await edge.inputValue(), '737');
  await button('删除', form).click();
  assert.deepEqual(await read(), []);
}
async function grid() {
  await chooseNativeTask(page, 'native:fragments');
  const panel = page.getByText('按网格切分图片', { exact: true }).locator('..');
  const pixels = Uint8Array.from({ length: 7 * 8 * 4 }, (_, i) =>
    i % 4 === 3
      ? [0, 1, 2, 127, 128, 254, 255][Math.floor(i / 4) % 7]
      : i < 8
        ? 71
        : (i * 13) % 256,
  );
  await panel
    .locator('input[type=file]')
    .setInputFiles(file('alpha.png', 'image/png', encodePNG(pixels, 7, 8)));
  await button('预览并切分', panel).click();
  const tiles = unzipSync(await save(button('下载网格碎片 ZIP', panel)));
  assert.equal(Object.keys(tiles).length, 9);
  for (let y = 0; y < 3; y++)
    for (let x = 0; x < 3; x++) {
      const tile = Buffer.from(tiles['R0' + (y + 1) + '-C0' + (x + 1) + '.png']);
      const left = Math.floor((x * 7) / 3),
        top = Math.floor((y * 8) / 3);
      const w = Math.floor(((x + 1) * 7) / 3) - left,
        h = Math.floor(((y + 1) * 8) / 3) - top;
      assert.equal(tile.readUInt32BE(16), w);
      assert.equal(tile.readUInt32BE(20), h);
      const start = tile.indexOf('IDAT') + 4;
      const raw = inflateSync(tile.subarray(start, start + tile.readUInt32BE(start - 8)));
      for (let j = 0; j < h; j++) {
        const row = j * (w * 4 + 1),
          src = ((top + j) * 7 + left) * 4;
        assert.equal(raw[row], 0);
        assert.deepEqual(
          raw.subarray(row + 1, row + 1 + w * 4),
          Buffer.from(pixels.subarray(src, src + w * 4)),
        );
      }
    }
  await button('添加到当前拼接台', panel).click();
  await page.waitForFunction(() => document.getElementById('frag-select').options.length === 9);
}
async function video() {
  await chooseNativeTask(page, 'native:video-frames');
  for (const [start, drop, times] of [
    [0, '', [0, 1, 2]],
    [0.3, ",select='not(eq(n,3)+eq(n,13)+eq(n,14))'", [0.4, 1.5]],
  ]) {
    const video = execFileSync('ffmpeg', [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'color=red:size=64x48:rate=10:duration=3',
      '-vf',
      "drawbox=color=blue:t=fill:enable='between(mod(n,10),2,7)'" + drop,
      '-fps_mode',
      'vfr',
      '-c:v',
      'libx264',
      '-bf',
      '0',
      '-movflags',
      'frag_keyframe+empty_moov',
      '-f',
      'mp4',
      'pipe:1',
    ]);
    await $('#video-file').setInputFiles(file('timestamps.mp4', 'video/mp4', video));
    await $('#video-range').selectOption(start ? 'clip' : 'full');
    if (start) {
      await $('#video-start').fill(String(start));
      await $('#video-duration').fill('2');
    }
    await $('#video-run-sheet').click();
    await page.waitForFunction(() => !document.getElementById('video-run-sheet').disabled, null, {
      timeout: 90000,
    });
    const status = await $('#video-status').innerText();
    assert.match(
      status,
      /处理完成/,
      status + ' ' + (await page.locator('#panel-video pre').allTextContents()),
    );
    const panel = page.getByText('视频帧时间联系表', { exact: true }).locator('..');
    const picker = panel.locator('select');
    const labels = await picker.locator('option').allTextContents();
    assert.deepEqual(labels.map(parseFloat), times);
    for (const [i, time] of times.entries()) {
      await picker.selectOption(String(i));
      await button('查看选中项', panel).click();
      await page.waitForFunction((t) => {
        const v = document.querySelector('.material-workspace video');
        return v && !v.seeking && v.readyState >= 2 && Math.abs(v.currentTime - t) < 0.00001;
      }, time);
      const colors = await panel.evaluate(async (el, i) => {
        const img = el.querySelector('img'),
          v = el.querySelector('video');
        await img.decode();
        const g = document.createElement('canvas').getContext('2d');
        return [el.querySelector('canvas'), img, v].map((src, n) => {
          g.drawImage(src, n === 0 ? i * 220 + 110 : 32, n === 0 ? 60 : 24, 1, 1, 0, 0, 1, 1);
          const [r, , b] = g.getImageData(0, 0, 1, 1).data;
          return r > 200 ? 'red' : b > 200 ? 'blue' : 'other';
        });
      }, i);
      assert.deepEqual(colors, Array(3).fill(start ? 'blue' : 'red'), String(time));
    }
    console.log('PASS source times', times);
  }
}
try {
  const cases = { text, chef, audio, unicode, presets, grid, video };
  for (const name of selected.length ? selected : Object.keys(cases)) {
    await page.goto(site.base + '/#home');
    await ready();
    await cases[name]();
    assert.deepEqual(errors, []);
    console.log('PASS', name);
  }
} finally {
  await browser.close();
  await site.close();
}
