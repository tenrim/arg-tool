import test from 'node:test';
import assert from 'node:assert/strict';
import { inputWarnings, errorGuidance } from '../public/chef-tools/input-diagnostics.js';
import { csvRows, csvStatistics, csvToJson, sortCsvRows } from '../public/chef-tools/csv-table.js';
import {
  jsonLayout,
  jsonTable,
  parseJson,
  phpSerialize,
  phpDeserialize,
  toYaml,
  fromYaml,
} from '../public/chef-tools/structured-data.js';
import { checkXmlDocument, xmlLayout } from '../public/chef-tools/xml-layout.js';
import { lzmaBytes, withEndMarker } from '../public/chef-tools/lzma-bytes.js';

test('LZMA-Alone 保留所有原始字节，已知和未知长度、终止标记与截断分别核验', () => {
  // Interoperability fixtures produced independently with Python liblzma.
  const bytes = (hex) => Uint8Array.from(Buffer.from(hex, 'hex')).buffer;
  for (const [hex, raw] of [
    ['5d00008000ffffffffffffffff003198490d4a511823fffffde1a000', '636166c3a9'],
    ['5d00008000ffffffffffffffff0060201cfffffffff0000000', 'c080'],
    ['5d00008000ffffffffffffffff0076a80c107ffffffff8000000', 'eda080'],
    ['5d00008000ffffffffffffffff007f8013ebcf470bfffffc022000', 'ff00c3a9'],
    ['5d00008000ffffffffffffffff0076a813aed63fd0b1e1bffffee07000', 'eda0bdedb982'],
  ]) {
    const input = bytes(hex),
      header = new DataView(input);
    assert.deepEqual(lzmaBytes(input), bytes(raw));
    assert.throws(() => lzmaBytes(input.slice(0, -1)), /LZMA/);
    header.setBigUint64(5, BigInt(raw.length / 2), true);
    assert.deepEqual(lzmaBytes(input), bytes(raw));
    header.setBigUint64(5, 1n, true);
    assert.throws(() => lzmaBytes(input), /LZMA/);
    header.setBigUint64(5, 33554433n, true);
    assert.throws(() => lzmaBytes(input), /32 MB/);
    assert.deepEqual(withEndMarker(input), bytes(hex));
  }
  assert.equal(lzmaBytes(bytes('5d0000800000000000000000000000000000')).byteLength, 0);
  assert.throws(() => lzmaBytes(bytes('ff00008000ffffffffffffffff0000000000')), /LZMA/);
  assert.throws(() => lzmaBytes(bytes('5d')), /LZMA/);
});

test('LZMA 的非默认上下文和重叠字典回读在扩容时保持完整', () => {
  const zipped = Uint8Array.from(
    Buffer.from(
      '3800000100ffffffffffffffff00209084ba08900c6c959039c9cef223e81d1a352ec85365724e276b47a247de8106296348bb503cd2081db59f3b628eb91c37425250ddf55d4d34e865d4e9d3a53fcf8960834618ec38df4b34c6d3b21b9185f38381c065c42553f8f59120752e2f43fffffd6eb000',
      'hex',
    ),
  );
  const raw = ('ABC'.repeat(8) + 'defg' + 'HIJ'.repeat(3)).repeat(5000);
  assert.deepEqual(Buffer.from(lzmaBytes(zipped.buffer)), Buffer.from(raw));
});
test('JSON5 的注释、引号、重复键与标准 JSON 使用相同的保真检查', () => {
  const layout = (input, parsed) => jsonLayout(input, [' ', true], () => JSON.stringify(parsed));
  for (const text of [
    '{"位置":35,"位置":82,}',
    "{位置:35,/* : */'位置':82}",
    "{'位置':35,// :\n '\\u4f4d置':82}",
  ])
    assert.throws(() => layout(text, { 位置: 82 }), /重复字段/);
  const value = { a: 'x:y', b: [{ a: 3 }], id12345678901234567890: 1 };
  assert.deepEqual(
    JSON.parse(layout("{a:'x:y',b:[/* c:d */ {a:3}], id12345678901234567890:1,}", value)),
    value,
  );
  assert.throws(() => parseJson('{"a":9007199254740993}', false), /精确转换/);
  assert.deepEqual(parseJson('{"a":"9007199254740993"}', false), { a: '9007199254740993' });
});
test('PHP 的布尔标量、非 ASCII 字节长度、键名与嵌套字符串完整交接', () => {
  const encode = (data) => new TextDecoder().decode(phpSerialize(null, [], () => data));
  const decode = (data, original) =>
    new TextDecoder().decode(phpDeserialize(data, [true], original));
  assert.equal(
    decode('b:0;', () => false),
    'false',
  );
  assert.equal(
    decode('b:1;', () => true),
    'true',
  );
  const js = 'a:1:{s:1:"é";s:9:"🌄s:1:"x"";}';
  const utf8 = 'a:1:{s:2:"é";s:11:"🌄s:1:"x"";}';
  assert.equal(encode(js), utf8);
  assert.equal(
    decode(utf8, (x) => x),
    js,
  );
  assert.equal(
    decode(js, (x) => x),
    js,
  );
  assert.throws(() => decode('s:1:"ab";', (x) => x), /长度/);
});
test('PHP 输出有效 JSON 时仅把负整数键转为字符串，保留负数值和字符串内容', () => {
  const source =
    'a:4:{i:-1;i:-2;s:2:"-2";a:1:{i:-3;s:5:"i:-8;";}i:-9223372036854775808;N;s:5:"i:-7;";b:0;}';
  const adapt = (input, json) => new TextDecoder().decode(phpDeserialize(input, [json], (x) => x));
  assert.equal(
    adapt(source, true),
    'a:4:{s:2:"-1";i:-2;s:2:"-2";a:1:{s:2:"-3";s:5:"i:-8;";}s:20:"-9223372036854775808";N;s:5:"i:-7;";b:0;}',
  );
  assert.equal(adapt(source, false), source);
  assert.equal(adapt('i:-8;', true), 'i:-8;');
});
test('JSON 导出 CSV 时区分空表、零列记录和只有一个空字段的记录', () => {
  const opts = [',', '\r\n', 'Array of arrays'];
  const unexpected = () => assert.fail('不能导出无列的记录');
  assert.equal(jsonTable('[]', opts, unexpected), '');
  assert.throws(() => jsonTable('[[]]', opts, unexpected), /第 1 行.*零列/);
  assert.throws(() => jsonTable('[["前"],[],["后"]]', opts, unexpected), /第 2 行.*零列/);
  const csv = jsonTable('[[""],[""]]', opts, unexpected);
  assert.equal(csv, '""\r\n""\r\n');
  assert.deepEqual(csvToJson(csv, opts), [[''], ['']]);
});
test('CSV 分列分行按 Unicode 码点处理，导出拒绝写入有歧义的分隔组合', () => {
  const text = 'name💡code\nwest💡007\neast💡008';
  assert.deepEqual(csvToJson(text, ['💡', '\n', 'Array of dictionaries']), [
    { name: 'west', code: '007' },
    { name: 'east', code: '008' },
  ]);
  assert.deepEqual(csvRows('💡"🌙"🌙"""💡"💡🌙', '💡', '🌙'), [
    ['', '🌙'],
    ['"💡', ''],
  ]);
  assert.deepEqual(csvRows('1💡💡2|3', '💡|'), [['1', '', '2', '3']]);
  for (const [cell, line] of [
    ['"', '\r\n'],
    ['\r', '\r\n'],
    ['||', '\n'],
    [',;', '\n'],
    [',', ';;'],
  ])
    assert.throws(() => jsonTable('[{"n":"007"}]', [cell, line], () => assert.fail()), /CSV/);
});
test('XPath 只在完整文档中查询，空匹配不与缺失的结束标签混同', () => {
  for (const bad of [
    '<root><item>Hello</root>',
    '<root><item>AB</item><item>CD</root>',
    '<left/><right/>',
    'text<node/>',
    '',
  ])
    assert.throws(() => checkXmlDocument(bad), /XML/);
  checkXmlDocument(
    '<?xml version="1.0"?><root><!--</x>--><item>AB</item><item><![CDATA[CD]]></item></root>',
  );
});
test('JSON 排版保留数值原文，转换遇到可能丢失的数值或同名键必须明确报错', () => {
  const text = '{"z":[12345678901234567890,1e320,-0,0.123456789012345678901],"a":"\\"id\\":22"}';
  const compact = jsonLayout(text, []);
  assert.equal(compact, text);
  const pretty = jsonLayout(text, ['  ', true]);
  assert.ok(pretty.indexOf('"a"') < pretty.indexOf('"z"'));
  for (const value of ['12345678901234567890', '1e320', '-0', '0.123456789012345678901'])
    assert.ok(pretty.includes(value));
  assert.throws(() => jsonLayout('{"a":{"inner":1},"\\u0061":2}', []), /重复字段/);
  for (const number of ['12345678901234567890', '1e320', '0.123456789012345678901', '1e-800']) {
    assert.throws(() => toYaml('{"a":' + number + '}', [], () => assert.fail()), /精确转换/);
    assert.throws(() => jsonLayout('{a:' + number + '}', [' '], () => assert.fail()), /精确转换/);
  }
  assert.throws(
    () => fromYaml('a: 12345678901234567890', [], () => ({ a: 12345678901234567890 })),
    /精确转换/,
  );
  assert.deepEqual(
    toYaml('{"id":"12345678901234567890","x":1.50}', [], (x) => x),
    { id: '12345678901234567890', x: 1.5 },
  );
});
test('CSV 逐行验证列数，数组模式保留重名表头与空列，转出取所有行字段并集', () => {
  const opts = [',', '\r\n', 'Array of dictionaries'];
  for (const text of ['id,id,tag\n001,002,ok', 'a,b\n1,2,3', 'a,b\n1'])
    assert.throws(() => csvToJson(text, opts), /重名|表头/);
  assert.deepEqual(csvRows('\uFEFFid,id,tag\n001,002,ok\n\n'), [
    ['id', 'id', 'tag'],
    ['001', '002', 'ok'],
  ]);
  assert.deepEqual(csvRows('A;B\r\n"with\r\nline";"x""y"\r\n\r\n;\r\n""', ';'), [
    ['A', 'B'],
    ['with\r\nline', 'x"y'],
    ['', ''],
    [''],
  ]);
  assert.deepEqual(csvToJson('a,b\n00,3\n\n', opts), [{ a: '00', b: '3' }]);
  assert.deepEqual(csvRows('a\n""\n\n\n'), [['a'], ['']]);
  for (const bad of ['a,b\n1,"open', 'bad"quote', '"x"trailing'])
    assert.throws(() => csvRows(bad), /双引号/);
  const rows = jsonTable(
    '[{"id":1,"name":"甲"},{"id":2,"tag":12345678901234567890},{"__proto__":false}]',
    opts,
    (v) => v,
  );
  assert.deepEqual(rows, [
    ['id', 'name', 'tag', '__proto__'],
    ['1', '甲', '', ''],
    ['2', '', '12345678901234567890', ''],
    ['', '', '', 'false'],
  ]);
});
test('CSV 极值及相消后的平均数精确，不把无效单元格算作零', () => {
  assert.match(
    csvStatistics(['9007199254740993', '9007199254740995']),
    /最小 9007199254740993，最大 9007199254740995，均值 9007199254740994$/,
  );
  assert.match(csvStatistics(['1e16', '1', '-10000000000000000']), /均值 1\/3$/);
  assert.match(
    csvStatistics(['.003', '-2e-3', '+0.001', '0', '', 'NA']),
    /数值 4，最小 -0.002，最大 0.003，均值 0.0005$/,
  );
  assert.match(csvStatistics(['1e50000']), /超出/);
});
test('数值排序与 CSV 精确统计同源，等值保持原序，缺失值置尾', () => {
  const rows = [
    '7',
    '-3',
    '-15',
    '-2',
    '0',
    '11',
    '10',
    '1.9',
    '1.12',
    '1.120',
    '7e2',
    '8e-2',
    '9007199254740993',
    '9007199254740992',
    '-0',
    '',
    ' ',
    '-1.5e1',
    '1e-400',
    '2e400',
  ].map((v) => [v]);
  assert.equal(sortCsvRows(rows, 0, 'asc'), '数值排序');
  assert.deepEqual(rows.flat(), [
    '-15',
    '-1.5e1',
    '-3',
    '-2',
    '0',
    '-0',
    '1e-400',
    '8e-2',
    '1.12',
    '1.120',
    '1.9',
    '7',
    '10',
    '11',
    '7e2',
    '9007199254740992',
    '9007199254740993',
    '2e400',
    '',
    ' ',
  ]);
  sortCsvRows(rows, 0, 'desc');
  assert.deepEqual(rows.slice(-4).flat(), ['-15', '-1.5e1', '', ' ']);
  const names = [['A11'], ['A2'], ['A1']];
  assert.equal(sortCsvRows(names, 0, 'asc'), '文本自然排序');
  assert.deepEqual(names.flat(), ['A1', 'A2', 'A11']);
});
test('CSV 首字段内的 U+FEFF 应作为数据保留，文件签名仍可读取', () => {
  const options = [',', '\r\n', 'Array of dictionaries'];
  const input = [{ '\uFEFFid': 'A', id: 'B' }];
  const csv = jsonTable(JSON.stringify(input), options, (table) =>
    table.map((row) => row.join(',')).join('\r\n'),
  );
  assert.equal(csv, '"\uFEFFid",id\r\nA,B');
  assert.deepEqual(csvToJson(csv, options), input);
  assert.deepEqual(csvToJson('\uFEFF' + csv, options), input);
});
test('XML 排版与压缩保持混排空格、纯空白文本、保留子树和 CDATA', () => {
  for (const text of [
    '<p>合 <b>并</b> 后</p>',
    '<p xml:space="preserve"><b/>  <b/>\n</p>',
    '<code>   </code>',
    '<p><a/> <b/></p>',
    '<p test=">"><![CDATA[a < b]]><br/>ab</p>',
  ]) {
    assert.equal(xmlLayout(text, ['  '], false), text);
    assert.equal(xmlLayout(text, [false], true), text);
  }
  assert.equal(
    xmlLayout('<r><a/><!--x--><b/></r>', [' '], false),
    '<r>\n <a/>\n <!--x-->\n <b/>\n</r>',
  );
  assert.equal(xmlLayout('<r>\n <a/><!--x-->\n <b/>\n</r>', [false], true), '<r><a/><b/></r>');
  assert.throws(() => xmlLayout('<a><b></a>', [' '], false), /未配对/);
});
test('XML 标签间的换行不能吞掉全角空格、不换行空格和其他正文字符', () => {
  for (const gap of ['\n\u3000', '\r\n\u00a0', '\t\u202f\n', '\n\ufeff', '\n&#x3000;']) {
    const text = '<p><b>甲</b>' + gap + '<i>乙</i></p>';
    assert.equal(xmlLayout(text, ['  '], false), text);
    assert.equal(xmlLayout(text, [false], true), text);
  }
  const indented = '<r>\r\n \t<a/>\r\n \t<b/>\r\n</r>';
  assert.equal(xmlLayout(indented, ['  '], false), '<r>\n  <a/>\n  <b/>\n</r>');
  assert.equal(xmlLayout(indented, [false], true), '<r><a/><b/></r>');
});
test('整数型 Base62 提示前导零损失，二进制按实际宽度检查，空格不会被当作补位', () => {
  for (const value of ['\0A', new Uint8Array([0, 65]), new Uint8Array([0, 65]).buffer])
    assert.match(inputWarnings('To Base62', value, [])[0], /00 字节/);
  assert.deepEqual(inputWarnings('To Base62', new Uint8Array([0, 65]).subarray(1), []), []);
  assert.match(inputWarnings('From Binary', '1000001 1000010', ['Space', 8])[0], /8 位/);
  assert.deepEqual(inputWarnings('From Binary', '1000001 1000010', ['Space', 7]), []);
  assert.deepEqual(inputWarnings('From Binary', '01000001 01000010', ['Space', 8]), []);
  assert.match(inputWarnings('From Binary', '01000001 a', ['Space', 8])[0], /以外/);
});
test('decoder diagnostics do not reject tolerant input or guess custom alphabets/preprocessing', () => {
  assert.match(
    inputWarnings('From Base64', '这不是Base64', ['A-Za-z0-9+/=', true, false])[0],
    /3 个/,
  );
  assert.deepEqual(inputWarnings('From Base64', 'SGVs\nbG8=', ['A-Za-z0-9+/=', true, false]), []);
  assert.deepEqual(inputWarnings('From Base64', '这不是Base64', ['custom', true, false]), []);
  assert.deepEqual(
    inputWarnings('From Base64', '这不是Base64', ['A-Za-z0-9+/=', true, false], 'base64'),
    [],
  );
  assert.deepEqual(inputWarnings('From Base64', '这不是Base64', ['A-Za-z0-9+/=', false, true]), []);
  assert.deepEqual(inputWarnings('To Base64', '这不是Base64', ['A-Za-z0-9+/=', true, false]), []);
});
test('宽容输入同时标明非法字符、不完整尾组和不足两位的十六进制字段', () => {
  const base64 = ['A-Za-z0-9+/=', true, false];
  const base32 = ['A-Z2-7=', true];
  for (const text of ['Q', 'Q=Q=', 'Qf==', 'QQ=', 'A==='])
    assert.match(inputWarnings('From Base64', text, base64).join(' '), /尾组/);
  for (const text of ['QQ', 'QQ==', 'QUJD', 'SGVs\nbG8='])
    assert.deepEqual(inputWarnings('From Base64', text, base64), []);
  assert.equal(inputWarnings('From Base32', 'A1?', base32).length, 2);
  assert.deepEqual(inputWarnings('From Base32', 'JBSWY3DPEB3W64TMMQ======', base32), []);
  for (const text of ['41 4z 42', '0x', '41 123', 'F'])
    assert.match(inputWarnings('From Hex', text, ['Auto']).join(' '), /十六进制/);
  for (const text of ['0x41,0x42', '41:42', '4142', '41 42', '\\x41\\x42'])
    assert.deepEqual(inputWarnings('From Hex', text, ['Auto']), []);
  assert.match(
    inputWarnings('From Base64', new TextEncoder().encode('Q'), base64, 'file')[0],
    /尾组/,
  );
});
test('AES diagnostics distinguish a measured bad key length from ambiguous decryption failure', () => {
  assert.equal(errorGuidance('AES Decrypt', 'Invalid key length: 0 bytes').field, 'Key');
  assert.match(
    errorGuidance('AES Decrypt', 'Unable to decrypt input').text,
    /不能单独证明密码错误/,
  );
  assert.equal(errorGuidance('AES Decrypt', 'Resource unavailable'), null);
  assert.equal(errorGuidance('DES Decrypt', 'Invalid key length: 0 bytes'), null);
});
