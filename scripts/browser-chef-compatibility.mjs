import assert from 'node:assert/strict';
import {
  checkPrimeSync,
  createCipheriv,
  createHmac,
  generateKeyPairSync,
  verify,
  sign,
} from 'node:crypto';
import { readFile, mkdtemp, rmdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { startBrowserTestSite } from './browser-test-site.mjs';
import { chooseOperation, chooseNativeTask } from './browser-navigation.mjs';
import { defaults } from '../public/chef-tools/parameter-model.js';
import {
  textPreview,
  textStructure,
  colourParsing,
  textComparison,
  textEmail,
  textUnicode,
  textItems,
  textCharcode,
  utf8Formats,
  textBoundaries,
} from './browser-chef-text.mjs';

const { chromium } = createRequire(new URL('../test-tools/package.json', import.meta.url))(
  'playwright',
);
const site = await startBrowserTestSite();
const downloadsPath = await mkdtemp(resolve(tmpdir(), 'tmp-chef-'));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, downloadsPath });
const { operations } = JSON.parse(await readFile('public/vendor/cyberchef/catalogue.json'));
const xml =
  '<plist version="1.0"><dict><key>My Key</key><string>MIST &amp; 雾</string></dict></plist>';
const binary =
  '62706c6973743030d101025161544d495354080b0d0000000000000101000000000000000300000000000000000000000000000012';
const step = (op, ...args) => ({ op, args: defaults(operations[op]).map((v, i) => args[i] ?? v) });
const selected = new Set(process.argv.slice(2));
async function check(name, task) {
  if (selected.size && !selected.has(name)) return;
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  try {
    await context.route('**/*', (route) =>
      route
        .request()
        .url()
        .startsWith(site.base + '/')
        ? route.continue()
        : route.abort(),
    );
    await page.goto(site.base + '/#home');
    const run = async (input, ...steps) =>
      page.evaluate(
        async ({ input, steps }) => {
          const { CyberChefClient } = await import('/cyberchef-client.js');
          const c = (window.testClient ??= new CyberChefClient());
          const r = await c.bake(input, steps, { structured: true });
          return {
            value: r.dish.value,
            hex: Array.from(r.bytes, (b) => b.toString(16).padStart(2, '0')).join(''),
          };
        },
        { input, steps },
      );
    await task(page, run);
    console.log('通过 ' + name);
  } finally {
    await context.close();
  }
}
async function recipePage(page) {
  await chooseNativeTask(page, 'native:cyberchef');
  await page.locator('#cyberchef-stage[data-ready=true]').waitFor();
  const input = page.locator('#chef-input');
  const output = page.locator('#chef-output');
  const run = async (steps) => {
    if (steps) {
      await page.locator('#chef-import-recipe').setInputFiles({
        name: 'chain.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(steps)),
      });
      await page.locator('#cyberchef-status').filter({ hasText: '配方已导入' }).waitFor();
    }
    await page.locator('#chef-run').click();
    await page.locator('#chef-run:enabled').waitFor();
    assert.match(await page.locator('#cyberchef-status').innerText(), /处理完成/);
  };
  const upload = async (buffer) => {
    await page.locator('#chef-file').setInputFiles({
      name: 'source.bin',
      mimeType: 'application/octet-stream',
      buffer,
    });
    await page.locator('#chef-run:enabled').waitFor();
  };
  const download = async (button = page.locator('#chef-download'), name) => {
    const [item] = await Promise.all([page.waitForEvent('download'), button.click()]);
    try {
      if (name) assert.equal(item.suggestedFilename(), name);
      return await readFile(await item.path());
    } finally {
      await item.delete();
    }
  };
  return { input, output, run, upload, download };
}
try {
  await check('text-preview', (page) => textPreview(page));
  await check('text-structure', (page) => textStructure(page));
  await check('text-colour', (page) => colourParsing(page));
  await check('text-comparison', (page) => textComparison(page));
  await check('text-email', (page) => textEmail(page));
  await check('text-unicode', (page) => textUnicode(page));
  await check('text-items', (page) => textItems(page));
  await check('text-charcode', (page) => textCharcode(page));
  await check('utf8-formats', (page) => utf8Formats(page));
  await check('text-boundaries', (page) => textBoundaries(page));
  await check('data-integrity', async (_page, run) => {
    const text = async (...params) => Buffer.from((await run(...params)).hex, 'hex').toString();
    const fromHex = step('From Hex');
    for (const source of [
      '{"位置":35,"位置":82,}',
      "{a:35, /* : */ 'a':82}",
      '{id:1,\\u0069d:2}',
    ]) {
      await assert.rejects(run(source, step('JSON Beautify')), /重复字段/);
    }
    const table = [{ a: '雾💡灯', b: '2' }];
    const csv = await text(JSON.stringify(table), step('JSON to CSV', '💡'));
    assert.deepEqual(JSON.parse(await text(csv, step('CSV to JSON', '💡'))), table);
    for (const separator of ['"', '\r', '||', ',;']) {
      await assert.rejects(run(JSON.stringify(table), step('JSON to CSV', separator)), /CSV/);
    }
    await assert.rejects(run('[["前"],[],["后"]]', step('JSON to CSV')), /第 2 行.*零列/);
    const rows = [['前'], [''], ['后']];
    const asRows = step('CSV to JSON', ',', '\\r\\n', 'Array of arrays');
    assert.deepEqual(
      JSON.parse(await text(JSON.stringify(rows), step('JSON to CSV'), asRows)),
      rows,
    );
    for (const op of [
      step('JPath expression', '$.x'),
      step('Jq', '.x'),
      step('Jsonata Query', 'x'),
      step('To MessagePack'),
      step('CBOR Encode'),
      step('AMF Encode'),
      step('BSON serialise'),
      step('Rison Encode'),
      step('PHP Serialize'),
    ]) {
      await assert.rejects(run('{"x":9007199254740993}', op), /精确转换/);
      assert.match(await text('{"x":"9007199254740993"}', op), /9007199254740993/);
    }
    for (const source of ['null', 'true', '0', '["a"]'])
      await assert.rejects(run(source, step('BSON serialise')), /最外层需要 JSON 对象/);
    assert.equal((await run('{}', step('BSON serialise'))).hex, '0500000000');
    assert.equal((await run('{"x":null}', step('BSON serialise'))).hex, '080000000a780000');
    for (const b of [true, false]) {
      const encoded = await text(String(b), step('PHP Serialize'));
      assert.equal(encoded, 'b:' + Number(b) + ';');
      for (const json of [true, false])
        assert.equal(await text(encoded, step('PHP Deserialize', json)), String(b));
    }
    const data = { 中文: '上海', note: 'é\\\n"🌊' };
    const serialized = await text(JSON.stringify(data), step('PHP Serialize'));
    assert.ok(serialized.includes('s:6:"上海";'));
    assert.deepEqual(JSON.parse(await text(serialized, step('PHP Deserialize'))), data);
    const signedKeys =
      'a:3:{i:-1;i:-2;s:2:"-2";a:1:{i:-3;s:5:"i:-8;";}i:-9223372036854775808;s:3:"雾";}';
    assert.deepEqual(JSON.parse(await text(signedKeys, step('PHP Deserialize'))), {
      '-1': -2,
      '-2': { '-3': 'i:-8;' },
      '-9223372036854775808': '雾',
    });
    assert.equal(await text('a:1:{i:-1;i:-2;}', step('PHP Deserialize', false)), '{-1: -2}');
    for (const source of ['s:6:"上海";', 's:2:"上海";'])
      assert.match(await text(source, step('PHP Deserialize')), /上海/);
    for (const gap of ['\n\u3000', '\r\n\u00a0']) {
      const source = '<p><b>甲</b>' + gap + '<i>乙</i></p>';
      assert.equal(await text(source, step('XML Beautify')), source);
      assert.equal(await text(source, step('XML Minify')), source);
    }
    assert.equal(await text('<r>\n  <a/>\n  <b/>\n</r>', step('XML Minify')), '<r><a/><b/></r>');
    const query = step('XPath expression', '//i/text()');
    await assert.rejects(run('<r><i>AB</i><i>CD</r>', query), /XML/);
    assert.equal((await text('<r><i>AB</i><i>CD</i></r>', query)).trim(), 'AB\nCD');
    for (let n = 1; n <= 4; n++) {
      const hex = '4a6f696e' + '00'.repeat(n);
      const encoded = await text(hex, fromHex, step('To Base85'));
      assert.equal(encoded, '8oJE]' + (n === 4 ? 'z' : '!'.repeat(n + 1)));
      assert.equal((await run(encoded, step('From Base85'))).hex, hex);
    }
    // Independent LZMA-Alone stream: five bytes of UTF-8 ending in C3 A9.
    const lzma = '5d00008000ffffffffffffffff003198490d4a511823fffffde1a000';
    assert.equal((await run(lzma, fromHex, step('LZMA Decompress'))).hex, '636166c3a9');
    assert.equal((await run('636166c3a9', fromHex, step('LZMA Compress', '7'))).hex, lzma);
    for (const raw of ['c080', 'eda080', 'eda0bdedb982', '00ff00', 'e08080']) {
      const zipped = await run(raw, fromHex, step('LZMA Compress', '1'));
      assert.equal(zipped.hex.slice(10, 26), 'ffffffffffffffff');
      assert.equal((await run(zipped.hex, fromHex, step('LZMA Decompress'))).hex, raw);
    }
    for (const n of [10, 11]) {
      const mapped = await text('::ffff:192.0.2.' + n, step('Parse IPv6 address'));
      assert.ok(mapped.includes('Mapped IPv4 address: 192.0.2.' + n));
    }
    for (const [source, kind] of [
      ['1.2.3.4.5', 'Dotted Decimal'],
      ['10.1a.2.7', 'Dotted Decimal'],
      ['4294967296', 'Decimal'],
      ['-1', 'Decimal'],
    ])
      await assert.rejects(run(source, step('Change IP format', kind)), /IPv4/);
    assert.equal(
      (await text('4294967295', step('Change IP format', 'Decimal'))).trim(),
      '255.255.255.255',
    );
    assert.equal(
      (await text('urn:isbn:0451450523', step('Parse URI'))).trim(),
      'Protocol:\turn:\nPath name:\tisbn:0451450523',
    );
    assert.match(
      await text('//example.org/image.png', step('Parse URI')),
      /^Hostname:\texample\.org\n/,
    );
    const bytes = 'c3a920c2a20a0102';
    assert.equal((await run(bytes, fromHex, step('Swap endianness', 'Raw', 1, false))).hex, bytes);
    assert.equal(
      (await run(bytes, fromHex, step('Swap endianness', 'Raw', 2, false))).hex,
      'a9c3c2200aa20201',
    );
  });
  await check('presets', async (page) => {
    await page.goto(site.base + '/#settings');
    await page.locator('#setting-showParameterPresets').click();
    const form = page.locator('[data-parameter-presets]:visible');
    const name = form.getByLabel('预设名称', { exact: true });
    const action = (label) => form.getByRole('button', { name: label, exact: true }).click();
    const save = async (label) => {
      await name.fill(label);
      await action('保存当前参数');
    };
    await chooseOperation(page, 'To Binary');
    await form.locator('summary').click();
    const field = (index, selector) =>
      page.locator('.ct-tool:visible .ct-parameters [data-arg="' + index + '"] ' + selector);
    const width = field(1, 'input');
    await width.fill('8');
    await save('八位');
    for (const value of ['', '0', '257']) {
      await width.fill(value);
      await action('应用');
      assert.equal(await width.inputValue(), '8');
    }
    await chooseOperation(page, 'Split');
    await form.locator('summary').click();
    const delimiter = field(0, 'input');
    await delimiter.fill('|');
    await save('自定义');
    await page.evaluate(async () => {
      const { PRESETS_KEY, readPresets, writePresets } = await import('/parameter-presets.js');
      const rows = readPresets();
      const saved = rows.find((item) => item.name === '自定义').values;
      if (Object.hasOwn(saved, 'arg:0:0') || localStorage.getItem(PRESETS_KEY).includes('"|"'))
        throw Error('保存了自定义文字或其占位值');
      saved['arg:0:0'] = '';
      writePresets(rows);
    });
    await field(0, 'select').selectOption(',');
    await action('应用');
    assert.equal(await delimiter.inputValue(), ',');
    await delimiter.fill('');
    await save('空分隔符');
    await field(0, 'select').selectOption(',');
    await action('应用');
    assert.equal(await delimiter.inputValue(), '');
    await page.goto(site.base + '/#trip-pace');
    await form.locator('summary').click();
    const distance = page.locator('#trip-pace-distance');
    const copy = page.locator('#trip-pace-copy');
    await distance.fill('18');
    await save('行程');
    await distance.fill('25');
    await page.locator('#trip-pace-run').click();
    await page.locator('#trip-pace-copy:enabled').waitFor();
    const previous = await page.locator('#trip-pace-result').innerText();
    await name.fill('改名');
    await form.locator('select').selectOption('');
    await form.locator('select').selectOption({ label: '行程' });
    assert.equal(await page.locator('#trip-pace-result').innerText(), previous);
    assert(await copy.isEnabled());
    await action('应用');
    assert.equal(await distance.inputValue(), '18');
    assert(await copy.isDisabled());
    await name.press('Enter');
    assert(await copy.isDisabled());
  });
  await check('recipe-bytes', async (page) => {
    const { input, output, run, upload, download } = await recipePage(page);
    const source = Buffer.from('\uFEFF首行\r\n' + '0123456789\n'.repeat(20000) + '🚉END');
    await upload(source);
    await run();
    await page.locator('#chef-to-input').click();
    await input.press('Control+Home');
    await input.press('Q');
    await run();
    assert.deepEqual(await download(), Buffer.concat([Buffer.from('Q'), source]));
    const large = Buffer.from('aa0123456789\n'.repeat(83000) + '雾END');
    await upload(large);
    assert(!(await input.isEditable()));
    await run();
    assert.deepEqual(await download(), large);
    await page.getByRole('button', { name: '编辑完整文本' }).click();
    assert.equal(await input.inputValue(), large.toString());
    await input.press('Control+End');
    await input.press('x');
    await run();
    assert.deepEqual(await download(), Buffer.concat([large, Buffer.from('x')]));
    const bytes = Buffer.from([0, 13, 10, 255, 128, 97, 4]);
    await upload(bytes);
    await run();
    assert.equal(await output.inputValue(), '00 0d 0a ff 80 61 04');
    assert.equal(await page.locator('#chef-copy').textContent(), '复制十六进制预览');
    assert.deepEqual(await download(), bytes);
    await page.locator('#chef-to-input').click();
    await run([step('To Hex'), step('From Hex')]);
    assert.deepEqual(await download(), bytes);
  });
  await check('recipe-selection', async (page) => {
    const { input, output, run } = await recipePage(page);
    await input.fill('A雾é🚉Z9');
    await run([step('To Hex')]);
    const select = async (source, start, size, button, target, expected) => {
      await source.evaluate((box, [i, n]) => box.setSelectionRange(i, i + n), [start, size]);
      await page.getByRole('button', { name: button }).click();
      await page.waitForFunction(
        ([id, expected]) => {
          const box = document.getElementById(id);
          return (
            document.activeElement === box &&
            box.value.slice(box.selectionStart, box.selectionEnd) === expected
          );
        },
        [await target.getAttribute('id'), expected],
      );
    };
    await select(input, 5, 1, '输入选区对应输出', output, '5a');
    await page.goto(site.base + '/#settings');
    await page.locator('#panel-settings').waitFor();
    await page.goBack();
    await input.waitFor();
    await select(output, 30, 2, '输出选区对应输入', input, 'Z');
    await select(input, 1, 1, '输入选区对应输出', output, 'e9 9b be');
    await input.fill('M');
    assert.equal(await output.inputValue(), '');
    assert.equal(await page.getByText(/已选中输出的第/).count(), 0);
  });
  await check('recipe-storage', async (page) => {
    const { input, run, download } = await recipePage(page);
    await page.locator('.chef-saved-tools > summary').click();
    const other = await page.context().newPage();
    await other.goto(site.base + '/#settings');
    const replace = (steps) =>
      other.evaluate(
        (rows) => localStorage.setItem('arg.cyberchef.recipes.v1', JSON.stringify(rows)),
        steps,
      );
    const sun = { name: 'Sun', recipe: [step('To Lower case')] };
    await replace([{ name: 'Blue', recipe: [step('To Upper case')] }, sun]);
    const select = page.locator('#chef-saved');
    await select.selectOption({ label: 'Sun' });
    await replace([sun, { name: 'Blue', recipe: [step('To Hex')] }]);
    await page
      .locator('#chef-saved option')
      .nth(1)
      .filter({ hasText: 'Sun' })
      .waitFor({ state: 'attached' });
    await page.locator('#chef-load').click();
    await input.fill('Wind42');
    await run();
    assert.equal((await download()).toString(), 'wind42');
    await other.close();
  });
  await check('recipe-raw', async (page) => {
    const { input, upload, run, download } = await recipePage(page);
    const key = { option: 'Hex', string: '292a2b2c2d2e2f303132333435363738' };
    const iv = { option: 'Hex', string: '7778797a7b7c7d7e7f80818283848586' };
    const encrypt = step('AES Encrypt', key, iv);
    const decrypt = step('AES Decrypt', key, iv);
    const reference = (bytes) => {
      const cipher = createCipheriv(
        'aes-128-cbc',
        Buffer.from(key.string, 'hex'),
        Buffer.from(iv.string, 'hex'),
      );
      return Buffer.concat([cipher.update(bytes), cipher.final()]).toString('hex');
    };
    const text = '记录AB🙂QRST';
    await input.fill(text);
    await run([encrypt]);
    assert.equal((await download()).toString(), reference(Buffer.from(text)));
    await page.locator('#chef-to-input').click();
    await run([decrypt]);
    assert.deepEqual(await download(), Buffer.from(text));
    await input.fill('é\n' + text);
    await run([step('Fork'), encrypt, step('Merge')]);
    assert.equal(
      (await download()).toString(),
      ['é', text].map((s) => reference(Buffer.from(s))).join('\n'),
    );
    const bytes = Buffer.from([0, 255, 193, 13, 10, 128, 9, 99]);
    await upload(bytes);
    await run([step('To Hex'), step('From Hex'), encrypt]);
    assert.equal((await download()).toString(), reference(bytes));
    encrypt.args[4] = 'Raw';
    decrypt.args[4] = 'Raw';
    await run([encrypt, decrypt]);
    assert.deepEqual(await download(), bytes);
  });
  await check('recipe-files', async (page) => {
    const { upload, run, download } = await recipePage(page);
    const rows = [
      ['one.txt', 'Apricot 61\n'],
      ['two.txt', '雾\r\n☂'],
    ];
    const members = [];
    for (const [name, text] of rows) {
      await upload(Buffer.from(text));
      await run([step('Tar', name)]);
      const tar = await download();
      assert.equal(tar.subarray(0, name.length).toString(), name);
      assert.deepEqual(tar.subarray(512, 512 + Buffer.byteLength(text)), Buffer.from(text));
      members.push(tar.subarray(0, 1024));
    }
    await upload(Buffer.concat([...members, Buffer.alloc(1024)]));
    await run([step('Untar')]);
    const files = page.locator('#chef-pane-output .ct-file-row');
    assert.equal(await files.count(), rows.length);
    for (const [i, [name, text]] of rows.entries()) {
      const row = files.nth(i);
      assert((await row.innerText()).includes(name));
      assert.deepEqual(
        await download(row.getByRole('button', { name: '下载' }), name),
        Buffer.from(text),
      );
    }
    await page.locator('#chef-clear-input').click();
    assert.equal(await files.count(), 0);
  });
  await check('worker', async (page, run) => {
    for (const text of ['中', 'ABC', 'é', 'A\0B', '\uFEFF全']) {
      const { hex } = await run(text, step('To Base92'), step('From Base92'));
      assert.equal(hex, Buffer.from(text).toString('hex'));
    }
    const raw = '00c3a980ffefbbbf00';
    assert.equal(
      (await run(raw, step('From Hex'), step('To Base92'), step('From Base92'))).hex,
      raw,
    );
    for (const [rails, offset] of [
      [2, 0],
      [3, 1],
      [5, 8],
    ]) {
      const source = 'A😀B𠀀C';
      const { value } = await run(
        source,
        step('Rail Fence Cipher Encode', rails, offset),
        step('Rail Fence Cipher Decode', rails, offset),
      );
      assert.equal(value, source);
    }
    for (const op of [
      'Convert area',
      'Convert distance',
      'Convert speed',
      'Convert mass',
      'Convert data units',
    ])
      assert.equal((await run('10', step(op))).hex, '3130');
    const crc = step('CRC Checksum', 'Custom');
    await assert.rejects(run('123456789', crc), /位宽/);
    crc.args[1].string = '32';
    crc.args[2].string = '04c11db7';
    crc.args[3].string = crc.args[6].string = 'ffffffff';
    assert.equal((await run('123456789', crc)).value, 'cbf43926');
    const view = step('P-list Viewer');
    const compact = (await run(xml, view)).value;
    assert.match(compact, /My Key => "MIST & 雾"/);
    assert.equal((await run(xml.replaceAll('><', '>\n<'), view)).value, compact);
    const chain = await run(binary, step('From Hex'), view, step('To Base64'));
    assert.equal(JSON.parse(Buffer.from(chain.value, 'base64')).value[0][1].value, 'MIST');
    const result = await run(binary, step('From Hex'), view);
    assert.equal(JSON.parse(result.value).value[0][1].value, 'MIST');
    await assert.rejects(run('<plist><dict></plist>', view), /属性列表/);
    const ip = step('IPv6 Transition Addresses');
    for (const address of [
      '::ffff:192.0.2.1',
      '::ffff:c000:201',
      '::FFFF:0:192.0.2.1',
      '64:ff9b::192.0.2.1',
    ])
      assert.equal((await run(address, ip)).value, 'IPv4: 192.0.2.1\n');
    await assert.rejects(run('::ffff:999.0.2.1', ip), /IPv4/);
  });
  await check('prime', async (page, run) => {
    const op = 'Pseudo-Random Prime Generator';
    for (const bits of [2, 3, 7, 8, 9, ...Array(24).fill(12), 13, 16, 17, 31, 65, 128, 257]) {
      const hexadecimal = bits % 2 === 1;
      const { value } = await run(
        '',
        step(op, bits, hexadecimal, hexadecimal ? 'Hexadecimal' : 'Decimal'),
      );
      assert.equal(value.startsWith('0x'), hexadecimal);
      const n = BigInt(value);
      assert.equal(n.toString(2).length, bits);
      assert(checkPrimeSync(n));
    }
    for (const bits of [1, 2.5, 4097]) await assert.rejects(run('', step(op, bits)));
  });
  await check('jwt', async (page, run) => {
    const body = { demo: '雾', iat: 1700000000 };
    const json = JSON.stringify(body);
    const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
    const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });
    for (const size of [256, 384, 512]) {
      const ec = generateKeyPairSync('ec', { namedCurve: 'P-' + (size === 512 ? 521 : size) });
      for (const [kind, pair] of [
        ['HS', null],
        ['RS', rsa],
        ['ES', ec],
      ]) {
        const alg = kind + size;
        const hash = 'sha' + size;
        const secret = 'local-test-临时';
        const privateKey = pair?.privateKey.export({ format: 'pem', type: 'pkcs8' }) ?? secret;
        const publicKey = pair?.publicKey.export({ format: 'pem', type: 'spki' }) ?? secret;
        const { value } = await run(json, step('JWT Sign', privateKey, alg, '{"kid":"local"}'));
        const [header, payload, signature] = value.split('.');
        const input = Buffer.from(header + '.' + payload);
        assert.deepEqual(JSON.parse(Buffer.from(header, 'base64url')), {
          alg,
          typ: 'JWT',
          kid: 'local',
        });
        assert.equal(payload, b64(body));
        if (pair)
          assert(
            verify(
              hash,
              input,
              { key: pair.publicKey, dsaEncoding: 'ieee-p1363' },
              Buffer.from(signature, 'base64url'),
            ),
          );
        else assert.equal(createHmac(hash, secret).update(input).digest('base64url'), signature);
        const independent = b64({ alg }) + '.' + payload;
        const bytes = pair
          ? sign(hash, Buffer.from(independent), {
              key: pair.privateKey,
              dsaEncoding: 'ieee-p1363',
            })
          : createHmac(hash, secret).update(independent).digest();
        const token = independent + '.' + bytes.toString('base64url');
        assert.deepEqual((await run(token, step('JWT Verify', publicKey))).value, body);
      }
    }
    const signer = step('JWT Sign', 'demo', 'HS256');
    const verifier = step('JWT Verify', 'demo');
    await assert.rejects(run(json, signer, step('JWT Verify', 'wrong')), /签名验证失败/);
    await assert.rejects(run('{"exp":1}', signer, verifier), /已过期/);
    await assert.rejects(run('{"nbf":9999999999}', signer, verifier), /尚未生效/);
    await assert.rejects(run(json, step('JWT Sign', '', 'None'), verifier), /有效签名/);
  });
  await check('pgp', async (page, run) => {
    async function pair(name) {
      const { value } = await run('', step('Generate PGP Key Pair', 'ECC-256', '', name));
      return {
        pub: value.match(
          /-----BEGIN PGP PUBLIC KEY BLOCK-----[^]*?-----END PGP PUBLIC KEY BLOCK-----/,
        )[0],
        priv: value.match(
          /-----BEGIN PGP PRIVATE KEY BLOCK-----[^]*?-----END PGP PRIVATE KEY BLOCK-----/,
        )[0],
      };
    }
    const a = await pair('A'),
      b = await pair('B');
    for (const [sender, recipient] of [
      [a, a],
      [a, b],
      [b, b],
      [b, a],
    ]) {
      const { value } = await run(
        'MIST',
        step('PGP Encrypt and Sign', sender.priv, '', recipient.pub),
      );
      const decrypt = step('PGP Decrypt and Verify', sender.pub, recipient.priv);
      const decoded = await run(value, decrypt);
      assert.match(decoded.value, /^Signed by [AB][^]*MIST$/);
      await assert.rejects(
        run(value, step('PGP Decrypt and Verify', sender === a ? b.pub : a.pub, recipient.priv)),
      );
    }
  });
  await check('ui', async (page) => {
    const open = async (op, text) => {
      const { panel } = await chooseOperation(page, op);
      const form = page.locator('#ct-' + panel);
      await form.locator('.ct-source').selectOption('text');
      await form.locator('.ct-input').fill(text);
      return form;
    };
    const execute = async (form) => {
      await form.locator('.ct-run').click();
      await form
        .locator('.ct-status')
        .filter({ hasText: /处理完成/ })
        .waitFor();
      return await form.locator('.ct-output').inputValue();
    };
    for (const [op, reverse, input] of [
      ['To Base92', 'From Base92', '中'],
      ['Rail Fence Cipher Encode', 'Rail Fence Cipher Decode', 'A😀BC'],
    ]) {
      const form = await open(op, input);
      const encoded = await execute(form);
      if (op.startsWith('Rail')) assert.equal(encoded, 'AB😀C');
      await form.locator('.ct-use').click();
      if (
        await form
          .locator('.ct-direction option')
          .evaluateAll((options, op) => options.some((o) => o.value === op), reverse)
      )
        await form.locator('.ct-direction').selectOption(reverse);
      else await chooseOperation(page, reverse);
      assert.equal(await execute(form), input);
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        form.locator('.ct-download').click(),
      ]);
      assert.deepEqual(await readFile(await download.path()), Buffer.from(input));
      await download.delete();
    }
    const strings = await open('Strings', 'MIST2026');
    assert.equal(await strings.locator('[data-arg="2"] optgroup').count(), 2);
    assert.equal(await execute(strings), 'MIST2026');
    const crc = await open('CRC Checksum', '123456789');
    assert.equal(await crc.locator('[data-arg="0"] select').inputValue(), 'CRC-32/ISO-HDLC');
    assert.equal(await execute(crc), 'cbf43926');
    await crc.locator('[data-arg="0"] select').selectOption('Custom');
    await crc.locator('.ct-run').click();
    await crc.locator('.ct-status.error').filter({ hasText: /位宽/ }).waitFor();
    assert(await crc.locator('.ct-download').isDisabled());
    const plist = await open('P-list Viewer', xml);
    assert.match(await execute(plist), /My Key => "MIST & 雾"/);
    const machine = await open('Colossus', 'ABCABC');
    const field = (n) => machine.locator('[data-arg="' + n + '"]');
    assert.equal(await machine.locator('.ct-parameters [data-arg]').count(), 53);
    await field(6).locator('select').selectOption('Top Section - Conditional');
    assert(await field(9).isVisible());
    assert(await field(32).isHidden());
    await field(6).locator('select').selectOption('Select Program');
    await field(7).locator('select').selectOption('Letter Count');
    await machine.locator('.ct-run').click();
    await machine
      .locator('.ct-status')
      .filter({ hasText: /处理完成/ })
      .waitFor();
    const [json] = await Promise.all([
      page.waitForEvent('download'),
      machine.locator('.ct-download').click(),
    ]);
    assert.equal(JSON.parse(await readFile(await json.path())).counters[0], 6);
    await json.delete();
  });
  await check('recipe', async (page) => {
    await chooseNativeTask(page, 'native:cyberchef');
    const bake = async (input, ...steps) => {
      await page.locator('#chef-input').fill(input);
      await page.locator('#chef-import-recipe').setInputFiles({
        name: 'test.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(steps)),
      });
      await page
        .locator('#cyberchef-status')
        .filter({ hasText: /配方已导入/ })
        .waitFor();
      await page.locator('#chef-run').click();
      await page
        .locator('#cyberchef-status')
        .filter({ hasText: /处理完成/ })
        .waitFor();
      return page.locator('#chef-output').inputValue();
    };
    const colossus = step('Colossus');
    colossus.args[7] = 'Letter Count';
    colossus.args = colossus.args.filter((_, i) => ![0, 8, 31, 41].includes(i));
    assert.equal(JSON.parse(await bake('ABCABC', colossus)).counters[0], 6);
    assert.equal(await bake('中', step('To Base92'), step('From Base92')), '中');
    assert.equal(await bake('10', step('Convert speed', '[Metric]', '[Metric]')), '10');
    assert.equal(
      await bake('::ffff:192.0.2.1', step('IPv6 Transition Addresses')),
      'IPv4: 192.0.2.1\n',
    );
    assert.equal(
      BigInt(await bake('', step('Pseudo-Random Prime Generator', 12))).toString(2).length,
      12,
    );
    const jwt = await bake('{"message":"MIST"}', step('JWT Sign'), step('JWT Verify'));
    assert.equal(JSON.parse(jwt).message, 'MIST');
  });
} finally {
  await browser.close();
  await rmdir(downloadsPath);
  await site.close();
}
