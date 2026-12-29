import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { startBrowserTestSite } from './browser-test-site.mjs';
import { chooseOperation, chooseNativeTask } from './browser-navigation.mjs';
import { defaults } from '../public/chef-tools/parameter-model.js';

const { chromium } = createRequire(new URL('../test-tools/package.json', import.meta.url))(
  'playwright',
);
const { operations } = JSON.parse(await readFile('public/vendor/cyberchef/catalogue.json'));
const step = (op, changed = {}) => ({
  op,
  args: Object.assign(defaults(operations[op]), changed),
});
const selected = process.argv.slice(2);
const site = await startBrowserTestSite();
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ['--disable-background-networking', '--no-first-run'],
  });
  const context = await browser.newContext({
    timezoneId: 'Asia/Shanghai',
    serviceWorkers: 'block',
  });
  await context.route('**/*', (route) =>
    route
      .request()
      .url()
      .startsWith(site.base + '/')
      ? route.continue()
      : route.abort(),
  );
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(site.base + '/#coordinates');
  const task = page.locator('#ct-time');
  const run = async (op, input, params, error) => {
    if (!(await task.isVisible()) || (await task.getAttribute('data-operation')) !== op)
      await chooseOperation(page, op);
    for (const [index, value] of Object.entries(params)) {
      const field = task
        .locator('.ct-parameters [data-arg="' + index + '"]')
        .locator('input, textarea, select')
        .last();
      const type = await field.evaluate((el) => (el.tagName === 'SELECT' ? 'select' : el.type));
      if (type === 'select') await field.selectOption(value);
      else if (type === 'checkbox') await field.setChecked(value);
      else await field.fill(String(value));
    }
    await task.locator('.ct-input').fill(input);
    await task.locator('.ct-run').click();
    await task.locator('.ct-run:enabled').waitFor();
    const status = await task.locator('.ct-status').innerText();
    const result = task.locator('.ct-result');
    const detail = op + ' / ' + input + ' / ' + status;
    if (error) {
      assert.match(status, error, detail);
      assert.equal(await result.getAttribute('data-state'), 'empty', detail);
      assert.equal(await task.locator('.ct-actions button:enabled').count(), 0, detail);
      assert.equal(await result.locator('.ct-output').count(), 0, detail);
      return;
    }
    assert.match(status, /处理完成/, detail);
    assert.equal(await result.getAttribute('data-state'), 'ready', detail);
    assert(await task.locator('.ct-download').isEnabled(), detail);
    return result.locator('.ct-output').inputValue();
  };
  const bake = (input, ...steps) =>
    page.evaluate(
      async ({ input, steps }) => {
        const { CyberChefClient } = await import('./cyberchef-client.js');
        const client = new CyberChefClient();
        try {
          const result = await client.bake(input, steps, { structured: true });
          return { value: result.dish.value, bytes: Array.from(result.bytes) };
        } finally {
          client.close();
        }
      },
      { input, steps },
    );

  if (!selected.length || selected.includes('dates')) {
    const delta = 'DateTime Delta';
    const translate = 'Translate DateTime Format';
    const parse = 'Parse DateTime';
    const fmt = 'YYYY-MM-DD HH:mm:ss';
    const standard = 'DD/MM/YYYY HH:mm:ss';
    for (const op of [parse, translate, delta]) {
      const args = { 1: fmt, ...(op === delta ? { 2: 'Add', 6: 1 } : { 2: 'UTC' }) };
      await run(op, '2023-02-29 12:34:56', args, /日期或时间无效/);
      assert.match(await run(op, '2024-02-29 12:34:56', args), /12:34:5[67]/);
      await run(op, '2024-04-31 00:00:00', args, /日期或时间无效/);
      await run(op, '31/02/2024 00:00:00', { 1: standard }, /日期或时间无效/);
      await run(op, 'not-a-date', {}, /日期或时间无效/);
    }
    assert.match(await run(parse, '', {}), /Format string tokens/);
    const ny = 'America/New_York';
    for (const op of [parse, translate])
      await run(op, '09/03/2025 02:10:00', { 1: standard, 2: ny }, /不存在/);
    const back = { 1: standard, 2: 'UTC', 3: standard, 4: ny };
    assert.equal(await run(translate, '09/03/2025 06:59:59', back), '09/03/2025 01:59:59');
    assert.equal(await run(translate, '09/03/2025 07:00:00', back), '09/03/2025 03:00:00');
    assert.equal(
      await run(translate, '2025-03-09 02:30:00 -0500', {
        1: fmt + ' ZZ',
        2: ny,
        3: fmt,
        4: 'UTC',
      }),
      '2025-03-09 07:30:00',
    );
    assert.equal(
      await run(translate, '-0500 2025-03-09 02:30:00', { 1: 'ZZ ' + fmt }),
      '2025-03-09 07:30:00',
    );
    assert.equal(
      await run(translate, '2025-03-09 02:30:00 +00', { 1: fmt + ' Z' }),
      '2025-03-09 02:30:00',
    );
    await run(translate, '2025-03-30 01:30:00', { 1: fmt, 2: 'Europe/London' }, /不存在/);
    assert.equal(
      await run(translate, '2024-02-29 12:34:56', { 1: fmt, 2: 'UTC', 3: '[Invalid format.]' }),
      'Invalid format.',
    );
    for (const [action, days, expected] of [
      ['Add', 0.25, '01/12/2025 11:30:00'],
      ['Add', 0.5, '01/12/2025 17:30:00'],
      ['Add', 1.5, '02/12/2025 17:30:00'],
      ['Subtract', 0.5, '30/11/2025 17:30:00'],
    ]) {
      assert.equal(
        await run(delta, '01/12/2025 05:30:00', { 1: standard, 2: action, 3: days, 6: 0 }),
        expected,
      );
    }
    assert.equal(
      await run(delta, '01/01/1970 00:00:00', { 2: 'Add', 3: 0.29 }),
      '01/01/1970 06:57:36',
    );
    assert.equal(
      await run(delta, '01/01/1970 00:00:00.000', { 1: standard + '.SSS', 3: 0, 6: 1.001 }),
      '01/01/1970 00:00:01.001',
    );
    await assert.rejects(
      bake('31/02/2024 00:00:00', step(parse), step('To Hex')),
      /日期或时间无效/,
    );
    console.log('日期加减、无效日期、夏令时跳时、处理链中断通过');
  }

  if (!selected.length || selected.includes('unix')) {
    const to = 'To UNIX Timestamp';
    const from = 'From UNIX Timestamp';
    const us = 'Microseconds (μs)';
    const ns = 'Nanoseconds (ns)';
    const utc = 'Tue 14 November 2023 22:13:20 UTC';
    for (const input of ['1700000000', '1.7e9', '1700000000 (' + utc + ')'])
      assert.equal(await run(from, input, { 0: 'Seconds (s)' }), utc);
    for (const [unit, input, expected] of [
      ['Seconds (s)', '-1.000000001', 'Wed 31 December 1969 23:59:58 UTC'],
      ['Milliseconds (ms)', '-.0001', 'Wed 31 December 1969 23:59:59.999 UTC'],
      [us, '-1e-3', 'Wed 31 December 1969 23:59:59.999 UTC'],
      [ns, '1.699999999999999999e18', 'Tue 14 November 2023 22:13:19.999 UTC'],
    ])
      assert.equal(await run(from, input, { 0: unit }), expected);
    for (const input of ['1,700,000,000', '1 700 000 000', '2024-03-11', '1\n2', '1 note'])
      await run(from, input, {}, /完整数字/);
    for (const [unit, input, expected] of [
      [us, '1970-01-01T00:00:00.000001Z', '1'],
      [us, '1969-12-31T23:59:59.999999Z', '-1'],
      [us, '2000-01-01T12:00:00.123456Z', '946728000123456'],
      [us, '1970-01-01T00:00:00.001000Z', '1000'],
      [ns, '1970-01-01T00:00:00.000000500Z', '500'],
      [ns, '1970-01-01T08:00:00.000000001+08:00', '1'],
      [ns, '2000-01-01T12:00:00.123456789Z', '946728000123456789'],
    ])
      assert.equal(await run(to, input, { 0: unit, 1: true, 2: false }), expected);
    await run(to, '2023-02-29T00:00:00Z', {}, /日期或时间戳无效/);
    const date = await bake(
      '1969-12-31T23:59:59.999999Z',
      step(to, { 0: us }),
      step(from, { 0: us }),
    );
    assert.equal(date.value, 'Wed 31 December 1969 23:59:59.999 UTC');
    assert.equal(Buffer.from(date.bytes).toString('utf8'), date.value);
    await assert.rejects(bake('1,700,000,000', step(from), step('To Hex')), /完整数字/);
    console.log('UNIX 时间戳整段校验、微纳秒精度、带日期回读通过');
  }
  if (!selected.length || selected.includes('coordinates')) {
    const distance = 'Haversine distance';
    const convert = 'Convert co-ordinate format';
    const dd = 'Decimal Degrees';
    const dms = 'Degrees Minutes Seconds';
    const out = { 0: dd, 1: 'Comma', 2: dd, 3: 'Comma', 4: 'None', 5: 6 };
    const metres = Math.PI * 6371000;
    for (const lat of [8, 12, 82, 58]) {
      const antipodes = [lat, 0, -lat, 180].join(',');
      assert.equal(Number(await run(distance, antipodes, {})), metres);
    }
    const near = Number(await run(distance, '8,0,-8,179.9999999', {}));
    assert(near < metres && metres - near < 0.02);
    for (const input of ['116.4,39.9,121.5,31.2', '95,0,45,0', '0,181,0,0'])
      await run(distance, input, {}, /纬度.*经度/);
    const normal = Number(await run(distance, '39.9,116.4,31.2,121.5', {}));
    assert(Math.abs(normal - 1071285.779594334) < 1e-6);
    const point = '8,0,-8,180';
    const arc = await bake(Buffer.from(point).toString('hex'), step('From Hex'), step(distance));
    assert.equal(Number(arc.value), metres);
    assert.equal(Number(Buffer.from(arc.bytes).toString('ascii')), metres);
    await assert.rejects(bake('95,0,45,0', step(distance), step('To Hex')), /纬度/);

    for (const input of ['12.5,45W', '12.5 N,45 W', '12.5,-45'])
      assert.equal(await run(convert, input, out), '12.5°,-45°,');
    for (const input of ['-32 S,151.2 E', '91,45', '35,181', '1e2,20', '12E,45N', '1,2,3,4'])
      await run(convert, input, out, /纬度/);
    assert.equal(await run(convert, '1e-4,100', out), '0.0001°,100°,');
    assert.equal(await run(convert, '1.25e-4,110', out), '0.000125°,110°,');
    assert.equal(
      await run(convert, 'N1e-4 E100', { ...out, 1: 'Direction Preceding' }),
      '0.0001°,100°,',
    );
    const dmsOut = { ...out, 2: dms, 4: 'After', 5: 3 };
    const converted = await run(convert, '39.9,116.4', dmsOut);
    assert.equal(converted, '39° 54\' 0" N,116° 24\' 0" E,');
    assert.equal(
      await run(convert, '12.99999999,-88.99999999', dmsOut),
      '13° 0\' 0" N,89° 0\' 0" W,',
    );
    assert.equal(
      await run(convert, '12.99999999,-88.99999999', { ...dmsOut, 2: 'Degrees Decimal Minutes' }),
      "13° 0' N,89° 0' W,",
    );
    await chooseNativeTask(page, 'native:coordinates');
    const [lat, lon] = converted.split(',');
    await page.locator('#coord-lat').fill(lat);
    await page.locator('#coord-lon').fill(lon);
    await page.locator('#coord-run').click();
    await page.waitForFunction(() => document.getElementById('coord-output').value);
    const native = await page.locator('#coord-output').inputValue();
    const compact = native.match(/39°54′0\.000″N\s+116°24′0\.000″E/)?.[0];
    assert.ok(compact, native);
    assert.equal(
      await run(convert, compact, { ...out, 0: dms, 1: 'Direction Following' }),
      '39.9°,116.4°,',
    );
    assert.equal(
      await run(convert, compact.replace(/\s+/, ','), { ...out, 0: dms }),
      '39.9°,116.4°,',
    );
    assert.equal(await run(convert, '12°30′0″S,45°0′0″W', { ...out, 0: dms }), '-12.5°,-45°,');
    const pair = await bake('12.5,45W', step(convert, dmsOut), step(convert, { ...out, 0: dms }));
    assert.equal(pair.value, '12.5°,-45°,');
    // CyberChef emits U+00B0 as a single byte in its original byte string.
    assert.deepEqual(pair.bytes, [...Buffer.from('12.5°,-45°,', 'latin1')]);
    await chooseNativeTask(page, 'native:cyberchef');
    await page.locator('#cyberchef-stage[data-ready=true]').waitFor();
    await page.locator('#chef-input').fill(point);
    await page.locator('#chef-import-recipe').setInputFiles({
      name: 'distance.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify([step(distance)])),
    });
    await page.locator('#cyberchef-status').filter({ hasText: '配方已导入' }).waitFor();
    await page.locator('#chef-run').click();
    await page.locator('#chef-run:enabled').waitFor();
    assert.match(await page.locator('#cyberchef-status').innerText(), /处理完成/);
    assert.equal(Number(await page.locator('#chef-output').inputValue()), metres);
    await chooseNativeTask(page, 'native:geo-distance');
    for (const [field, value] of Object.entries({ lat1: '8', lon1: '0', lat2: '-8', lon2: '180' }))
      await page.locator('#geo-distance-' + field).fill(value);
    await page.locator('#geo-distance-run').click();
    const nativeResult = page.locator('#geo-distance-result');
    await nativeResult.filter({ hasText: '6371.0088 km' }).waitFor();
    const expected = Math.PI * 6371.0088;
    const summary = await nativeResult.innerText();
    assert(summary.includes(expected.toFixed(6) + ' km'), summary);
    assert(summary.includes((expected * 1000).toFixed(3) + ' m'), summary);
    console.log('坐标解析、双向进位、原生互用、对跖点与两种球半径通过');
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await site.close();
}
