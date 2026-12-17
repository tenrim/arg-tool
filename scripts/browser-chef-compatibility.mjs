import assert from 'node:assert/strict';
import { checkPrimeSync, createHmac, generateKeyPairSync, verify, sign } from 'node:crypto';
import { readFile, mkdtemp, rmdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { startBrowserTestSite } from './browser-test-site.mjs';
import { chooseOperation, chooseNativeTask } from './browser-navigation.mjs';
import { defaults } from '../public/chef-tools/parameter-model.js';

const { chromium } = createRequire(new URL('../test-tools/package.json', import.meta.url))(
  'playwright',
);
const site = await startBrowserTestSite();
const downloadsPath = await mkdtemp(resolve('.tmp-chef-'));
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
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  page.setDefaultTimeout(15000);
  try {
    await page.route('**/*', (route) =>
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
    await page.close();
  }
}
try {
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
