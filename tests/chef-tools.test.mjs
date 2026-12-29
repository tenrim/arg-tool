import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { classifyCatalogue, GROUPS, searchScore } from '../public/chef-tools/catalog.js';
import { defaults, schemas, recipeArgs } from '../public/chef-tools/schema.js';
import { checkImageSize } from '../public/chef-tools/limits.js';
import { runImageOperation } from '../public/chef-tools/worker-image.js';
import {
  markStraightAlpha,
  storedTiffInput,
  tiffDirectory,
  tiffToPng,
  unassociateTiffPixels,
} from '../public/image-tiff.js';
import { fileKind } from '../public/chef-tools/result-view.js';
import { createRegistry, CHEF_OPERATION_PAIRS } from '../public/capabilities/registry.js';
import { operationFamilies, matchFamilies } from '../public/chef-tools/families.js';
import { INVERSES } from '../public/chef-tools/inverse.js';
import { CHAIN_ONLY_OPERATIONS } from '../public/capabilities/operation-policy.js';
const catalogue = JSON.parse(
  await readFile(new URL('../public/vendor/cyberchef/catalogue.json', import.meta.url), 'utf8'),
);
test('CyberChef 分组只作标题，标签保持原参数索引，旧配方能复用', () => {
  const ops = catalogue.operations;
  for (const [op, definition] of Object.entries(ops)) {
    const values = defaults(definition);
    assert.equal(values.length, definition.args.length, op);
    definition.args.forEach((arg, i) => {
      if (arg.type === 'option') {
        assert.ok(arg.value.includes(values[i]), op + ' ' + arg.name);
        assert.doesNotMatch(values[i], /^\[.*\]$/, op + ' ' + arg.name);
      }
    });
  }
  assert.equal(defaults(ops['CRC Checksum'])[0], 'CRC-32/ISO-HDLC');
  assert.equal(recipeArgs(ops.Strings, ['All', 7, '[ASCII]'])[2], 'Alphanumeric + punctuation (A)');
  const current = defaults(ops.Colossus);
  current[7] = 'Letter Count';
  const old = current.filter((_, i) => ![0, 8, 31, 41].includes(i));
  assert.equal(old.length, 53);
  assert.deepEqual(recipeArgs(ops.Colossus, old), current);
  assert.deepEqual(recipeArgs(ops.Colossus, current), current);
});
test('every pinned operation has a destination and preserved upstream arguments', () => {
  const entries = classifyCatalogue(catalogue);
  assert.equal(entries.length, 505);
  assert.equal(new Set(entries.map((e) => e.op)).size, 505);
  for (const e of entries) {
    assert.ok(GROUPS[e.group]);
    assert.equal(e.panel, GROUPS[e.group].panel);
    const d = catalogue.operations[e.op],
      values = defaults(d);
    assert.equal(values.length, schemas(d).length);
    for (const [i, a] of schemas(d).entries()) {
      if (a.type === 'number') assert.ok(Number.isFinite(values[i]), e.op + ' ' + a.name);
    }
  }
  const entry = (op) => entries.find((e) => e.op === op);
  assert.equal(entry('Resize Image').panel, 'image');
  assert.equal(entry('JSON Beautify').panel, 'datalab');
  assert.equal(entry('MD5').panel, 'file');
  assert.equal(entry('Extract Audio Metadata').panel, 'audio');
  assert.equal(entry('Fork').mode, 'chain');
  assert.equal(entry('Optical Character Recognition').mode, 'retained');
  assert.equal(entry('Remove EXIF').mode, 'task');
  assert.ok(searchScore(entry('Resize Image'), '图片缩放', '调整图片尺寸') > 0);
  assert.ok(
    searchScore(entry('Unique'), '去重', '去重') > searchScore(entry('Sort'), '去重', '排序'),
  );
  assert.deepEqual(defaults(catalogue.operations['Resize Image']), [
    100,
    100,
    'Pixels',
    false,
    'Bilinear',
  ]);
  assert.deepEqual(defaults(catalogue.operations['AES Encrypt'])[0], { option: 'Hex', string: '' });
});
test('TIFF 透明标志按目录和字节序定位，只对重新编码的图像生效', async () => {
  for (const little of [true, false]) {
    const bytes = new Uint8Array(100);
    const view = new DataView(bytes.buffer);
    bytes.fill(little ? 73 : 77, 0, 2);
    view.setUint16(2, 42, little);
    view.setUint32(4, 18, little);
    const tags = [
      [257, 4, 3],
      [338, 3, 1],
      [262, 3, 2],
      [256, 3, 11],
      [277, 3, 4],
    ];
    view.setUint16(18, tags.length, little);
    for (const [i, [id, type, value]] of tags.entries()) {
      const entry = 20 + i * 12;
      view.setUint16(entry, id, little);
      view.setUint16(entry + 2, type, little);
      view.setUint32(entry + 4, 1, little);
      if (type === 3) view.setUint16(entry + 8, value, little);
      else view.setUint32(entry + 8, value, little);
    }
    const source = bytes.slice();
    assert.throws(() => tiffDirectory(bytes.subarray(0, 83)), /目录/);
    await assert.rejects(tiffToPng(bytes.buffer, 32), /超过/);
    const stored = storedTiffInput(bytes.buffer);
    assert.notEqual(stored, bytes.buffer);
    assert.equal(tiffDirectory(new Uint8Array(stored)).tags.get(338).value, 2);
    assert.deepEqual(bytes, source);
    const embedded = await runImageOperation(
      {},
      'Extract LSB',
      bytes.buffer,
      [],
      () => bytes.buffer,
    );
    assert.deepEqual(new Uint8Array(embedded), source);
    assert.equal(tiffDirectory(bytes).width, 11);
    assert.equal(tiffDirectory(bytes).height, 3);
    markStraightAlpha(bytes.buffer);
    assert.equal(view.getUint16(40, little), 2);
    assert.equal(storedTiffInput(bytes.buffer), bytes.buffer);
    assert.equal(bytes.filter((value, i) => value !== source[i]).length, 1);
    view.setUint16(40, 3, little);
    assert.throws(() => markStraightAlpha(bytes.buffer), /透明度标记/);
  }
});

test('TIFF 预乘颜色按透明度还原，保留全透明和不透明样本', () => {
  for (const Type of [Uint8Array, Uint8ClampedArray]) {
    const samples = Type.of(7, 8, 9, 0, 0, 1, 0, 1, 86, 30, 107, 127, 225, 46, 79, 255);
    assert.deepEqual(
      [...unassociateTiffPixels(samples)],
      [7, 8, 9, 0, 0, 255, 0, 1, 172, 60, 214, 127, 225, 46, 79, 255],
    );
  }
});

test('二维码按实际版本、留白和纠错级别限制 PNG 放大，不对矢量分配位图', async () => {
  const op = 'Generate QR Code';
  for (const [size, margin] of [
    [0, 4],
    [33, 4],
    [1.5, 4],
    [1, -1],
    [1, 65],
  ])
    assert.throws(() => checkImageSize(op, ['PNG', size, margin], 1), /模块/);
  const calls = [];
  const encode = (text, args) => {
    calls.push([text, ...args]);
    const probe = new Uint8Array(24);
    probe.set([137, 80, 78, 71, 13, 10, 26, 10]);
    const size = (21 + 2 * args[2]) * args[1];
    new DataView(probe.buffer).setUint32(16, size);
    new DataView(probe.buffer).setUint32(20, size);
    return probe.buffer;
  };
  const run = (format, margin) =>
    runImageOperation({}, op, 'SQ', [format, 32, margin, 'High'], encode);
  assert.equal(new DataView(await run('PNG', 4)).getUint32(16), 928);
  assert.deepEqual(calls.splice(0), [
    ['SQ', 'PNG', 1, 4, 'High'],
    ['SQ', 'PNG', 32, 4, 'High'],
  ]);
  await assert.rejects(run('PNG', 64), /8 百万像素/);
  assert.deepEqual(calls.splice(0), [['SQ', 'PNG', 1, 64, 'High']]);
  await run('SVG', 64);
  assert.deepEqual(calls, [['SQ', 'SVG', 32, 64, 'High']]);
});

test('image allocations and generated output formats retain actual binary semantics', () => {
  assert.doesNotThrow(() => checkImageSize('Resize Image', [50, 50, 'Percent'], 100, [1000, 1000]));
  assert.throws(() => checkImageSize('Resize Image', [500, 500, 'Percent'], 100, [2000, 2000]));
  assert.throws(() => checkImageSize('Generate Image', ['Bits', 64, 2048], 100000));
  assert.throws(() => checkImageSize('Crop Image', [8, 8, 10, 10, false], 100, [16, 16]));
  assert.throws(() => checkImageSize('Rotate Image', [45], 100, [4000, 2000]));
  assert.equal(fileKind(Uint8Array.from([137, 80, 78, 71])).ext, 'png');
  assert.equal(fileKind(Uint8Array.from([31, 139])).ext, 'gz');
  assert.equal(fileKind(new TextEncoder().encode('%PDF-1.4')).ext, 'pdf');
  assert.equal(
    fileKind(new TextEncoder().encode('<svg></svg>'), 'Generate QR Code', ['SVG']).image,
    true,
  );
});

test('five capability categories distinguish tool operations, fixed references and explanatory knowledge', async () => {
  const { toolGroups } = await import('../public/navigation.js');
  assert.deepEqual(
    toolGroups.map((g) => g.name),
    ['编解码与加解密', '资料查询', '图片音视频与文件处理', '其他工具', '科普'],
  );
  assert.deepEqual(
    toolGroups.map((g) => g.sections.length),
    [11, 6, 6, 9, 4],
  );
  for (const [key, count] of [
    ['game-scripts', 8],
    ['special-encoding', 17],
  ])
    assert.equal(toolGroups[0].sections.find((s) => s.id === key)?.items.length, count, key);
  assert.deepEqual(
    toolGroups[1].sections
      .find((section) => section.id === 'language-reference')
      .items.filter(([route]) => route === 'classical-music'),
    [['classical-music', '古典音乐资料']],
  );
  assert.ok(
    !toolGroups.some((group) =>
      group.sections.some((section) => section.items.some(([route]) => route === 'integerseq')),
    ),
    'retired curated integer sequences remain absent',
  );
  assert(
    !toolGroups.some((group) => group.sections.some((section) => section.id === 'visual-notes')),
    'notebook drawing views are outside the tool catalogue',
  );
  assert.deepEqual(
    toolGroups[4].sections.map((section) => section.id),
    toolGroups.slice(0, 4).map((group) => 'learn-' + group.id),
  );
  assert.deepEqual(
    toolGroups[4].sections.map((section) => section.name),
    toolGroups.slice(0, 4).map((group) => group.name + '知识'),
  );
  assert.deepEqual(toolGroups[1].sections.find((section) => section.id === 'technical').items, [
    ['it-reference', 'IT 固定资料'],
    ['oeis', 'OEIS 数列在线查询'],
  ]);
  const sections = toolGroups[0].sections;
  for (const name of [
    '字符与数字',
    '通用与传输编码',
    '符号与通信编码',
    '古典密码与密码机',
    '现代加密',
    '签名、口令与密钥',
    '密文识别与分析',
    '文字、语言与提取',
    '数据格式与排版',
  ])
    assert.ok(
      sections.some((s) => s.name === name),
      name + ' is directly represented',
    );
  const entries = classifyCatalogue(catalogue),
    entry = (op) => entries.find((e) => e.op === op);
  for (const [op, group] of Object.entries({
    ROT13: 'classical',
    'Vigenère Decode': 'classical',
    Enigma: 'machines',
    'AES Decrypt': 'symmetric',
    'RSA Encrypt': 'publickey',
    'ECDSA Verify': 'signatures',
    Bcrypt: 'derivation',
    'JWT Verify': 'credentials',
    'From Base64': 'base',
    'From Hex': 'radix',
    'URL Decode': 'webencoding',
    'Decode text': 'charset',
    'To Morse Code': 'symbolic',
    'From COBS': 'binaryencoding',
  }))
    assert.equal(entry(op).group, group, op);
  assert.equal(
    entries.filter((e) => e.mode === 'task').length,
    489,
    'original engine classification is preserved separately from the active discovery policy',
  );
  const registry = createRegistry(catalogue);
  assert.deepEqual(
    registry.entries
      .filter((e) => e.mode === 'recipe-only')
      .flatMap((e) => e.sourceOperationIds)
      .sort(),
    [...CHAIN_ONLY_OPERATIONS].sort(),
  );
  assert.equal(entries.filter((e) => e.mode === 'chain').length, 10);
  for (const e of entries.filter((e) => ['task', 'existing'].includes(e.mode)))
    assert.ok(
      toolGroups.some((g) =>
        g.items.some((i) => i[0] === e.panel + '/' + e.group || i[0] === e.panel),
      ),
      e.op,
    );
  assert.ok(toolGroups[3].items.some((i) => i[0] === 'cyberchef'));
  assert.ok(!toolGroups[0].items.some((i) => i[0] === 'cyberchef'));
  const unknown = structuredClone(catalogue);
  unknown.operations['Unclassified future operation'] = { args: [] };
  assert.throws(() => classifyCatalogue(unknown), /尚未分类/);
});

test('Chef discovery families preserve every real direction with one canonical owner', () => {
  const rows = classifyCatalogue(catalogue),
    registry = createRegistry(catalogue),
    families = operationFamilies(rows, registry);
  assert.equal(new Set(families.map((family) => family.id)).size, families.length);
  assert.deepEqual(
    families.flatMap((family) => family.rows.map((row) => row.op)).sort(),
    Object.keys(catalogue.operations).sort(),
  );
  for (const [first, second] of CHEF_OPERATION_PAIRS) {
    if (!catalogue.operations[first] || !catalogue.operations[second]) continue;
    const family = families.find((item) => item.rows.some((row) => row.op === first));
    assert.equal(INVERSES[first], second);
    assert.equal(INVERSES[second], first);
    if (CHAIN_ONLY_OPERATIONS.includes(first)) {
      assert.ok(
        CHAIN_ONLY_OPERATIONS.includes(second),
        'recipe policy keeps actual paired directions together',
      );
      assert.equal(family.owner.listed, false);
      assert.ok(
        families.find((item) => item.rows.some((row) => row.op === second)),
        'the complete palette preserves the other raw operation',
      );
      continue;
    }
    assert.equal(
      family.id,
      registry.byOperation.get(second).id,
      `${first} and ${second} discover one family`,
    );
    assert.ok(family.directions.some((direction) => direction.op === first));
    assert.ok(family.directions.some((direction) => direction.op === second));
  }
  const hash = families.find((family) => family.rows.some((row) => row.op === 'SHA2'));
  assert.equal(hash.id, 'topic:hash-digests');
  assert.ok(hash.directions.some((direction) => direction.op === 'SHA2'));
  assert.ok(hash.directions.some((direction) => direction.op === 'MD5'));
  for (const direction of hash.directions)
    assert.equal(
      INVERSES[direction.op],
      undefined,
      'hash variants are algorithms, not inverse operations',
    );
  const signatures = registry.byOperation.get('ECDSA Sign');
  assert.equal(
    signatures.id,
    registry.byOperation.get('ECDSA Verify').id,
    'one ECDSA workbench owns its related actions',
  );
  assert.equal(signatures.id, 'topic:ecdsa');
  assert.equal(signatures.reversible, false);
  assert.equal(INVERSES['ECDSA Sign'], undefined);
  assert.equal(INVERSES['ECDSA Verify'], undefined);
});

test('raw operation search reaches one family while selecting the requested actual direction', () => {
  const families = operationFamilies(classifyCatalogue(catalogue), createRegistry(catalogue));
  for (const op of ['To Base64', 'From Base64', 'AES Encrypt', 'AES Decrypt']) {
    const matches = matchFamilies(families, op),
      first = matches[0];
    assert.ok(first, op);
    assert.equal(first.op, op);
    assert.equal(matches.filter((family) => family.id === first.id).length, 1);
    assert.equal(first.directions.filter((direction) => direction.op === op).length, 1);
    assert.deepEqual(
      first.directions.map((direction) => direction.op).sort(),
      first.rows.map((row) => row.op).sort(),
      'every topic member remains a real selectable operation',
    );
    if (op.startsWith('AES'))
      assert.equal(first.directions.length, 2, 'the AES inverse pair remains intact');
    else assert.equal(first.id, 'topic:base-family');
  }
  for (const op of ['PGP Sign', 'PGP Verify', 'Extract dates', 'Extract URLs', 'SHA2', 'MD5']) {
    const first = matchFamilies(families, op)[0];
    assert.ok(first, op);
    assert.equal(first.op, op);
    assert.equal(first.id, createRegistry(catalogue).byOperation.get(op).id);
    assert.equal(
      first.directions.filter((direction) => direction.op === op).length,
      1,
      'a topic selection retains one exact executable action',
    );
  }
  const both = matchFamilies(families, 'Base64').filter((family) =>
    family.rows.some((row) => ['To Base64', 'From Base64'].includes(row.op)),
  );
  assert.equal(both.length, 1);
  assert.throws(
    () => operationFamilies(classifyCatalogue(catalogue), { byOperation: new Map() }),
    /缺少统一登记/,
  );
});

test('family defaults follow declared directions instead of alphabetically choosing decrypt', () => {
  const registry = createRegistry(catalogue),
    rows = classifyCatalogue(catalogue),
    families = operationFamilies(rows, registry);
  for (const family of families.filter((item) => item.directions.length > 1)) {
    const first = family.directions[0].op,
      second = family.directions[1].op;
    assert.equal(matchFamilies([family], '')[0].op, first, family.id);
    assert.equal(
      matchFamilies([family], '', { preferred: second })[0].op,
      second,
      'an explicit preferred direction remains selected',
    );
    assert.equal(
      matchFamilies([family], second)[0].op,
      second,
      'a specific raw decode/decrypt search takes priority',
    );
  }
  const nativeOwned = registry.entries.find(
    (entry) => entry.id.startsWith('native:') && entry.sourceOperationIds.length > 1,
  );
  assert.ok(nativeOwned);
  const row = rows.find((item) => item.op === nativeOwned.sourceOperationIds[1]);
  const local = operationFamilies([row], registry);
  assert.equal(local.length, 1);
  assert.equal(
    matchFamilies(local, '')[0].op,
    row.op,
    'a partial native palette only offers its actual local operation',
  );
  assert.deepEqual(
    local[0].directions.map((direction) => direction.op),
    [row.op],
  );
});
