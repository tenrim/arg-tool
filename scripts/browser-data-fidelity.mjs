import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { chooseOperation } from './browser-navigation.mjs';
import { startBrowserTestSite } from './browser-test-site.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const site = await startBrowserTestSite();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  page.setDefaultTimeout(18000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === site.base ? route.continue() : route.abort(),
  );
  await page.goto(site.base + '/');
  const current = page.locator('.ct-tool:visible').first();
  async function run(op, text, { file = false, warn = false } = {}) {
    await chooseOperation(page, op);
    await current.locator('.ct-source').selectOption(file ? 'file' : 'text');
    if (file)
      await current
        .locator('.ct-file-input')
        .setInputFiles({ name: 'input.txt', mimeType: 'text/plain', buffer: Buffer.from(text) });
    else await current.locator('.ct-input').fill(text);
    await current.locator('.ct-run').click();
    await current
      .locator('.ct-status')
      .filter({ hasText: /处理完成|输入有疑点|失败|错误/ })
      .waitFor();
    const message = await current.locator('.ct-status').textContent();
    assert.match(message, warn ? /输入有疑点/ : /处理完成/, op + ' ' + message);
    if (warn) assert.doesNotMatch(message, /处理完成/);
  }
  async function save(button) {
    const [event] = await Promise.all([
      page.waitForEvent('download'),
      current.locator(button).click(),
    ]);
    return readFile(await event.path());
  }
  const content = () => current.locator('.ct-output').inputValue();
  for (const file of [false, true]) {
    await run('To Base64', 'é', { file });
    assert.equal(await content(), 'w6k=');
    for (const [operation, algorithm] of [
      ['MD5', 'md5'],
      ['SHA2', 'sha512'],
    ]) {
      await run(operation, 'café', { file });
      assert.equal(await content(), createHash(algorithm).update('café').digest('hex'));
    }
  }
  for (const [op, input, expected] of [
    ['URL Encode', 'café +?', 'caf%C3%A9%20%2B%3F'],
    ['URL Decode', 'caf%C3%A9%20%2B%3F', 'café +?'],
  ]) {
    const entry = await chooseOperation(page, op);
    assert.equal(entry.panel, 'basics');
    await page.locator('#basics-input').fill(input);
    await page.locator('#basics-run').click();
    await page.waitForFunction(
      () =>
        !document.querySelector('#basics-run').disabled &&
        !!document.querySelector('#basics-output').value,
    );
    assert.equal(await page.locator('#basics-output').inputValue(), expected);
  }
  for (const [op, text] of [
    ['From Base64', 'Q'],
    ['From Hex', '41 4z 42'],
    ['From Base32', 'A1?'],
    ['From Binary', '1000001 1000010'],
    ['To Base62', '\0A'],
  ])
    await run(op, text, { warn: true });
  await run('CSV to JSON', 'n\n9007199254740993\n9007199254740995\n\n');
  const table = page
    .locator('summary:visible')
    .filter({ hasText: 'CSV 表格分析' })
    .first()
    .locator('..');
  const inspect = table.getByRole('button', { name: '分析当前输入' });
  await inspect.click();
  await table
    .getByText(/最小 9007199254740993，最大 9007199254740995，均值 9007199254740994/)
    .waitFor();
  await current.locator('.ct-input').fill('n\n1e16\n1\n-1e16\n""\n\n');
  await inspect.click();
  await table.getByText(/共 4 行.*缺失 1.*均值 1\/3/).waitFor();
  const [csvFile] = await Promise.all([
    page.waitForEvent('download'),
    table.getByText('导出当前 CSV').click(),
  ]);
  const csvBytes = await readFile(await csvFile.path());
  await run('CSV to JSON', csvBytes.toString(), { file: true });
  assert.deepEqual(JSON.parse((await save('.ct-download')).toString()), [
    { n: '1e16' },
    { n: '1' },
    { n: '-1e16' },
    { n: '' },
  ]);
  // The first marker belongs to the file, the second to the first field.
  await run('CSV to JSON', '\uFEFF\uFEFFid,id\r\nA,B', { file: true });
  assert.deepEqual(JSON.parse((await save('.ct-download')).toString()), [
    { '\uFEFFid': 'A', id: 'B' },
  ]);
  await inspect.click();
  const [marked] = await Promise.all([
    page.waitForEvent('download'),
    table.getByText('导出当前 CSV').click(),
  ]);
  const markedFile = await readFile(await marked.path(), 'utf8');
  assert.equal(markedFile, '\uFEFF"\uFEFFid",id\r\nA,B');
  await run('CSV to JSON', markedFile, { file: true });
  assert.deepEqual(JSON.parse((await save('.ct-download')).toString()), [
    { '\uFEFFid': 'A', id: 'B' },
  ]);
  await current.locator('.ct-source').selectOption('text');
  await current.locator('.ct-input').fill('n,id\n1.9,a\n-2,b\n1.12,c\n-15,d\n-3,e\n8e-2,f\n7e2,g');
  await inspect.click();
  await table.locator('select:has(option[value="asc"])').selectOption('asc');
  const expectedOrder = ['-15', '-3', '-2', '8e-2', '1.12', '1.9', '7e2'];
  assert.deepEqual(await table.locator('tr td:first-child').allTextContents(), expectedOrder);
  const [orderedFile] = await Promise.all([
    page.waitForEvent('download'),
    table.getByText('导出当前 CSV').click(),
  ]);
  assert.deepEqual(
    (await readFile(await orderedFile.path(), 'utf8'))
      .trim()
      .split(/\r?\n/)
      .slice(1)
      .map((s) => s.split(',')[0]),
    expectedOrder,
  );
  await current.locator('.ct-input').fill('col\n"unterminated');
  await inspect.click();
  await table.getByText(/双引号未闭合/).waitFor();
  await current.locator('.ct-run').click();
  await current
    .locator('.ct-status[data-state=error]')
    .filter({ hasText: /未闭合/ })
    .waitFor();
  assert.equal(await current.locator('.ct-download').isEnabled(), false);
  await run('To Base64', 'A'.repeat(150003));
  const notice = (await current.locator('.ct-preview-info').textContent()).replace(/[,\s]/g, '');
  assert.match(notice, /200000.*200004.*完整/);
  assert.equal((await content()).length, 200000);
  assert.equal(
    (await save('.ct-download')).toString(),
    Buffer.from('A'.repeat(150003)).toString('base64'),
  );
  await run('From Punycode', 'bcher-kva');
  assert.equal(await content(), 'bücher');
  assert.deepEqual(await save('.ct-download'), Buffer.from('bücher', 'latin1'));
  assert.deepEqual(await save('.ct-download-utf8'), Buffer.from('bücher'));
  const input = '{"id":12345678901234567890,"power":1e320}';
  await run('JSON Beautify', input);
  assert.equal((await save('.ct-download')).toString().replace(/\s/g, ''), input);
  const text = '<p xml:space="preserve">甲 <b>一</b>  乙<code>   </code></p>';
  const results = await page.evaluate(
    async ({ input, text }) => {
      const { CyberChefClient } = await import('./cyberchef-client.js');
      const { defaults } = await import('./chef-tools/schema.js');
      const { operations } = await (await fetch('./vendor/cyberchef/catalogue.json')).json();
      const client = new CyberChefClient();
      const result = {};
      const bake = async (source, ...ops) => {
        const { bytes } = await client.bake(
          source,
          ops.map((op) => ({ op, args: defaults(operations[op]) })),
        );
        return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      };
      try {
        for (const op of [
          'To Charcode',
          'To HTML Entity',
          'Escape Unicode Characters',
          'Escape string',
        ]) {
          const literal = '\uFEFFA',
            fromText = await bake(literal, op);
          const fromBytes = await bake(new TextEncoder().encode(literal).buffer, op);
          if (fromText !== fromBytes || fromText === (await bake('A', op)))
            throw Error(op + ' 隐形字符不一致');
        }
        for (let n = 0; n <= 6; n++) {
          const literal = 'A' + '\\'.repeat(n) + '`B';
          const round = await bake(literal, 'Escape string', 'Unescape string');
          if (round !== literal) throw Error('反引号转义往返错误，前置斜杠数 ' + n);
        }
        for (const [key, source, ...ops] of [
          ['compact', input, 'JSON Beautify', 'JSON Minify'],
          [
            'longCsv',
            '[{"id":12345678901234567890,"name":"A,B"},{"id":2,"tag":"x"}]',
            'JSON to CSV',
          ],
          [
            'csvRoundTrip',
            '[{"id":1,"name":"A,B"},{"id":2,"tag":"x"}]',
            'JSON to CSV',
            'CSV to JSON',
          ],
          ['csvUtf8', 'id,name\r\n1,é\r\n\r\n', 'CSV to JSON'],
          ['csvMark', '[{"\uFEFFid":"A","id":"B"}]', 'JSON to CSV', 'CSV to JSON'],
          ['xml', text, 'XML Beautify', 'XML Minify'],
          ['nonNumeric', 'id: "12345678901234567890"', 'YAML to JSON'],
          [
            'yamlQuoted',
            'id: "1e-800"\nn: +1.25 # 1.1234567890123456789\ns: |\n  1e-700\n',
            'YAML to JSON',
          ],
          ['badYaml', 'id: 12345678901234567890', 'YAML to JSON'],
          [
            'yamlKeys',
            '"1e-800": first\n\'1e-405\': second\n"9007199254740992": third\n"12345678901234567890": fourth',
            'YAML to JSON',
          ],
          ['badYamlKey', '1e-800: value', 'YAML to JSON'],
          ['badYamlLongKey', '12345678901234567890: value', 'YAML to JSON'],
          ['badYamlExponent', 'v: 1e-800', 'YAML to JSON'],
          ['badYamlDecimal', 'v: !!float "1.234567890123456789"', 'YAML to JSON'],
          ['badYamlOverflow', 'v: 1e320', 'YAML to JSON'],
          ['badJson', input, 'JSON to YAML'],
          ['badHeading', 'id,id,tag\n001,002,ok', 'CSV to JSON'],
          ['badRow', 'id,name\n001,002,ok', 'CSV to JSON'],
          ['badQuotes', 'id,name\n001,"unterminated', 'CSV to JSON'],
          ['afterErrors', 'é', 'To Hex'],
        ]) {
          try {
            result[key] = await bake(source, ...ops);
          } catch (error) {
            if (!key.startsWith('bad')) throw error;
            result[key] = { error: error.message };
          }
        }
      } finally {
        client.close();
      }
      return result;
    },
    { input, text },
  );
  assert.equal(results.compact, input);
  assert.equal(results.xml, text);
  assert.equal(
    results.longCsv.replaceAll('\r', ''),
    'id,name,tag\n12345678901234567890,"A,B",\n2,,x\n',
  );
  assert.deepEqual(JSON.parse(results.csvRoundTrip), [
    { id: '1', name: 'A,B', tag: '' },
    { id: '2', name: '', tag: 'x' },
  ]);
  assert.deepEqual(JSON.parse(results.csvUtf8), [{ id: '1', name: 'é' }]);
  assert.deepEqual(JSON.parse(results.csvMark), [{ '\uFEFFid': 'A', id: 'B' }]);
  assert.equal(JSON.parse(results.nonNumeric).id, '12345678901234567890');
  assert.deepEqual(JSON.parse(results.yamlQuoted), { id: '1e-800', n: 1.25, s: '1e-700\n' });
  assert.deepEqual(JSON.parse(results.yamlKeys), {
    '1e-800': 'first',
    '1e-405': 'second',
    9007199254740992: 'third',
    '12345678901234567890': 'fourth',
  });
  for (const [key, pattern] of [
    ['badYaml', /精确/],
    ['badYamlKey', /精确/],
    ['badYamlLongKey', /精确/],
    ['badYamlExponent', /精确/],
    ['badYamlDecimal', /精确/],
    ['badYamlOverflow', /精确/],
    ['badJson', /精确/],
    ['badHeading', /重名/],
    ['badRow', /表头/],
    ['badQuotes', /未闭合/],
  ])
    assert.match(results[key].error, pattern);
  assert.equal(results.afterErrors.toLowerCase(), 'c3 a9');
  // An operation link seeds a new visit once. History must return to the
  // edited recipe even after opening another operation in the meantime.
  const visit = (hash) =>
    page.evaluate((value) => {
      location.hash = value;
    }, hash);
  const comment = 'cyberchef?task=native%3Acyberchef&op=Comment';
  await visit(comment);
  const steps = page.locator('#chef-recipe .chef-step-heading strong');
  await steps.first().waitFor();
  await page.locator('#chef-category').selectOption('all');
  for (const op of ['Reverse', 'To Upper case']) {
    await page.locator('#chef-search').fill(op);
    await page.locator('#chef-operations [data-operation="' + op + '"]').click();
  }
  const exportSteps = async () => {
    if (!(await page.locator('#chef-export-recipe').isVisible()))
      await page.locator('.chef-saved-tools summary').click();
    const [d] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#chef-export-recipe').click(),
    ]);
    return JSON.parse(await readFile(await d.path(), 'utf8'));
  };
  const before = await exportSteps();
  assert.deepEqual(
    before.map((s) => s.op),
    ['Comment', 'Reverse', 'To Upper case'],
  );
  await visit('home');
  await page.locator('#panel-home').waitFor({ state: 'visible' });
  await page.goBack();
  await steps.nth(2).waitFor();
  assert.deepEqual(await exportSteps(), before);
  await visit('cyberchef?task=native%3Acyberchef&op=Fork');
  await steps.nth(2).waitFor({ state: 'detached' });
  assert.equal((await exportSteps())[0].op, 'Fork');
  await page.goBack();
  await steps.nth(2).waitFor();
  assert.deepEqual(await exportSteps(), before);
  // The ordinary entry carries the current workbench, but later edits belong
  // to that entry. Replacing the forward branch must not evict earlier drafts.
  const append = async (op) => {
    await page.locator('#chef-search').fill(op);
    await page.locator('#chef-operations [data-operation="' + op + '"]').click();
  };
  await visit('cyberchef?task=native%3Acyberchef');
  await page.waitForFunction(() => !location.hash.includes('&op=') && history.state?.recipeVisit);
  await append('Reverse');
  const ordinary = await exportSteps();
  assert.equal(ordinary.length, 4);
  await visit('cyberchef?task=native%3Acyberchef&op=Fork');
  await steps.nth(1).waitFor({ state: 'detached' });
  await append('To Upper case');
  for (let i = 0; i < 8; i++) {
    await visit(comment);
    await steps.nth(1).waitFor({ state: 'detached' });
    await page.goBack();
    await steps.nth(1).waitFor();
  }
  assert.deepEqual(
    (await exportSteps()).map((s) => s.op),
    ['Fork', 'To Upper case'],
  );
  await page.goBack();
  await steps.nth(3).waitFor();
  assert.deepEqual(await exportSteps(), ordinary);
  await page.goBack();
  await steps.nth(3).waitFor({ state: 'detached' });
  assert.deepEqual(await exportSteps(), before);
  const add = page.getByRole('button', { name: '新增输入', exact: true });
  const tabs = page.locator('#chef-input-tabs');
  await add.click();
  await page.locator('#chef-input').fill('world!');
  await add.click();
  await page.locator('#chef-input').fill('ABC12345 xyz');
  await tabs.selectOption('1');
  await page.getByRole('button', { name: '删除当前输入' }).click();
  assert.equal(await page.locator('#chef-input').inputValue(), 'ABC12345 xyz');
  assert.match(await page.locator('#chef-input-info').innerText(), /^12 字节/);
  await add.click();
  assert.equal(new Set(await tabs.locator('option').allTextContents()).size, 3);
  assert.deepEqual(errors, []);
  console.log(
    'UTF-8 text/file equivalence, tolerant diagnostics, full downloads and CSV/JSON/YAML/XML Worker paths passed',
  );
} finally {
  await browser.close();
  await site.close();
}
