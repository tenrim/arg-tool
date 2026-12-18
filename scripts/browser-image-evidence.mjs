import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { chooseNativeTask } from './browser-navigation.mjs';
import { startBrowserTestSite } from './browser-test-site.mjs';
import { surveyPlan } from '../public/forensics/image-plan.js';
import { palettePng, jpeg } from '../tests/fixtures/image-survey.mjs';
import { unzipSync } from '../public/vendor/round2/fflate.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const site = await startBrowserTestSite();
const browser = await chromium.launch({
  downloadsPath: resolve('.tmp-expansion-tests/image-evidence'),
  executablePath: process.env.CHROMIUM_PATH || undefined,
});
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(10000);
  const errors = [],
    requests = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(/\/api\/forensics\/|example\.invalid/, (route) => {
    requests.push(route.request().url());
    return route.abort();
  });
  await page.goto(site.base);
  const panel = page.locator('#panel-forensics-image-survey');
  const select = panel.locator('select');
  const button = panel.locator('#forensics-image-survey-run');
  const card = (name) => panel.getByRole('region', { name, exact: true });
  const run = async (name, mimeType, buffer, depth) => {
    await chooseNativeTask(page, 'native:forensics-image-survey');
    await panel.locator('input[type=file]').first().setInputFiles({ name, mimeType, buffer });
    if (depth) await select.selectOption(depth);
    if (depth === 'local' || mimeType === 'image/svg+xml') {
      assert.equal(await panel.locator('input[type=password]').isVisible(), false);
      assert.match(await button.innerText(), /本机/);
    }
    await button.click();
    await panel.getByText(/^检查完成 \d+ 项，未检出/).waitFor();
  };
  const attachment = async (c, name) =>
    c.locator('a[download="' + name + '"]').evaluate((a) => fetch(a.href).then((r) => r.json()));
  const open = async (c, name) => {
    await c.getByRole('button', { name: /进入具体功能/ }).click();
    await page.waitForFunction(
      (n) => document.getElementById('image-info')?.textContent.includes(n),
      name,
    );
  };
  const palette = card('PNG 原始调色板与透明索引');
  const rgb = card('全透明像素的原始 RGB');
  await run('indexed.png', 'image/png', palettePng(), 'local');
  assert.match(await palette.innerText(), /同色索引/);
  assert.match(await rgb.innerText(), /全透明像素/);
  assert.equal((await attachment(palette, 'report.json')).默认图未使用的索引, '3');
  assert.equal((await attachment(rgb, 'report.json')).非零颜色像素, 1);
  const download = page.waitForEvent('download');
  await panel.getByRole('button', { name: '打包下载已返回结果' }).click();
  const archive = unzipSync(new Uint8Array(await readFile(await (await download).path())));
  const fromZip = (name) => [
    ...archive[Object.keys(archive).find((n) => n.endsWith('/files/' + name))],
  ];
  assert.deepEqual(fromZip('transparent-rgb.bin'), [255, 0, 0]);
  assert.deepEqual(fromZip('tRNS.bin'), [0, 128, 255]);
  assert.equal(fromZip('PLTE.bin').length, 12);
  for (const [c, id] of [
    [palette, 'image-steg'],
    [rgb, 'image-planes'],
  ]) {
    await open(c, 'indexed.png');
    assert.ok(decodeURIComponent(new URL(page.url()).hash).includes('native:' + id));
    await chooseNativeTask(page, 'native:forensics-image-survey');
    assert.ok(await c.isVisible());
  }
  const svg = card('SVG 图层与结构检查');
  const markup = Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g display="none"><text id="hide">SECRETS</text></g><text id="clear" x="10" y="50">MIST</text><rect id="outside" width="12" height="6" transform="translate(175 4)"/><circle id="zero" style="opacity:0" r="1"/><g visibility="hidden"><text id="visible" visibility="visible" y="40"><tspan>ONE</tspan></text></g><g opacity=".0"><text id="blocked" visibility="visible">TWO</text></g><image href="https://example.invalid/not-loaded.jpg"/><script>window.unwantedSvg=true</script></svg>',
  );
  await run('diagram.svg', 'image/svg+xml', markup);
  assert.equal(await select.isVisible(), false);
  assert.match(await svg.innerText(), /SECRETS（隐藏）/);
  assert.match(await svg.innerText(), /outside（超出画框）/);
  const nodes = await attachment(svg, 'svg-structure.json');
  assert.equal(nodes.find((r) => r.id === 'zero').hidden, true);
  assert.equal(nodes.find((r) => r.id === 'visible').hidden, false);
  assert.equal(nodes.find((r) => r.id === 'blocked').hidden, true);
  assert.equal(nodes.filter((r) => r.text === 'ONE').length, 1);
  assert.equal(nodes.find((r) => r.id === 'clear').text, 'MIST');
  assert.equal(nodes.find((r) => r.id === 'clear').outside, false);
  await open(svg, 'diagram.svg');
  await page.getByRole('button', { name: '查看 SVG 结构' }).click();
  await page.getByRole('button', { name: /rect.*outside.*超出画框/ }).waitFor();
  await run('renamed.png', 'image/png', markup, 'standard');
  assert.match(await svg.innerText(), /SECRETS/);
  assert.equal(await page.evaluate(() => Boolean(window.unwantedSvg)), false);
  await page.setViewportSize({ width: 320, height: 680 });
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    true,
  );
  await run(
    'broken.svg',
    'image/svg+xml',
    Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><g></svg>'),
  );
  assert.match(await svg.innerText(), /检查失败/);
  assert.match(await svg.innerText(), /SVG 文档格式不正确/);
  assert.deepEqual(requests, []);
  // Deterministic presentation case. The real strings modes run in test-image-supplements.
  const { format, steps } = surveyPlan(jpeg, 'deep');
  const long = '【8 位单字节】\n' + 'A'.repeat(12200);
  const last = '【32 位大端】\n a0 LAST_MODE_VISIBLE';
  const events = [
    { type: 'plan', format, labels: steps.map((s) => s.engine) },
    ...steps.map((s, index) => ({
      type: 'result',
      index,
      value: {
        engine: s.engine,
        result:
          s.engine === 'strings'
            ? { status: 'ok', output: [' 0 FIRST'], 多编码字符串: [long, last] }
            : { status: 'ok' },
        files: [],
      },
    })),
    { type: 'end', total: steps.length, finished: steps.length },
  ];
  await page.route('**/api/forensics/run', (route) =>
    route.fulfill({
      contentType: 'application/x-ndjson',
      body: events.map((e) => JSON.stringify(e)).join('\n') + '\n',
    }),
  );
  await run('many.jpg', 'image/jpeg', jpeg, 'deep');
  const strings = card('strings');
  assert.match(await strings.innerText(), /LAST_MODE_VISIBLE/);
  assert.deepEqual((await attachment(strings, 'report.json')).多编码字符串, [long, last]);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  assert.deepEqual(errors, []);
  console.log(
    '本地图片分析通过。透明 RGB、调色板、SVG 隐藏和画框外对象、原图交接、ZIP、错误状态、320px 均通过，上传与外链请求均为 0。',
  );
} finally {
  await browser.close();
  await site.close();
}
