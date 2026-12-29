import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { elementDecompositions, elementWords } from '../public/expansion/element-core.js';
import { normalizeEndpoints, matchStrokeEndpoints } from '../public/expansion/stroke-core.js';
import { parseScore, staffPitch, scorePCM } from '../public/expansion/score-core.js';
import {
  dictionaryByPattern,
  ENGLISH_DATASETS,
  validateWordLimits,
  wildcardTokens,
  wordGrid,
} from '../public/expansion/hunt-data.js';
import { GridSearch, matchWordPairs } from '../public/expansion/hunt-matches.js';
import { Trie } from '../public/vendor/hunt/cipher-machine/common/Trie.js';
import { OneWord } from '../public/vendor/expansion/hunt/one-word.js';
import {
  searchChinese,
  CHINESE_WORD_COUNT,
} from '../public/vendor/expansion/hunt/chinese-search.js';
const json = async (path) => JSON.parse(await readFile(path, 'utf8'));
const elements = await json('public/vendor/science/elements.json');
test('两词拼接的星号可横跨词界，字符组、重复字型和完整词表结果上限仍有效', () => {
  for (const words of [
    ['salt', 'mine', 'stone', 'sun'],
    ['oak', 'dock', 'park'],
    ['cat', 'dog', 'tea', 't', 'apple', 'tip', 'aaa'],
  ]) {
    const dictionary = dictionaryByPattern(words.map((word) => ({ word, flags: 31 })));
    const pairs = words.flatMap((a) => words.map((b) => a + ' ' + b));
    for (const [query, pattern] of [
      ['*e', /^.*e$/],
      ['*ne', /^.*ne$/],
      ['*n', /^.*n$/],
      ['s*e', /^s.*e$/],
      ['saltmine', /^saltmine$/],
      ['*k', /^.*k$/],
      ['#*k', /^..*k$/],
      ['*ock', /^.*ock$/],
      ['*', /^.*$/],
      ['s**', /^s.*$/],
      ['*t*', /^.*t.*$/],
      ['[a-p]*[ae]', /^[a-p].*[ae]$/],
      ['A*A', /^(.).*\1$/],
      ['?A*B#A', /^.(.).*(.).\1$/],
      ['######', /^.{6}$/],
      ['t', /^t$/],
      ['*A*A*', /^.*(.).*\1.*$/],
      ['A*B*AB', /^(.).*(.).*\1\2$/],
    ]) {
      const expected = pairs.filter((pair) => pattern.test(pair.replace(' ', '')));
      assert.deepEqual(matchWordPairs(query, dictionary).sort(), expected.sort(), query);
    }
  }
  const words = Array.from({ length: 10000 }, (_, i) => 'word' + i + 'k');
  assert.throws(() => matchWordPairs('*k', { words }), /32MB/);
  assert.deepEqual(matchWordPairs('A*A', { words }), []);
  assert.throws(() => matchWordPairs('A*A', { words: words.map((word) => word + 'w') }), /32MB/);
});
test('网格路径按实际格子计数，转弯不能复用格子或把已访问位置读作 0', () => {
  const previous = globalThis.window;
  try {
    const check = (text, word, min = 3) => {
      const matrix = wordGrid(text).map((row) => row.map((c) => c.toLowerCase()));
      globalThis.window = { Trie: new Trie() };
      window.Trie.insert(word);
      const snapshot = structuredClone(matrix);
      const straight = new GridSearch(min).wordSearch(matrix);
      const turns = new GridSearch(min).wordSearch2(matrix);
      for (const hit of [...straight, ...turns]) {
        assert.equal(new Set(hit.pos).size, hit.pos.length);
        assert.ok(hit.pos.length >= min);
        assert.equal(hit.pos.map((i) => matrix.flat()[i]).join(''), word);
      }
      assert.deepEqual(matrix, snapshot);
      return [straight.map((h) => h.pos), turns.map((h) => h.pos)];
    };
    for (const [grid, word] of [
      ['AB\nCD', 'ab0'],
      ['MA\nZE', 'ma0'],
      ['MA\nZE', 'maz0'],
      ['AB\nCD', 'aba'],
      ['𐐨BC', '𐐨b'],
      ['A🧩Z', 'a🧩'],
    ])
      assert.deepEqual(check(grid, word), [[], []]);
    assert.deepEqual(check('AB\n0D', 'ab0'), [[], [[0, 1, 2]]]);
    assert.deepEqual(check('MA\nZE', 'maze'), [[], [[0, 1, 2, 3]]]);
    for (const [grid, word] of [
      ['𠮷野家\n南山川', '𠮷野家'],
      ['𐐨BC', '𐐨bc'],
      ['A🧩Z', 'a🧩z'],
      ['ABC', 'abc'],
    ])
      assert.deepEqual(check(grid, word), [[[0, 1, 2]], [[0, 1, 2]]]);
    assert.deepEqual(check('a b c\nd 𠮷 f\ng h i', 'i𠮷a'), [[[8, 4, 0]], [[8, 4, 0]]]);
  } finally {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  }
});
test('相似词编辑距离和最少字数由表单与 Worker 共用校验', () => {
  for (const distance of [0, -1, 1.5, 4, NaN, '1', null])
    assert.throws(() => validateWordLimits({ mode: 'fuzzy', distance }), /编辑距离/);
  for (const distance of [1, 2, 3]) validateWordLimits({ mode: 'fuzzy', distance });
  for (const min of [1, 0, 2.5, 31, NaN])
    assert.throws(() => validateWordLimits({ task: 'wordsearch', min }), /最少字数/);
  validateWordLimits({ mode: 'wildcard', distance: 0, min: -1 });
});
test('单词和两词共用完整字符组，只有组外的问号是单字通配符', async () => {
  const words = { words: ['?', '#', 'a', '?a', '#a', 'aa'] };
  for (const query of ['[ab', 'a]', '[ab][', '[ab]]']) {
    assert.throws(() => validateWordLimits({ mode: 'wildcard', query }), /字符组/);
    assert.throws(() => matchWordPairs(query, words), /字符组/);
    validateWordLimits({ mode: 'regex', query });
  }
  assert.deepEqual(wildcardTokens('?[?][a-z]**A'), ['#', '[?]', '[a-z]', '*', 'A']);
  const previous = globalThis.window;
  try {
    globalThis.window = { words };
    const engine = new OneWord();
    const single = (query) => engine.findByWildcard(wildcardTokens(query).join(''), () => {});
    assert.deepEqual(await single('[?]a'), ['?a']);
    assert.deepEqual(await single('?a'), ['?a', '#a', 'aa']);
    assert.deepEqual(matchWordPairs('[?]a', words), ['? a']);
    assert.deepEqual(matchWordPairs('?a', words), ['? a', '# a', 'a a']);
  } finally {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  }
});
test('中文查词不能截断笔画数或忽略错误的组合条件', () => {
  const validate = (query) => validateWordLimits({ task: 'chinese', query });
  for (const query of [
    '{h4.5}',
    '{h4x}',
    '{h4e2}',
    '{h0x4}',
    '{h}',
    '{h0}',
    '{h-1}',
    '{h4&h4.1}',
    '{tA}心{tA&h1.5}意',
    '{h4.5}{h5}{h10}{h14}',
  ])
    assert.throws(() => validate(query), /笔画数/, query);
  for (const query of ['{h4&x7}', '{h4&}', '{h4&&b木}', '{b&h4}', '{h4&t}', '{h4&p}'])
    assert.throws(() => validate(query), /汉字条件/, query);
  for (const query of [
    '{h4}',
    '{h 4 }',
    '{h04}',
    '{h+4}',
    '{h99}',
    '{h4&b木}',
    '{h4}{h5}{h10}{h14}',
    '{tA}心{tA&h1}意',
    '{z黑#&z#术}{z#球&z#术}',
    '{p.+u\\d}{p.+ian\\d}网',
  ])
    validate(query);
  validateWordLimits({ mode: 'regex', query: '{h4.5}' });
});
test('中文查词的空交集不能少占一个字，重复字每次都检查条件', async () => {
  const idioms = await json('public/vendor/expansion/hunt/chinese-idioms.json');
  for (const pattern of [
    '{h1&h2}中国',
    '{h1&h2}##',
    '{h2&h3}天气',
    '{h99}天气',
    '{b𠮷}天气',
    '{pzzzz1}天气',
    '{tA&h1&h2}中国',
  ])
    assert.deepEqual(searchChinese(pattern), [], pattern);
  assert(searchChinese('{h4}气').includes('天气'));
  assert(!searchChinese('{h3}气').includes('天气'));
  assert(searchChinese('{h1}').every((word) => typeof word === 'string' && word.length === 1));
  for (const query of ['{z中国}天气', '{z中国}##', '{tA&z中国}{tA}']) {
    assert.throws(() => searchChinese(query), /组词条件.*#/);
  }
  assert.deepEqual(searchChinese('{z中#}天气'), []);
  assert(searchChinese('{z黑#&z#术}{z#球&z#术}').includes('枪手'));
  assert(searchChinese('{b品木&z体#}{b土&z#合}').includes('操场'));
  assert(searchChinese('{z一*#}').includes('能'), '一专多能');
  assert.deepEqual(searchChinese('{h1&h2}一心一意', idioms), []);
  for (const corpus of [undefined, idioms]) {
    assert(searchChinese('{tA}心{tA}意', corpus).includes('一心一意'));
    for (const condition of ['h1', 'h4', 'h1&h2', 'pyi1', 'h1&pyi1', 'b一']) {
      assert.deepEqual(
        searchChinese('{tA}心{tA&' + condition + '}意', corpus),
        searchChinese('{tA&' + condition + '}心{tA}意', corpus),
        condition,
      );
    }
    assert.deepEqual(searchChinese('{tA}心{tA&h4}意', corpus), []);
    assert(searchChinese('{tA}心{tA&h1}意', corpus).includes('一心一意'));
    assert.deepEqual(searchChinese('{tA}{tA&h1&h2}{tB}{tB}', corpus), []);
  }
});
test('带调拼音按完整音节匹配，同时保留上游拼音正则语法', () => {
  assert.deepEqual(searchChinese('{pan1}东'), ['安东', '广东']);
  assert.deepEqual(searchChinese('{pshan3}电'), ['闪电']);
  assert.deepEqual(searchChinese('{p.+u\\d}{p.+ian\\d}网'), ['互联网']);
});
test('严格重排对完整惯用语表逐项自匹配，保留原拼写、重复字母和标点', async () => {
  const rows = await json('public/vendor/expansion/hunt/english-idioms.json');
  const previous = globalThis.window;
  globalThis.window = { words: {} };
  try {
    const engine = new OneWord();
    for (const { word } of rows) {
      window.words = { candidate: [word] };
      assert.deepEqual(engine.permutation(word), [word]);
    }
    window.words = dictionaryByPattern(rows);
    for (const query of ['above board', 'aboveboard', 'Board\t ABOVE'])
      assert(engine.permutation(query).includes('above board'));
    assert(engine.permutation('22-catch').includes('Catch-22'));
    assert(!engine.permutation('catch22').includes('Catch-22'));
    assert(!engine.permutation('above boardd').includes('above board'));
    assert(!engine.permutation('above boar').includes('above board'));
  } finally {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  }
});
test('all 118 elements, exact count, case, nontruncated indexed decomposition', () => {
  const r = elementDecompositions('BaCoN', elements, { limit: 200 });
  assert(r.rows.some((x) => x.numbers.join(',') === '56,27,7'));
  assert.equal(r.rows.length, Number(r.total));
  assert.equal(elementDecompositions('bacon', elements, { caseSensitive: true }).total, '0');
  const large = elementDecompositions('Sn'.repeat(50), elements);
  assert(BigInt(large.total) > 2n ** 49n);
  const last = elementDecompositions('Sn'.repeat(50), elements, {
    offset: String(BigInt(large.total) - 1n),
    limit: 50,
  });
  assert.equal(last.rows.length, 1);
  assert.equal(last.hasNext, false);
  assert.equal(last.rows[0].rank, large.total);
  assert.throws(() => elementDecompositions('ABC', elements.slice(0, 117)), /118/);
  assert.throws(() => elementDecompositions('<img>', elements));
  const words = elementWords(['bacon', 'xyz', 'bacon', 'Sn'], elements);
  assert.equal(words.total, 2);
  assert(words.rows.every((x) => x.first && Number(x.count) > 0));
});
test('staff pitch and exact fractional ABC durations, MIDI and PCM timing', () => {
  const r = parseScore('C4:1 D#4:0.5 R:0.25 Bb3:2 |', { bpm: 120, meter: '4/4', clef: 'treble' });
  assert.deepEqual(
    r.events.map((x) => x.midi),
    [60, 63, null, 58],
  );
  assert.equal(r.duration, 1.875);
  assert.match(r.abc, /\^D1\/2/);
  assert.match(r.abc, /z1\/4/);
  assert.equal(staffPitch(0), 'E4');
  assert.equal(staffPitch(0, { clef: 'bass' }), 'G2');
  const pcm = scorePCM(r, 8000);
  assert.equal(pcm.samples.length, 15800);
  assert(pcm.samples.some((x) => Math.abs(x) > 0.15));
  assert(pcm.samples.subarray(6000, 6800).every((x) => x === 0));
  for (const text of ['C4:0.333', 'C9:1', '<script>:1', 'R:0'])
    assert.throws(() => parseScore(text));
  assert.throws(() => scorePCM({ ...r, duration: 181 }));
});
test('complete Chinese endpoint geometry matcher keeps every same-stroke candidate', async () => {
  const data = await json('public/vendor/expansion/hunt/stroke-endpoints.json');
  assert.equal(Object.keys(data).length, 9562);
  const [character, encoded] = Object.entries(data).find(([, v]) => v.length === 8),
    points = encoded.flatMap((code) => {
      const a = Math.floor(code / 1000000),
        b = code % 1000000;
      return [
        { x: Math.floor(a / 1000), y: a % 1000 },
        { x: Math.floor(b / 1000), y: b % 1000 },
      ];
    });
  const r = matchStrokeEndpoints(points, data);
  assert.equal(r.rows.length, r.total);
  assert(r.rows.some((x) => x.char === character));
  const moved = matchStrokeEndpoints(
    points.map((p) => ({ x: p.x * 3 + 17, y: p.y * 3 - 55 })),
    data,
  );
  assert.deepEqual(moved.rows.slice(0, 5), r.rows.slice(0, 5));
  assert.throws(() => normalizeEndpoints([{ x: 0, y: 0 }]));
  assert.throws(() =>
    normalizeEndpoints([
      { x: 0, y: 0 },
      { x: 0, y: 0 },
    ]),
  );
});
test('six upstream English corpora and all Chinese data are retained', async () => {
  const source = await readFile('public/vendor/expansion/hunt/one-word.js', 'utf8');
  assert.match(source, /from "\.\.\/\.\.\/hunt\/cipher-machine\/common\/Trie\.js"/);
  assert(!/\beval\(|new Function/.test(source), 'Player queries never execute as host code');
  const expected = {
    standard: 214093,
    large: 214092,
    raw: 198619,
    alternate: 181882,
    twl06: 178693,
    idioms: 8263,
  };
  assert.equal(ENGLISH_DATASETS.length, 6);
  for (const { id } of ENGLISH_DATASETS) {
    const rows = await json('public/vendor/expansion/hunt/english-' + id + '.json');
    assert.equal(rows.length, expected[id]);
    assert(rows.every((x) => typeof x.word === 'string' && Number.isInteger(x.flags)));
  }
  assert.equal((await json('public/vendor/expansion/hunt/chinese-idioms.json')).length, 28240);
  assert(CHINESE_WORD_COUNT > 100000);
  assert(searchChinese('一心一意').includes('一心一意'));
  assert.throws(() => searchChinese('{h4'), /花括号/);
  const dict = dictionaryByPattern(
    [
      { word: 'test', flags: 1 },
      { word: 'loop', flags: 2 },
      { word: 'rare', flags: 16 },
    ],
    { filter: 1 },
  );
  assert.deepEqual(Object.values(dict).flat(), ['test']);
});
