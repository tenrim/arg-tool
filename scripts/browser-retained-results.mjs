import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtemp, readFile, rmdir } from 'node:fs/promises';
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
const downloadsPath = await mkdtemp(join(tmpdir(), 'retained-results-'));
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  downloadsPath,
});
const page = await browser.newPage({ reducedMotion: 'reduce' });
await page.route('**/*', (route) => {
  const url = new URL(route.request().url());
  return url.origin === site.base || ['blob:', 'data:'].includes(url.protocol)
    ? route.continue()
    : route.abort();
});
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
page.setDefaultTimeout(12000);
const $ = (selector) => page.locator(selector);
const button = (label, scope = page) => scope.getByRole('button', { name: label, exact: true });
const file = (name, mimeType, value) => ({ name, mimeType, buffer: Buffer.from(value) });
const save = async (locator, filename) => {
  const [download] = await Promise.all([page.waitForEvent('download'), locator.click()]);
  try {
    if (filename) assert.equal(download.suggestedFilename(), filename);
    return await readFile(await download.path());
  } finally {
    await download.delete();
  }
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
// Hold the real Worker's first terminal event so that a stop, edit or route
// change reliably wins the race. No engine output is synthesized here.
async function holdWorker(kind) {
  await page.evaluate((kind) => {
    const post = Worker.prototype.postMessage;
    window.held = { terminated: false };
    Worker.prototype.postMessage = function (request, ...args) {
      if (request.kind === kind || request.action === kind) {
        Worker.prototype.postMessage = post;
        const receive = this.onmessage,
          terminate = this.terminate.bind(this);
        this.terminate = () => {
          held.terminated = true;
          terminate();
        };
        this.onmessage = (event) => {
          if (event.data.progress !== undefined) return receive.call(this, event);
          held.release = () => receive.call(this, event);
        };
      }
      return post.call(this, request, ...args);
    };
  }, kind);
}
async function releaseWorker() {
  assert.ok(await page.evaluate(() => held.terminated), '取消必须终止在途 Worker');
  await page.evaluate(async () => {
    held.release();
    await new Promise(requestAnimationFrame);
  });
}
async function choose(panel, label, name) {
  await panel.getByRole('combobox', { name: label, exact: true }).click();
  await page.getByRole('option', { name, exact: true }).click();
}
async function flow() {
  const open = () => chooseNativeTask(page, 'native:roman');
  await open();
  const note = $('#roman-result-notebook'),
    graphics = $('#roman-result-graphics');
  assert.equal(await run('roman', '0'), '');
  assert.match(await $('#roman-status').innerText(), /3999/);
  assert.ok(await note.isDisabled());
  assert.equal(await run('roman', '1999'), 'MCMXCIX');
  await page.evaluate(async () => {
    const { connectNotebook } = await import('./handoff/button.js');
    const { connectGraphics } = await import('./graphics/bridge.js');
    window.requests = [];
    connectNotebook((request) => requests.push(request));
    connectGraphics((request) => requests.push(request));
  });
  await note.click();
  assert.equal(await page.evaluate(() => requests[0].read().text), 'MCMXCIX');
  await graphics.click();
  assert.deepEqual(await page.evaluate(() => requests.map((r) => r.isCurrent())), [false, true]);
  await chooseNativeTask(page, 'native:base2048', 'encode');
  assert.equal(await $('#base2048-input').inputValue(), '1999');
  await open();
  assert.equal(await $('#roman-output').inputValue(), 'MCMXCIX');
  assert.ok(await note.isEnabled());
  assert.deepEqual(await page.evaluate(() => requests.map((r) => r.isCurrent())), [false, false]);
  await note.click();
  assert.equal(await page.evaluate(() => requests[2].read().text), 'MCMXCIX');
  await holdWorker('roman');
  await $('#roman-input').fill('2026');
  assert.ok(await note.isDisabled());
  assert.ok(await $('#roman-save').isDisabled());
  await assert.rejects(
    page.evaluate(() => requests[2].read()),
    /失效/,
  );
  await $('#roman-run').click();
  await page.waitForFunction(() => !!held.release);
  await $('#roman-stop').click();
  assert.equal(await $('#roman-status').innerText(), '已停止');
  assert.equal(await run('roman', '2025'), 'MMXXV');
  await releaseWorker();
  assert.deepEqual(await save($('#roman-save')), Buffer.from('MMXXV'));
  await holdWorker('roman');
  await $('#roman-run').click();
  await page.waitForFunction(() => !!held.release);
  await go(page, 'home');
  await open();
  await releaseWorker();
  assert.equal(await $('#roman-output').inputValue(), '');
  assert.ok(await note.isDisabled());
  assert.ok(await $('#roman-run').isEnabled());

  // The latest input wins even if clipboard feedback resolves afterwards.
  await chooseNativeTask(page, 'native:keyboard-ninekey');
  assert.ok(await run('keyboard', 'abc'));
  await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, 'writeText', {
      value: () => new Promise((_, reject) => (window.refuseCopy = reject)),
    });
  });
  await $('#keyboard-copy').click();
  const newer = await run('keyboard', 'hello');
  const status = await $('#keyboard-status').innerText();
  await page.evaluate(() => refuseCopy(Error('旧请求')));
  assert.equal(await $('#keyboard-status').innerText(), status);
  assert.deepEqual(await save($('#keyboard-save')), Buffer.from(newer));
  await chooseNativeTask(page, 'native:keyboard-qwerty');
  assert.equal(await $('#keyboard-output').inputValue(), '');
  assert.ok(await $('#keyboard-notebook').isDisabled());
}
async function observeCopies(check) {
  await page.evaluate(() => {
    window.copyQueue = [];
    window.fallbacks = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: (text) =>
          new Promise((resolve, reject) => copyQueue.push({ text, resolve, reject })),
      },
    });
    // Observe legacy writes without touching the system clipboard.
    document.execCommand = (command) => {
      if (command !== 'copy') throw Error('Unexpected command: ' + command);
      fallbacks.push(document.activeElement.value);
      return true;
    };
  });
  const settle = async (index, expected, ok) => {
    const text = await page.evaluate(
      async ([index, ok]) => {
        const request = copyQueue[index];
        if (ok) request.resolve();
        else request.reject(Error('复制失败'));
        await new Promise(requestAnimationFrame);
        return request.text;
      },
      [index, ok],
    );
    if (expected instanceof RegExp) assert.match(text, expected);
    else assert.equal(text, expected);
  };
  try {
    await check(settle);
  } finally {
    await page.evaluate(() => {
      delete navigator.clipboard;
      delete document.execCommand;
      delete window.copyQueue;
      delete window.fallbacks;
    });
  }
}
async function copyflow() {
  const open = () => chooseNativeTask(page, 'native:roman');
  await observeCopies(async (settle) => {
    await chooseNativeTask(page, 'native:keyboard-ninekey');
    const output = await run('keyboard', 'abc');
    assert.equal(output, '21 22 23');
    await $('#keyboard-copy').click();
    await $('#keyboard-copy').click();
    // Downloading the same result must not cancel its latest copy request.
    assert.deepEqual(await save($('#keyboard-save')), Buffer.from(output));
    await settle(1, output, true);
    assert.equal(await $('#keyboard-status').textContent(), '已复制');
    await settle(0, output, false);
    assert.equal(await $('#keyboard-status').textContent(), '已复制');

    await open();
    assert.equal(await run('roman', '12'), 'XII');
    await $('#roman-copy').click();
    assert.equal(await run('roman', '23'), 'XXIII');
    await $('#roman-copy').click();
    await settle(3, 'XXIII', true);
    await settle(2, 'XII', false);
    assert.equal(await $('#roman-status').textContent(), '已复制');
    await $('#roman-copy').click();
    await go(page, 'home');
    await open();
    assert.equal(await $('#roman-output').inputValue(), 'XXIII');
    await settle(4, 'XXIII', false);
    await $('#roman-copy').click();
    await $('#roman-use').click();
    await settle(5, 'XXIII', false);
    assert.equal(await $('#roman-input').inputValue(), 'XXIII');
    assert.equal(await $('#roman-status').textContent(), '');
    assert.deepEqual(await page.evaluate(() => fallbacks), []);

    assert.equal(await run('roman', '42'), 'XLII');
    await $('#roman-copy').click();
    await settle(6, 'XLII', false);
    assert.deepEqual(await page.evaluate(() => fallbacks), ['XLII']);
    assert.equal(await $('#roman-status').textContent(), '已复制');
  });
}
async function copyowners() {
  const open = (name, direction) => chooseNativeTask(page, 'native:' + name, direction);
  await observeCopies(async (settle) => {
    let index = 0;
    const stale = async (id, expected, change) => {
      await $('#' + id + '-copy:enabled').click();
      await change();
      const status = $('#' + id + '-status');
      const latest = await status.textContent();
      await settle(index++, expected, false);
      assert.deepEqual(await page.evaluate(() => fallbacks), [], id + ' stale fallback');
      assert.equal(await status.textContent(), latest, id + ' stale feedback');
    };
    const revisit = async (name) => {
      await go(page, 'home');
      await open(name);
      assert.ok(await $('#' + name + '-copy').isEnabled());
    };
    await open('calendar');
    await $('#cal-date').fill('2024-02-10');
    await $('#calendar-run').click();
    await stale('calendar', /2024-02-10/, () => revisit('calendar'));
    await open('unicode');
    await $('#unicode-query').fill('U+0041');
    await $('#unicode-run').click();
    await stale('unicode', /U\+0041/, () => $('#unicode-query').fill('U+0042'));
    await open('go');
    const sgf = '(;GM[1]FF[4]SZ[9];B[aa];W[bb])';
    await $('#go-input').fill(sgf);
    await $('#go-load').click();
    await stale('go', sgf, () => revisit('go'));
    await open('braille');
    await $('#symbols-output').fill('paper');
    await stale('symbols', 'paper', () => $('#symbols-back').click());
    await open('substitution');
    await $('#sub-input').fill('ABC');
    await $('#sub-identity').click();
    await stale('sub', 'ABC', () => $('#sub-input').fill('READ'));
    await open('turing');
    await $('#turing-compile').click();
    await $('#turing-copy:enabled').waitFor();
    await stale('turing', await $('#turing-output').inputValue(), () =>
      $('#turing-input').fill('110'),
    );
    await open('code-javascript');
    await $('#code-source').fill('print(7)');
    await $('#code-run').click();
    await stale('code', /^7\s*$/, () => $('#code-source').fill('print(8)'));
    await open('cipher-detect');
    await $('#analysis-input').fill('a\u200bb');
    await $('#analysis-invisible').click();
    await stale('analysis', /U\+200B/, () => $('#analysis-input').fill('next'));
    await open('base2048', 'encode');
    await run('base2048', 'ABC');
    await $('#base2048-use').click();
    assert.equal(await run('base2048'), 'ABC');
    await stale('base2048', 'ABC', () => $('#base2048-format').selectOption('hex'));
  });
}
async function stream() {
  const open = () => chooseNativeTask(page, 'native:screen-drop');
  await open();
  const panel = $('#panel-screen-drop');
  await choose(panel, '发送内容', '文字');
  await panel.getByLabel('发送文字', { exact: true }).fill('ARG'.repeat(170));
  await $('#screen-drop-run').click();
  await button('开始循环', panel).waitFor();
  await panel.getByLabel('帧间隔（毫秒）', { exact: true }).fill('3333');
  await page.evaluate(() => {
    const start = window.setTimeout,
      stop = window.clearTimeout;
    window.framesPending = new Set();
    window.setTimeout = (fn, ms, ...args) => {
      const id = start(fn, ms, ...args);
      if (ms === 3333) framesPending.add(id);
      return id;
    };
    window.clearTimeout = (id) => {
      framesPending.delete(id);
      stop(id);
    };
  });
  await button('开始循环', panel).click();
  await page.waitForFunction(() => framesPending.size > 0);
  await go(page, 'home');
  assert.equal(await page.evaluate(() => framesPending.size), 0);
  await open();
  assert.ok(await button('开始循环', panel).isVisible());
  assert.ok(await $('#screen-drop-record-notebook').isEnabled());
  async function checkFrame(number) {
    await panel.getByLabel(`传输二维码，第 ${number} 帧`, { exact: true }).waitFor();
    const bytes = await save(button('下载当前二维码', panel), `screendrop-${number}.png`);
    const actual = await page.evaluate(async (bytes) => {
      const { readImage } = await import('./fun-tools/common.js');
      const { createJob } = await import('./fun-tools/client.js');
      const { decodePacket } = await import('./vendor/fun-tools/screendrop.js');
      const image = await readImage(new Blob([Uint8Array.from(bytes)], { type: 'image/png' }));
      const packet = await createJob().run({ kind: 'scan', image });
      return decodePacket(packet).index + 1;
    }, Array.from(bytes));
    assert.equal(actual, number, '二维码、下载名和显示帧号应一致');
  }
  await holdWorker('qr');
  await button('下一帧', panel).click();
  await page.waitForFunction(() => !!held.release);
  await checkFrame(1);
  await go(page, 'home');
  await open();
  await releaseWorker();
  await checkFrame(1);
  await holdWorker('qr');
  await button('开始循环', panel).click();
  await page.waitForFunction(() => !!held.release);
  await panel.getByLabel('只补传这些帧（逗号分隔）', { exact: true }).fill('2');
  await button('应用补传范围', panel).click();
  await releaseWorker();
  await checkFrame(2);
  await choose(panel, '方向', '接收文件');
  await $('#screen-drop-run').click();
  await button('打开摄像头', panel).waitFor();
  await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const camera = canvas.captureStream(10);
    canvas.getContext('2d').fillRect(0, 0, 128, 128);
    window.track = camera.getVideoTracks()[0];
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      value: async () => camera,
    });
  });
  await holdWorker('scan');
  await button('打开摄像头', panel).click();
  await page.waitForFunction(() => !!held.release);
  assert.equal(await page.evaluate(() => track.readyState), 'live');
  await go(page, 'home');
  assert.equal(await page.evaluate(() => track.readyState), 'ended');
  assert.ok(await panel.locator('video').evaluate((v) => v.srcObject === null));
  await open();
  await releaseWorker();
  assert.ok(await button('打开摄像头', panel).isEnabled());
  assert.ok(await $('#screen-drop-record-notebook').isDisabled());
}
async function preview() {
  const open = () => chooseNativeTask(page, 'native:animal-flute', 'encode');
  await open();
  const panel = $('#panel-animal-flute');
  assert.ok(await run('animal-flute', '1 1'));
  await panel.locator('audio').evaluate(async (player) => {
    player.muted = true;
    player.loop = true;
    await player.play();
  });
  await page.evaluate(() => {
    const encode = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (done, ...args) {
      HTMLCanvasElement.prototype.toBlob = encode;
      encode.call(this, (blob) => (window.finishPng = () => done(blob)), ...args);
    };
    window.downloads = [];
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (this.download) downloads.push(this.download);
      click.call(this);
    };
  });
  await $('#animal-flute-png').click();
  await page.waitForFunction(() => !!window.finishPng);
  await go(page, 'home');
  assert.ok(await panel.locator('audio').evaluate((player) => player.paused));
  await open();
  await page.evaluate(() => finishPng());
  await page.waitForFunction(() => !document.getElementById('animal-flute-png').disabled);
  assert.deepEqual(await page.evaluate(() => downloads), []);
  const image = await save($('#animal-flute-png'));
  assert.equal(image.subarray(1, 4).toString(), 'PNG');
  assert.ok(await $('#animal-flute-record-notebook').isEnabled());
  await $('#animal-flute-input').fill('2');
  assert.equal(await panel.locator('audio').count(), 0);
  assert.ok(await $('#animal-flute-record-notebook').isDisabled());

  const spectrum = () => chooseNativeTask(page, 'native:spectral-images');
  await spectrum();
  const audioPanel = $('#panel-spectral-images');
  await choose(audioPanel, '转换方式', 'Spectrum：声音 → 图片');
  const fixture = await page.evaluate(async () => {
    const { wavEncode } = await import('./media.js');
    const signal = Float32Array.from({ length: 16000 }, (_, i) => Math.sin(i / 4) / 3);
    return Array.from(new Uint8Array(wavEncode([signal], 16000)));
  });
  await audioPanel
    .locator('input[type=file]')
    .setInputFiles(file('tone.wav', 'audio/wav', fixture));
  await $('#spectral-images-run').click();
  await $('#spectral-images-record-notebook:enabled').waitFor({ timeout: 30000 });
  await holdWorker('audit');
  const audit = button('分析原图／JPEG／缩小图的恢复质量', audioPanel);
  await audit.click();
  await page.waitForFunction(() => !!held.release);
  await go(page, 'home');
  await spectrum();
  await releaseWorker();
  assert.ok(await audit.isEnabled());
  assert.equal(await audioPanel.locator('table').count(), 0);
  assert.ok(await $('#spectral-images-record-notebook').isEnabled());
  await audit.click();
  await page.waitForFunction(
    () => document.getElementById('spectral-images-status').textContent === '质量分析完成。',
  );
  assert.ok(await audioPanel.locator('table').count());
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
async function chefio() {
  async function copyAfterReturn(open, copy, status, expected) {
    await page.evaluate(() => {
      window.chefCopies = [];
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: (text) =>
            new Promise((resolve, reject) => chefCopies.push({ text, resolve, reject })),
        },
      });
    });
    const settle = async (index, ok) => {
      const text = await page.evaluate(
        async ([index, ok]) => {
          const request = chefCopies[index];
          if (ok) request.resolve();
          else request.reject(Error('旧复制请求'));
          await new Promise(requestAnimationFrame);
          return request.text;
        },
        [index, ok],
      );
      assert.equal(text, expected);
    };
    try {
      await copy.click();
      await go(page, 'home');
      await open();
      assert.ok(await copy.isEnabled());
      const retained = await status.textContent();
      await settle(0, true);
      assert.equal(await status.textContent(), retained);
      assert.equal(await copy.getAttribute('data-action-feedback'), null);
      await copy.click();
      await copy.click();
      await settle(2, true);
      const latest = await status.textContent();
      assert.match(latest, /已复制/);
      await settle(1, false);
      assert.equal(await status.textContent(), latest);
    } finally {
      await page.evaluate(() => {
        delete navigator.clipboard;
        delete window.chefCopies;
      });
    }
  }
  const openText = () => chooseOperation(page, 'To Base64');
  const ct = $('#ct-encoding');
  await openText();
  await ct.locator('.ct-source').selectOption('text');
  const text = '普通文字☂';
  await ct.locator('.ct-input').fill(text);
  await ct.locator('.ct-run').click();
  await ct.locator('.ct-download:enabled').waitFor();
  await copyAfterReturn(
    openText,
    ct.locator('.ct-copy'),
    ct.locator('.ct-status'),
    Buffer.from(text).toString('base64'),
  );

  await chooseOperation(page, 'From Hex');
  const hex = '41 0b 0c 7f c2 85 42';
  await ct.locator('.ct-input').fill(hex);
  await ct.locator('.ct-run').click();
  await ct.locator('.ct-use:enabled').waitFor();
  assert.equal(await ct.locator('.ct-output').inputValue(), hex);
  await ct.locator('.ct-use').click();
  assert.equal(await ct.locator('.ct-previous-hex').inputValue(), '00000000  ' + hex);
  await chooseOperation(page, 'To Hex');
  await ct.locator('.ct-run').click();
  await ct.locator('.ct-download:enabled').waitFor();
  assert.deepEqual(await save(ct.locator('.ct-download')), Buffer.from(hex));

  const openChain = () => chooseNativeTask(page, 'native:cyberchef');
  await openChain();
  await $('#cyberchef-stage[data-ready=true]').waitFor();
  await $('#chef-clear-recipe').click();
  const input = $('#chef-input');
  const upload = async (source) => {
    await $('#chef-file').setInputFiles(file('lines.txt', 'text/plain', source));
    await $('#chef-run:enabled').waitFor();
  };
  await upload('雾\r\n🙂');
  await run('chef');
  await copyAfterReturn(openChain, $('#chef-copy'), $('#cyberchef-status'), '雾\r\n🙂');
  const checkLines = async (expected) => {
    assert.equal(await run('chef'), expected.replace(/\r\n?/g, '\n'));
    assert.deepEqual(await save($('#chef-download')), Buffer.from(expected));
  };
  // A single multiline insert in Chromium can issue many input events with
  // the final value. Observe the application after each native callback.
  await input.evaluate((box) => {
    box.focus();
    box.setSelectionRange(1, 1);
    const info = document.getElementById('chef-input-info');
    const save = document.getElementById('chef-download');
    const stats = { calls: 0, writes: 0, stale: false };
    const observer = new MutationObserver((records) => (stats.writes += records.length));
    observer.observe(info, { childList: true, characterData: true, subtree: true });
    function inspect() {
      stats.calls++;
      if (!save.disabled) stats.stale = true;
    }
    box.addEventListener('input', inspect);
    window.endChefProbe = () => {
      box.removeEventListener('input', inspect);
      observer.disconnect();
      delete window.endChefProbe;
      return stats;
    };
  });
  const multiline = '中文🙂xyz\n条目\n'.repeat(120);
  const startTime = Date.now();
  await page.keyboard.insertText(multiline);
  const stats = await page.evaluate(() => window.endChefProbe());
  console.log('Multiline edit', stats, Date.now() - startTime, 'ms');
  assert.ok(stats.calls >= 1);
  assert.equal(stats.stale, false);
  assert.equal(stats.writes, 1);
  await checkLines('雾' + multiline + '\r\n🙂');
  await input.press('Control+z');
  await checkLines('雾\r\n🙂');
  await input.press('Control+y');
  await checkLines('雾' + multiline + '\r\n🙂');

  // Adjacent CR and LF can belong to different edits. Joining them in the
  // downloaded bytes must not move the following character in the editor.
  await upload('A\rB');
  await input.evaluate((box) => box.setSelectionRange(2, 2));
  await input.press('Enter');
  await input.press('Backspace');
  await checkLines('A\rB');
  await upload('A\rX\nB');
  await input.evaluate((box) => box.setSelectionRange(2, 3));
  await input.press('Delete');
  await button('新增输入').click();
  await $('#chef-input-tabs').selectOption('0');
  assert.equal(await input.inputValue(), 'A\n\nB');
  await input.evaluate((box) => box.setSelectionRange(2, 2));
  await input.press('z');
  await checkLines('A\rz\nB');
  for (const [source, start, end, key, expected] of [
    ['A\r\n\nB', 1, 1, 'Delete', 'A\nB'],
    ['A\r\n\nB', 2, 2, 'Backspace', 'A\nB'],
    ['A\r\nB', 1, 1, 'Enter', 'A\n\r\nB'],
    ['A\r\nA\nB', 0, 2, 'Delete', 'A\nB'],
    ['🚉\r\n\nB', 3, 3, 'Delete', '🚉\r\nB'],
    ['A\r\nB', 1, 2, 'z', 'AzB'],
  ]) {
    await upload(source);
    await input.evaluate((box, [a, b]) => box.setSelectionRange(a, b), [start, end]);
    await input.press(key);
    await checkLines(expected);
    await input.press('Control+z');
    await checkLines(source);
    await input.press('Control+y');
    await checkLines(expected);
  }
  await upload('云\r\n\n雨\r风');
  await input.press('Control+Home');
  await input.press('ArrowRight');
  await page.keyboard.insertText('↑\n↓');
  await input.press('Enter');
  await input.press('Backspace');
  const edited = '云↑\n↓\r\n\n雨\r风';
  assert.equal(
    await $('#chef-input-info').textContent(),
    Buffer.byteLength(edited) + ' 字节 / UTF-8',
  );
  await button('新增输入').click();
  await input.fill('new');
  await $('#chef-input-tabs').selectOption('0');
  await checkLines(edited);
}
async function chefime() {
  await chooseNativeTask(page, 'native:cyberchef');
  await $('#cyberchef-stage[data-ready=true]').waitFor();
  await $('#chef-clear-recipe').click();
  const input = $('#chef-input');
  const cdp = await page.context().newCDPSession(page);
  const compose = (text) =>
    cdp.send('Input.imeSetComposition', {
      text,
      selectionStart: text.length,
      selectionEnd: text.length,
    });
  const check = async (expected) => {
    assert.equal(await input.inputValue(), expected.replace(/\r\n?/g, '\n'));
    assert.equal(
      await $('#chef-input-info').textContent(),
      Buffer.byteLength(expected) + ' 字节 / UTF-8',
    );
    await run('chef');
    assert.deepEqual(await save($('#chef-download')), Buffer.from(expected));
  };
  const mixed = '甲\r\n乙\r丙\n丁';
  try {
    // A real IME emits multiple previews but only one browser Undo/Redo.
    for (const [source, start, end, commit, expected] of [
      [mixed, 1, 2, '文本', '甲文本乙\r丙\n丁'],
      ['AA\r\nBB\r\nCC', 2, 6, '文', 'AA文CC'],
      [mixed, 1, 2, '', '甲乙\r丙\n丁'],
      [mixed, 1, 1, '', mixed],
      [mixed, 0, 3, '甲\n乙', mixed],
    ]) {
      await $('#chef-file').setInputFiles(file('editor.txt', 'text/plain', source));
      await $('#chef-run:enabled').waitFor();
      await input.focus();
      await input.evaluate((box, [a, b]) => box.setSelectionRange(a, b), [start, end]);
      for (const text of ['w', 'we', 'wen']) await compose(text);
      if (commit) await cdp.send('Input.insertText', { text: commit });
      else await compose('');
      await check(expected);
      await input.press('Control+z');
      await check(source);
      await input.press('Control+y');
      await check(expected);
    }
    // Cancelling after an equal-length multiline replacement creates its own
    // Undo in Chromium. It must not consume the preceding CRLF record.
    await $('#chef-file').setInputFiles(file('editor.txt', 'text/plain', 'A\r\nB'));
    await $('#chef-run:enabled').waitFor();
    await input.focus();
    await input.evaluate((box) => box.setSelectionRange(0, 2));
    await page.keyboard.insertText('X\n');
    await input.press('Control+End');
    await compose('w');
    await compose('');
    for (const [key, expected] of [
      ['Control+z', 'X\nB'],
      ['Control+z', 'A\r\nB'],
      ['Control+y', 'X\nB'],
      ['Control+y', 'X\nB'],
    ]) {
      await input.press(key);
      await check(expected);
    }
  } finally {
    await cdp.detach();
  }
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
  const cases = {
    text,
    chef,
    chefio,
    chefime,
    audio,
    unicode,
    presets,
    grid,
    video,
    flow,
    copyflow,
    copyowners,
    stream,
    preview,
  };
  for (const name of selected.length ? selected : Object.keys(cases)) {
    await page.goto(site.base + '/#home');
    await ready();
    await cases[name]();
    assert.deepEqual(errors, []);
    if (['flow', 'stream', 'preview'].includes(name)) await page.goto('about:blank');
    console.log('PASS', name);
  }
} finally {
  await browser.close();
  await site.close();
  await rmdir(downloadsPath);
}
