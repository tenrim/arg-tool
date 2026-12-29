import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { byteCodec } from '../public/puzzle-codecs/byte-engine.js';
import { convertPuzzle } from '../public/puzzle-codecs/engine.js';
import { utf8, strictText, parseHex, hexOf } from '../public/puzzle-codecs/bits.js';
import { inspectPadding, embedPadding } from '../public/puzzle-codecs/padding.js';
import { decodeText, encodeText } from '../public/puzzle-codecs/charset.js';
import { extractAlphabet } from '../public/puzzle-codecs/radix.js';
import { multiFormats } from '../public/puzzle-codecs/multibase.js';
import { variationRuns } from '../public/puzzle-codecs/emoji.js';
import { CODEC_TASKS } from '../public/puzzle-codecs/catalog.js';
import { codecFields, visibleOption } from '../public/puzzle-codecs/options.js';
import { bytesView, sourceBytes } from '../public/puzzle-codecs/byte-io.js';
import { readCodecClue } from '../public/puzzle-codecs/clue.js';

const encode = (id, bytes, options = {}) => byteCodec(id, bytes, false, options);
const decode = (id, text, options = {}) => byteCodec(id, text, true, options);
const attempt = (fn) => assert.rejects(fn, (e) => e.code === 'INPUT_INVALID' && !!e.message);
const vector = utf8('MISTARG');
const all = Uint8Array.from({ length: 256 }, (_, i) => i);
const sequence = (n) =>
  Uint8Array.from({ length: n }, (_, i) => (i < 2 ? 0 : (n * 97 + i * 173) % 256));

test('公开样例与约定字表逐字符核对，包括 Ecoji 两版、带前缀和裸的 Emoji', async () => {
  for (const [id, expected, options] of [
    ['base128', 'cÏgrY5aÄ0'],
    ['base122', 'Ӓ*5΅$G'],
    ['base16384', '慒挵弅恇'],
    ['base32768', '䳤笵◊䪿'],
    ['base2048', 'ԳԜൎࠁΔ7'],
    ['hexagram-codec', '䷻䷦䷕䷻䷾䷎䷣䷜䷂䷓☯☯'],
    ['ecoji', '🐆🍝🎢🌇🐚🌸☕☕', { version: '1' }],
    ['ecoji', '🐆🍝🎢🌇🐚🌸☕', { version: '2' }],
    ['base256emoji', '🙈😀😜💋💗❣🤩'],
    ['multibase', '🚀🙈😀😜💋💗❣🤩', { prefix: '🚀' }],
    ['multibase', 'f4d495354415247', { prefix: 'f' }],
    ['family-names', '鲁奚花方福凤潘'],
    ['ccc-cipher', '儂何倬夙斡仲'],
    [
      'core-values',
      '自由诚信和谐自由敬业平等和谐平等自由自由民主平等文明自由法治',
      { policy: 'ten' },
    ],
    ['base36-bytes', '5y77vfb2yiv'],
  ]) {
    assert.equal(await encode(id, vector, options), expected, id);
    assert.deepEqual(await decode(id, expected), vector, id);
  }
  assert.equal(await encode('proquint', utf8('MIST')), 'hujan-jatih');
  assert.equal(await encode('base16384', utf8('Example'), { marker: 'always' }), '彞吖菁穥㴀');
  // qntm test-data/pairs/every-byte.txt (UTF-8), independent of our decode path.
  for (const [id, digest] of [
    ['base2048', 'aa15b1bd6629a5226291f6ca100993d2a0c7ed8a2eebff64a86b59bb15afe77d'],
    ['base32768', '21ec8e29a508c0eae710d8549da96ee4402ae5784d8c2770001d569ded64375d'],
  ])
    assert.equal(
      createHash('sha256')
        .update(await encode(id, all))
        .digest('hex'),
      digest,
    );
});

test('字节编解码保留所有 256 种值、开头的零及跨组尾部', async () => {
  const profiles = [
    'base122',
    'base16384',
    'base2048',
    'base32768',
    'base256emoji',
    'emoji-variation',
    'ccc-cipher',
    'base36-bytes',
  ].map((id) => [id]);
  for (const variant of [
    'raw',
    'cyrillic',
    'greek',
    'latin',
    'custom',
    'fukui',
    'ascii',
    'literal',
  ]) {
    profiles.push([
      'base128',
      {
        variant,
        chunk: 70,
        alphabet: Array.from({ length: 128 }, (_, i) => String.fromCodePoint(0x1f300 + i)).join(''),
      },
    ]);
  }
  for (const order of ['king', 'binary'])
    for (const display of ['symbol', 'simple', 'trad', 'wuyr'])
      profiles.push(['hexagram-codec', { order, display }]);
  for (const policy of ['ten', 'eleven', 'random']) profiles.push(['core-values', { policy }]);
  for (const version of ['1', '2']) profiles.push(['ecoji', { version }]);
  for (const [id, o] of profiles) {
    for (const x of [all, ...Array.from({ length: 74 }, (_, i) => sequence(i + 1))]) {
      const rendered = await encode(id, x, o);
      const actual = await decode(id, rendered, o);
      assert.deepEqual(actual, x, id + ' ' + JSON.stringify(o) + ' ' + x.length);
    }
  }
});

test('Multibase 各前缀均在页面可选，匹配官方 leading_zero 以及大小写样本', async () => {
  const choices = codecFields('multibase', false)
    .find((s) => s.name === 'prefix')
    .choices.map((x) => x[0]);
  assert.deepEqual(choices.toSorted(), multiFormats.map((x) => x[0]).toSorted());
  for (const prefix of choices)
    for (const bytes of [all, sequence(8), sequence(0), sequence(prefix === 'p' ? 2 : 3)]) {
      const s = await encode('multibase', bytes, { prefix });
      assert.ok(s.startsWith(prefix));
      assert.deepEqual(await decode('multibase', s), bytes, prefix);
    }
  for (const value of [
    'f00796573206d616e692021',
    'bab4wk4zanvqw42jaee',
    'CAB4WK4ZANVQW42JAEE======',
    'hybhskh3ypiosh4jyrr',
    'T01SMASP0DLGMSQ9044======',
  ]) {
    const bytes = utf8('\0yes mani !');
    assert.equal(await encode('multibase', bytes, { prefix: value[0] }), value);
    assert.deepEqual(await decode('multibase', value), bytes);
  }
  assert.deepEqual(await decode('multibase', 'F4D495354415247'), vector);
  for (const bad of ['f486A', 'F486a', 'f4D495354415247']) {
    await assert.rejects(decode('multibase', bad), /大小写/);
  }
  for (const prefix of 'fFbBcCvVtTkK') {
    const encoded = await encode('multibase', vector, { prefix });
    const changed = encoded
      .slice(1)
      .replace(/[a-z]/i, (c) => (c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase()));
    assert.notEqual(changed, encoded.slice(1), prefix);
    await assert.rejects(decode('multibase', prefix + changed), /大小写/);
  }
  const space = await encode('multibase', Uint8Array.of(6, 84), { prefix: 'R' });
  assert.equal(space, 'R0 0');
  const result = await convertPuzzle({ id: 'multibase', text: '  ' + space + ' \n', decode: true });
  assert.deepEqual(result.bytes, Uint8Array.of(6, 84));
  await attempt(() => decode('multibase', '?mystery'));
  await attempt(() => decode('multibase', 'f123'));
  await attempt(() => decode('multibase', 'RZZZ'));
});

test('Base128 模板只解析安全文本，原始与转义形式保留 NUL、反斜线、回车及全部字节', async () => {
  const literal = { variant: 'literal' };
  const quote = String.fromCharCode(96);
  await attempt(() => decode('base128', quote + '$' + '{1+1}' + quote, literal));
  await attempt(() => decode('base128', quote + 'abc' + quote + ';alert()', literal));
  await attempt(() => decode('base128', 'cÏgrY5aÄ1'));
  await attempt(() => encode('base128', all, { chunk: 8 }));
  await attempt(() => encode('base128', all, { variant: 'custom', alphabet: '*'.repeat(128) }));
  const result = await convertPuzzle({
    id: 'base128',
    text: 'cÏgrY5aÄ0',
    decode: true,
    options: { variant: 'auto' },
  });
  assert.equal(result.text, 'MISTARG');
  assert.match(result.details, /拉丁/);
});

test('Base128 分块命令行文件按真实字节和头部识别，文本显示字表不改变文件内容', async () => {
  const id = 'base128',
    text = 'MISTARGMISTARG!';
  for (const [variant, number] of [
    ['latin', 1],
    ['cyrillic', 5],
    ['greek', 7],
  ]) {
    const result = await convertPuzzle({ id, text, options: { variant, chunk: 7 } });
    const oracle = '# vim: fileencoding=iso-8859-' + number + '\n\ncÏgrY5aÄ\ncÏgrY5aÄ\nG11';
    assert.equal(Buffer.from(result.blocks).toString('latin1'), oracle);
    for (const ending of ['\n', '\r\n']) {
      const bytes = Buffer.from(oracle.replaceAll('\n', ending), 'latin1');
      const back = await convertPuzzle({ id, bytes, decode: true });
      assert.equal(back.variant, variant);
      assert.equal(back.chunk, 7);
      assert.equal(back.text, text);
      const pasted = new TextDecoder('iso-8859-' + number).decode(bytes);
      assert.equal((await convertPuzzle({ id, text: pasted, decode: true })).text, text);
    }
    const { blocks } = await convertPuzzle({ id, bytes: all, options: { variant, chunk: 70 } });
    assert.deepEqual((await convertPuzzle({ id, bytes: blocks, decode: true })).bytes, all);
  }
  const inferred = await convertPuzzle({
    id,
    decode: true,
    text: 'cÏgrY5aÄ7',
    options: { variant: 'auto' },
  });
  assert.equal(inferred.text, 'MISTARG');
  assert.equal(inferred.chunk, 70);
  await attempt(() =>
    convertPuzzle({ id, decode: true, text: '# vim: fileencoding=iso-8859-1\n\ncÏgrY5aÄ1' }),
  );
  await attempt(() =>
    convertPuzzle({ id, decode: true, text: '# vim: fileencoding=iso-8859-8\n\ncÏgrY5aÄ0' }),
  );
});

test('拒绝坏分组、无效补位和不在字表的字符', async () => {
  for (const [id, s] of [
    ['base16384', '㴀'],
    ['base16384', '一㴆'],
    ['base16384', '一'],
    ['base16384', '丁㴁'],
    ['base2048', '😄'],
    ['base32768', '😀'],
    ['hexagram-codec', '不是卦名'],
    ['base256emoji', '🚀X'],
    ['ecoji', '☕☕☕'],
    ['core-values', '敬业友善'],
    ['core-values', '富强诚信富强爱国'],
    ['emoji-variation', '普通文字'],
    ['ccc-cipher', '🙂'],
    ['proquint', 'aaaaa'],
    ['base36-bytes', 'aa-1'],
  ])
    await attempt(() => decode(id, s));
  await attempt(() => encode('family-names', utf8('混合')));
  await attempt(() => encode('proquint', utf8('A')));
});

test('Proquint 支持任意偶数字节、十进制大整数与双词 IPv4', async () => {
  for (const [quantity, text] of [
    ['ip', '127.0.0.1'],
    ['number', '2130706433'],
  ]) {
    const params = { id: 'proquint', text, options: { quantity } };
    const r = await convertPuzzle(params);
    assert.equal(r.text, 'lusab-babad');
    assert.equal((await convertPuzzle({ ...params, text: r.text, decode: true })).text, text);
  }
  const x = { id: 'proquint', text: String(2n ** 180n + 1n), options: { quantity: 'number' } };
  assert.equal(
    (await convertPuzzle({ ...x, decode: true, text: (await convertPuzzle(x)).text })).text,
    x.text,
  );
  await attempt(() =>
    convertPuzzle({ id: 'proquint', text: '256.0.0.1', options: { quantity: 'ip' } }),
  );
});
test('Proquint 十进制双向同一上限为 851 词，拒绝同为 4099 位的越界值', async () => {
  const number = (text, decode = false) =>
    convertPuzzle({ id: 'proquint', options: { quantity: 'number' }, text, decode });
  const max = 2n ** (851n * 16n) - 1n;
  for (const word of ['zuzuz', 'vuvuv']) {
    const text = Array(851).fill(word).join('-');
    const result = await number(text, true);
    assert.equal(result.bytes.length, 1702);
    if (word === 'zuzuz') assert.equal(result.text, String(max));
    assert.equal((await number(result.text)).text, text);
  }
  assert.equal(String(max + 1n).length, 4099);
  await assert.rejects(number(String(max + 1n)), /851/);
  await assert.rejects(number(Array(852).fill('babab').join('-'), true), /851/);
  await assert.rejects(number('1'.repeat(4100)), /4099/);
});
test('Base128 和 Ecoji 编码结果保留实际实现和默认参数，显式转回无需猜测', async () => {
  for (const [id, options, profile] of [
    ['base128', {}, { variant: 'latin', chunk: 7 }],
    ['base128', { variant: 'greek', chunk: 14 }, { variant: 'greek', chunk: 14 }],
    ...['fukui', 'ascii', 'literal'].map((variant) => [
      'base128',
      { variant },
      { variant, chunk: undefined },
    ]),
    ['ecoji', {}, { version: '2' }],
    ['ecoji', { version: '1' }, { version: '1' }],
  ]) {
    const result = await convertPuzzle({ id, text: '@@@@@@', options });
    for (const [name, value] of Object.entries(profile)) assert.equal(result[name], value);
    if (profile.variant === 'latin') assert.equal(result.text, 'WG842106');
    const restored = await convertPuzzle({ id, text: result.text, options: profile, decode: true });
    assert.deepEqual(restored.bytes, utf8('@@@@@@'));
  }
  const auto = await convertPuzzle({
    id: 'base128',
    text: 'WG842106',
    options: { variant: 'auto' },
    decode: true,
  });
  assert.ok(auto.alternatives.length > 1);
});

test('Emoji 选择符逐段、合并、跳过载体 VS16，以及百分号转义姓氏', async () => {
  const a = await encode('emoji-variation', utf8('Hi'), { carrier: '🌫' });
  const b = await encode('emoji-variation', utf8('迷雾'), { carrier: 'X' });
  assert.deepEqual(
    variationRuns(a + b).map((s) => [s.offset, s.bytes.length]),
    [
      [1, 2],
      [4, 6],
    ],
  );
  assert.equal(strictText(await decode('emoji-variation', a + b, { run: 0 })), 'Hi迷雾');
  assert.equal(strictText(await decode('emoji-variation', a + b, { run: 2 })), '迷雾');
  assert.equal(strictText(await decode('emoji-variation', '☁️' + a.slice(2), { skip: 1 })), 'Hi');
  const input = utf8('这%是什么/!~🙂');
  const opt = { surnameMode: 'url' };
  assert.deepEqual(
    await decode('family-names', await encode('family-names', input, opt), opt),
    input,
  );
});

test('中文电码字表涵盖每种双字、单尾、同码字和换行', async () => {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567',
    o = { cccMode: 'digits', variantGlyph: 'random', wrap: true };
  const pairs = [...alphabet].flatMap((x) => [...alphabet].map((y) => x + y)).join('');
  for (const ch of alphabet) {
    const input = utf8(pairs + ch);
    assert.deepEqual(await decode('ccc-cipher', await encode('ccc-cipher', input, o), o), input);
  }
});
test('中文电码直读只折叠 ASCII 小写，文件和文字均拒绝扩展成合法字母的码点', async () => {
  const id = 'ccc-cipher',
    options = { cccMode: 'digits' };
  for (const text of ['AßZ', 'ﬂ', 'ſ', 'ＡＢ', 'S1', 'Ω']) {
    for (const source of [{ text }, { file: new File([text], 'letters.txt') }]) {
      await assert.rejects(convertPuzzle({ id, options, ...source }), /Base32/);
    }
  }
  for (const [source, value] of [
    ['a \nbz27', 'ABZ27'],
    ['my======', 'MY'],
  ]) {
    const { text } = await convertPuzzle({ id, options, text: source });
    assert.equal((await convertPuzzle({ id, options, text, decode: true })).text, value);
  }
  await attempt(() => convertPuzzle({ id, options, text: 'A3=' }));
  const { text } = await convertPuzzle({ id, text: 'AßZ' });
  assert.equal((await convertPuzzle({ id, text, decode: true })).text, 'AßZ');
});

test('分块步长、按实际符号数显示宽字表选项及轻量输入模块的原字节往返', () => {
  for (const decode of [true, false])
    assert.equal(codecFields('base128', decode).find((o) => o.name === 'chunk').step, 7);
  for (const unit of ['words', 'emoji', 'char']) {
    for (const size of [256, 257]) {
      const alphabet = Array.from({ length: size }, (_, i) =>
        unit === 'words'
          ? '符号' + i
          : unit === 'emoji'
            ? String.fromCodePoint(0x4e00 + i) + '\u0301'
            : String.fromCodePoint(0x20000 + i),
      ).join(unit === 'words' ? '\r\n' : '');
      assert.equal(
        visibleOption('custom-base', 'byteLength', { mode: 'fixed', unit, alphabet }, true),
        size === 257,
        unit,
      );
    }
  }
  assert.equal(
    visibleOption(
      'custom-base',
      'byteLength',
      { mode: 'fixed', unit: 'emoji', alphabet: '👍🏽'.repeat(256) },
      true,
    ),
    false,
  );
  const bytes = Uint8Array.of(0, 0xc4, 0xe3, 0xba, 0xc3, 255, 13, 10);
  for (const fmt of ['bits', 'hex', 'base64'])
    assert.deepEqual(sourceBytes(bytesView(bytes, fmt), fmt), bytes);
  assert.throws(() => sourceBytes('111', 'bits'), /8 位/);
});
test('十六进制逐字段校验，短字段或孤立前缀不能跨空格拼接成字节', async () => {
  for (const id of ['base36-bytes', 'multibase', 'proquint']) {
    for (const text of ['0x0 0x1 0x2 0x3', '0x01 0x', '0x1', '1 2', '0X00 0x1 02 0x3']) {
      await assert.rejects(convertPuzzle({ id, text, source: 'hex' }), /每字节需要两位/);
    }
    const code = await convertPuzzle({ id, text: '0x00 0X01\n0203', source: 'hex' });
    const restored = await convertPuzzle({ id, text: code.text, decode: true });
    assert.deepEqual(restored.bytes, Uint8Array.of(0, 1, 2, 3), id);
  }
});

test('统计字表和实际转换共享分隔与填充规则', async () => {
  const opts = { unit: 'char', separator: '|', padType: 'auto', mode: 'fixed' };
  const text = '春|夏|秋|冬';
  const { alphabet, count } = extractAlphabet(text, opts);
  assert.equal(alphabet, '春夏秋冬');
  assert.equal(count, 4);
  assert.deepEqual(await decode('custom-base', text, { ...opts, alphabet }), Uint8Array.of(0x1b));
  assert.equal(extractAlphabet('春|夏|=|=', opts).alphabet, '春夏');
  assert.equal(
    extractAlphabet('春=夏', { ...opts, mode: 'integer', separator: '' }).alphabet,
    '春=夏',
  );
  assert.equal(
    extractAlphabet('👨‍👧‍👦::🌦️::尾', {
      unit: 'emoji',
      separator: '::',
      padType: 'custom',
      padding: '尾',
    }).alphabet,
    '👨‍👧‍👦🌦️',
  );
  assert.equal(
    extractAlphabet('大雨|小雨|雨', { unit: 'words', separator: '|', padding: '雨' }).alphabet,
    '大雨\n小雨',
  );
  assert.equal(extractAlphabet('夏冬ENDEND', { padding: 'END' }).alphabet, '夏冬');
  assert.throws(() => extractAlphabet('=|=', opts), /没有可统计/);
});
test('提取字表避免地区码和组合标记在采用时合并成一个字素', async () => {
  for (const [text, separator] of [
    ['🇨/🇳/🇺/🇸', '/'],
    ['🇦|🇧|🇩|🇪', '|'],
    ['a/́/b/c', '/'],
  ]) {
    const opts = { unit: 'emoji', separator, mode: 'fixed' };
    const { count, list, unit, alphabet } = extractAlphabet(text, opts);
    assert.equal(count, 4);
    assert.equal(list.length, 4);
    assert.equal(unit, 'words');
    assert.equal(alphabet, text.split(separator).join('\n'));
    assert.deepEqual(
      await decode('custom-base', text, { ...opts, unit, alphabet }),
      Uint8Array.of(0x1b),
    );
  }
  assert.equal(extractAlphabet('🇨🇳/🇺🇸', { unit: 'emoji', separator: '/' }).unit, 'emoji');
});
test('65,536 项数据字表可带独立填充，避免越界、重复、前缀和分隔符冲突', async () => {
  const id = 'custom-base',
    alphabet = Array.from({ length: 65536 }, (_, i) => String.fromCodePoint(0x20000 + i)).join('');
  for (const padType of ['none', 'auto', 'custom']) {
    for (const little of [false, true]) {
      const opts = { alphabet, padType, little, padding: '尾', byteLength: 2 };
      const encoded = await encode(id, utf8('AB'), opts);
      assert.equal(encoded, String.fromCodePoint(little ? 0x24241 : 0x24142));
      assert.deepEqual(await decode(id, encoded, opts), utf8('AB'));
    }
  }
  for (const opts of [
    { alphabet: alphabet + 'a' },
    { alphabet: 'ab', padding: 'b' },
    { alphabet: 'ab', padding: 'bb' },
    { alphabet: 'ab', padding: '|', separator: '|' },
  ])
    await attempt(() => encode(id, utf8('AB'), opts));
});
test('自定义 Base-N 的位序、词组、前导零、手动填充、逐字节与宽字表歧义', async () => {
  const map = (n) => Array.from({ length: n }, (_, j) => String.fromCodePoint(0x5000 + j)).join('');
  for (const opts of [
    { alphabet: '春夏秋冬' },
    { alphabet: '天地玄黄宇宙洪荒', padding: '尾', little: true },
    { alphabet: '零壹贰叁肆伍陆柒捌玖', mode: 'integer', reverse: true },
    { alphabet: '🍎🍊🍋🍇🍉🍓🍒🍑', unit: 'emoji', little: true },
    { alphabet: '👩🏽‍🚀🌍', unit: 'emoji' },
    { alphabet: '春天\n夏天\n秋天\n冬天', unit: 'words', separator: '◆' },
    { alphabet: '太阳\n太阳光', unit: 'words', separator: ' / ' },
    { alphabet: '风雨\n雷雨\n霜雨\n雪雨\n冰雨\n云雨\n凉雨\n暖雨', unit: 'words', padding: '雨' },
    { alphabet: '甲\n乙\n丙\n丁\n戊\n己\n庚\n辛', unit: 'words', separator: ' ', padding: '空' },
    { alphabet: map(256), mode: 'bytes', reverse: true },
    { alphabet: map(1024), byteLength: 256 },
    { alphabet: map(4096), little: true, byteLength: 256 },
    { alphabet: map(256), mode: 'integer' },
  ]) {
    const code = await encode('custom-base', all, opts);
    assert.deepEqual(await decode('custom-base', code, opts), all);
  }
  const id = 'custom-base',
    alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  assert.equal(
    (await convertPuzzle({ id, text: 'M', options: { alphabet, padType: 'auto' } })).text,
    'TQ==',
  );
  assert.equal(
    (await convertPuzzle({ id, text: 'M', options: { alphabet, padType: 'custom', padding: '?' } }))
      .text,
    'TQ??',
  );
  assert.equal(
    (
      await convertPuzzle({
        id,
        text: '41',
        source: 'hex',
        options: { alphabet: '01', little: true },
      })
    ).text,
    '10000010',
  );
  for (const options of [
    { alphabet: '11' },
    { alphabet: '01', mode: 'bytes' },
    { alphabet: 'a\nab', unit: 'words' },
    { alphabet: 'abc' },
    { alphabet: '01', padding: '0' },
  ])
    await attempt(() => encode(id, all, options));
  await attempt(() => decode(id, '一', { alphabet: map(1024) }));
  const wide = { alphabet: map(4096) };
  const coded = await encode(id, sequence(3), wide);
  await attempt(() => decode(id, coded, wide));
  assert.deepEqual(await decode(id, coded, { ...wide, byteLength: 3 }), sequence(3));
  assert.deepEqual(extractAlphabet('甲乙乙丙乙甲', { order: 'freq' }).list, [
    ['乙', 3],
    ['甲', 2],
    ['丙', 1],
  ]);
  assert.equal(extractAlphabet('👨‍👧‍👦🌦️👨‍👧‍👦', { unit: 'emoji' }).count, 3);
  assert.equal(
    extractAlphabet('晨曦/夕阳/晨曦', { unit: 'words', separator: '/' }).alphabet,
    '晨曦\n夕阳',
  );
});

test('只有分隔、前缀或空分组的输入不能显示为成功转换，保留原文空格与零字节', async () => {
  for (const [id, text] of [
    ['base128', '0'],
    ['base32768', '\n\n'],
    ['base256emoji', '\r\n'],
    ['hexagram-codec', '  '],
    ['multibase', 'b'],
    ['family-names', ' \n '],
    ['ccc-cipher', ' '],
  ])
    await attempt(() => convertPuzzle({ id, text, decode: true }));
  for (const source of ['base64', 'hex'])
    await attempt(() => convertPuzzle({ id: 'base128', source, text: '   ' }));
  const sample = await convertPuzzle({ id: 'base16384', text: ' ' });
  assert.equal(
    (await convertPuzzle({ id: 'base16384', text: sample.text, decode: true })).text,
    ' ',
  );
  const zero = await convertPuzzle({ id: 'multibase', text: 'f00', decode: true });
  assert.deepEqual(zero.bytes, Uint8Array.of(0));
});

test('中文电码禁止单字符尾码插在开头或中间，换行和同码字不改变末位约束', async () => {
  for (const cccMode of ['bytes', 'digits']) {
    for (const s of ['報存久', '存久報存久報', '存久報\r\n存久報']) {
      await assert.rejects(decode('ccc-cipher', s, { cccMode }), {
        code: 'INPUT_INVALID',
        message: '单字符尾码只能出现在密文末尾。',
      });
    }
  }
  assert.equal(strictText(await decode('ccc-cipher', '存久報\n')), 'ABD');
  assert.equal(strictText(await decode('ccc-cipher', '存久報', { cccMode: 'digits' })), 'IFBEI');
});

test('原文字集、原文件及非文本结果严格保真', async () => {
  for (const [charset, v, expected] of [
    ['gbk', '中文', 'd6d0cec4'],
    ['utf-16le', 'A', '4100'],
    ['utf-16be', 'A', '0041'],
    ['latin1', 'ÿ', 'ff'],
    ['utf-8', '迷', 'e8bfb7'],
  ]) {
    const raw = encodeText(v, charset);
    assert.deepEqual(raw, parseHex(expected));
    assert.equal(decodeText(raw, charset), v);
  }
  const id = 'base16384';
  const converted = await convertPuzzle({ id, file: new File([all], 'bytes.bin') });
  const result = await convertPuzzle({
    id,
    decode: true,
    file: new File([converted.bytes], 'coded.txt'),
  });
  assert.ok(result.binary);
  assert.deepEqual(result.bytes, all);
  assert.equal(result.text, hexOf(all));
  assert.throws(() => encodeText('😀', 'gbk'));
  for (const [source, text] of [
    ['bits', '01000001'],
    ['hex', '41'],
    ['base64', 'QQ=='],
  ]) {
    assert.equal((await convertPuzzle({ id, text, source })).text, await encode(id, utf8('A')));
  }
});

test('Base64、URL、Base32、Base32hex 保持普通结果，区分额外位、整字节与空余位', async () => {
  const check = inspectPadding('TU== TR==');
  assert.equal(check.tails, '01000001');
  assert.equal(strictText(check.whole), 'A');
  assert.deepEqual(
    check.records.map((r) => strictText(r.bytes)),
    ['M', 'M'],
  );
  for (const [format, s] of [
    ['base64', 'TQ=='],
    ['base64url', '_w=='],
    ['base32', 'ME======'],
    ['base32hex', 'C4======'],
  ]) {
    const source = Array(5).fill(s).join('\n');
    const baseline = inspectPadding(source, format);
    assert.equal(baseline.odd, 0);
    const next = embedPadding(source, '01000001', format);
    const report = inspectPadding(next.text, format);
    assert.equal(report.whole[0], 65);
    assert.ok(report.odd);
    assert.deepEqual(
      report.records.map((r) => r.normalized),
      Array(5).fill(s),
    );
    assert.deepEqual(
      report.records.map((r) => r.bytes),
      baseline.records.map((r) => r.bytes),
    );
  }
  assert.equal((await readCodecClue('base-padding', 'TR==')).observation, true);
  assert.equal((await readCodecClue('base-padding', 'TU== TR==')).text, 'A');
  assert.equal((await readCodecClue('base-padding', 'TQ==')).eligible, false);
  assert.throws(() => embedPadding('TQ==', '01000001'));
  assert.throws(() => inspectPadding('AA='));
  assert.equal(CODEC_TASKS.filter((t) => t.group === 'special-encoding').length, 17);
});
