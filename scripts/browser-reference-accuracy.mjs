import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { startBrowserTestSite } from './browser-test-site.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const site = await startBrowserTestSite();
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  const context = await browser.newContext({ reducedMotion: 'reduce', serviceWorkers: 'block' });
  const errors = [],
    external = [];
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin === site.base || ['blob:', 'data:'].includes(url.protocol))
      return route.continue();
    external.push(url.origin);
    return route.abort();
  });
  const p = await context.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const el = (id) => p.locator('#' + id);
  const go = async (id, anchor = id) => {
    await p.evaluate((anchor) => {
      location.hash = anchor;
    }, anchor);
    await el('panel-' + id).waitFor();
  };
  const lookup = async (id, text, count) => {
    await el(id + '-query').fill(text);
    await el(id + '-run').click();
    await p.waitForFunction(
      (id) =>
        !document.getElementById(id + '-run').disabled &&
        (document.getElementById(id + '-summary').textContent ||
          document.getElementById(id + '-status').classList.contains('error')),
      id,
    );
    assert(
      !(await el(id + '-status').evaluate((n) => n.classList.contains('error'))),
      await el(id + '-status').innerText(),
    );
    if (count !== undefined)
      assert(
        (await el(id + '-summary').innerText()).includes('找到 ' + count + ' 项'),
        id + ' ' + text,
      );
    return el(id + '-results').locator('article');
  };
  await p.goto(site.base + '/#hanzi?task=native%3Ahanzi');
  await p.waitForFunction(() => document.documentElement.dataset.startupState === 'ready');
  for (const [input, key, expected] of [
    ['旅行\n长江', 'initial', 'l\nx\nc\nj'],
    ['旅行 长江', 'tone', '3\n2\n2\n1'],
    ['旅行，长江', 'pinyin', 'lü3\nxing2\nchang2\njiang1'],
    ['𠮷中国', 'initial', '未收录（𠮷）\nz\ng'],
    ['龘中', 'stroke', '未收录（龘）\n4'],
  ]) {
    await el('hanzi-input').fill(input);
    await el('hanzi-run').click();
    await p.waitForFunction(() => document.querySelector('#hanzi-output').value.length > 0);
    const text = await el('hanzi-output').inputValue();
    assert(!text.includes('　0 笔'));
    if (input.includes('龘')) assert.match(text, /笔画未收录/);
    await el('hanzi-property').selectOption(key);
    await el('hanzi-project').click();
    assert.equal(await el('hanzi-output').inputValue(), expected);
    const [download] = await Promise.all([
      p.waitForEvent('download'),
      el('hanzi-download').click(),
    ]);
    const bytes = await readFile(await download.path());
    assert.deepEqual(bytes, Buffer.from(expected));
  }
  console.log('PASS contextual readings, missing attributes, original Unicode and UTF-8 downloads');
  await go('sky');
  for (const [query, count] of [
    ['巨蛇座', 162],
    ['Ser', 162],
    ['Se1', 153],
    ['Se2', 9],
  ]) {
    const rows = await lookup('sky', query, count);
    assert.match(await rows.first().innerText(), /巨蛇座（蛇[头尾]） · Se[12]/);
  }
  await go('marine', 'marine?task=native%3Amarine');
  await el('marine-mode').selectOption('codebook');
  for (const [query, count] of [
    ['sea', 29],
    ['fog', 6],
    ['ice', 14],
    ['oil', 9],
    ['AE1', 1],
    ['AE 1', 1],
  ]) {
    const rows = await lookup('marine', query, count);
    if (query.startsWith('AE')) assert.match(await rows.first().textContent(), /abandon my/);
  }
  console.log('PASS Serpens and both catalogue subdivisions, marine words and numbered signals');
  await go('countries');
  assert.equal(
    await (await lookup('countries', 'US', 37)).first().getAttribute('data-record'),
    'US',
  );
  await go('tarot');
  for (const [query, title] of [
    ['VIII', '正义'],
    ['XI', '力量'],
  ]) {
    const rows = await lookup('tarot', query);
    assert.equal(await rows.first().locator('h3').textContent(), title);
  }
  await go('unicode');
  const codes = await lookup('unicode', '0x410x42', 2);
  assert.deepEqual(await codes.evaluateAll((rows) => rows.map((r) => r.dataset.record)), [
    '0041',
    '0042',
  ]);
  const values = await lookup('unicode', '一𠀁京', 3);
  for (const [i, value] of ['1', '7', '10000000000000000'].entries()) {
    const numeric = values.nth(i).getByText('数值', { exact: true });
    assert.equal(await numeric.evaluate((n) => n.nextElementSibling.textContent), value);
  }
  console.log(
    'PASS country code first, tarot numbering, adjacent 0x tokens and Han numeric properties',
  );
  await go('it-reference', 'it-reference?task=native%3Ait-domains');
  await el('it-domain-input').waitFor();
  for (const suffix of ['cn', 'com', '中国', 'co.uk']) {
    await el('it-query').fill('.' + suffix);
    await p.waitForFunction(
      (s) =>
        document.querySelector('#it-results [data-it-record]')?.dataset.itRecord === 'suffix:' + s,
      suffix,
    );
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  console.log('PASS leading-dot suffixes, local-only data and no uncaught errors');
} finally {
  await browser?.close();
  await site.close();
}
