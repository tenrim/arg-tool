import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  createRegistry,
  resolveCapability,
  searchEntries,
} from '../public/capabilities/registry.js';
import { capabilityRoute } from '../public/capabilities/routes.js';
import { createPreferenceTargets } from '../public/capabilities/preference-targets.js';
import { BYTE_CODEC_OPTIONS } from '../public/completion/catalog.js';
import { rankCapabilities, literalSearchEvidence } from '../public/capabilities/search.js';
const registry = createRegistry(
  JSON.parse(await readFile(new URL('../public/vendor/cyberchef/catalogue.json', import.meta.url))),
);
const marked = (text, ranges) => ranges.map(([start, end]) => text.slice(start, end)).join('|');

test('字节编码搜索命中原有操作及双下拉选择，收藏保留方向，近似数字不能改写编码名', () => {
  const targets = createPreferenceTargets(registry);
  const original = 'byte-codecs?task=native%3Abyte-codecs';
  assert.equal(targets.resolve(original).route, original);
  assert.equal(BYTE_CODEC_OPTIONS.length, 17);
  for (const [codec] of BYTE_CODEC_OPTIONS) {
    for (const [verb, label] of [
      ['encode', '编码'],
      ['decode', '解码'],
    ]) {
      const id = codec + '-' + verb;
      for (const query of [verb + ' ' + codec, codec + ' ' + verb, codec + label, label + codec]) {
        const [found] = searchEntries(registry, query);
        assert.equal(found?.id, 'native:byte-codecs', query);
        assert.equal(found.preferredDirection, id, query);
        assert.equal(found.searchMatch.approximate, false);
        const route = capabilityRoute(found);
        assert.equal(route, original + '&dir=' + id);
        assert.equal(targets.resolve(route)?.route, route);
      }
      const { entry, direction } = resolveCapability(registry, 'native:byte-codecs', undefined, id);
      const choice = entry.open.nativeDirections.find((item) => item.id === direction);
      assert.deepEqual(
        choice.controls.map((c) => [c.selector, c.value]),
        [
          ['#byte-codecs-codec', codec],
          ['#byte-codecs-direction', verb],
        ],
      );
    }
  }
  for (const [query, id, direction] of [
    ['Base65536', 'native:byte-codecs', 'base65536-encode'],
    ['From Base 65536', 'native:byte-codecs', 'base65536-decode'],
    ['解码Ｂａｓｅ６５５３６', 'native:byte-codecs', 'base65536-decode'],
    ['Base128 decode', 'native:base128', 'decode'],
    ['Decode Base 16384', 'native:base16384', 'decode'],
    ['Base256Emoji decode', 'native:base256emoji', 'decode'],
    ['编码Base36', 'native:base36-bytes', 'encode'],
  ]) {
    const [hit] = searchEntries(registry, query);
    assert.equal(hit?.id, id, query);
    assert.equal(hit.preferredDirection, direction, query);
  }
  for (const term of ['Base16', 'To Base16', 'Base16 编码', 'encode Base 16'])
    assert.equal(searchEntries(registry, term)[0]?.preferredOperation, 'To Hex', term);
  for (const term of ['Base16 decode', 'From Base16', 'Base16解码', '解码Base16'])
    assert.equal(searchEntries(registry, term)[0]?.preferredOperation, 'From Hex', term);
  assert.deepEqual(searchEntries(registry, 'Base65537解码'), []);
  assert.equal(searchEntries(registry, '扩展字节编码')[0].preferredDirection, undefined);
  assert.equal(registry.byId.get('native:byte-codecs').preferredDirection, undefined);
});

test('search: knowledge preference filters before exact/fuzzy matching without changing browsing or explicit knowledge searches', () => {
  assert(
    !searchEntries(registry, '复利').some((e) => e.category === 'knowledge'),
    'default callers exclude lessons',
  );
  const before = JSON.stringify(registry.entries),
    options = { includeKnowledge: false };
  const filtered = searchEntries(registry, '复利', '', options);
  assert(filtered.some((e) => e.id === 'native:interest-growth'));
  assert(!filtered.some((e) => e.category === 'knowledge'));
  assert(
    searchEntries(registry, '复利', '', { includeKnowledge: true }).some(
      (e) => e.category === 'knowledge',
    ),
  );
  assert(
    searchEntries(registry, '复利', 'knowledge', options).every((e) => e.category === 'knowledge'),
  );
  assert(searchEntries(registry, '复利', 'knowledge', options).length);
  assert(
    searchEntries(registry, '', '', options).some((e) => e.category === 'knowledge'),
    'empty browsing retains all categories',
  );
  const data = [
    { id: 'article', title: 'Headphone', category: 'knowledge', aliases: [] },
    { id: 'tool', title: 'Headphones', category: 'other', aliases: [] },
  ];
  assert.deepEqual(
    rankCapabilities(data, 'Headphone', '', options).map((e) => e.id),
    ['tool'],
  );
  assert.deepEqual(
    rankCapabilities(data, 'Hedphone', '', options).map((e) => e.id),
    ['tool'],
    'excluded articles cannot suppress fuzzy tool results',
  );
  assert.equal(JSON.stringify(registry.entries), before);
});
test('search: default index never reads lesson metadata and opt-in indexes remain isolated', () => {
  let reads = 0;
  const entries = [
    {
      id: 'lesson',
      category: 'knowledge',
      title: 'Headphone',
      get aliases() {
        reads++;
        return ['Headphones'];
      },
    },
    { id: 'tool', category: 'other', title: 'Headphones', aliases: [] },
  ];
  rankCapabilities(entries, '');
  assert.equal(reads, 0, 'browsing does not build an index');
  assert.deepEqual(
    rankCapabilities(entries, 'Hedphone').map((e) => e.id),
    ['tool'],
  );
  assert.equal(reads, 0);
  assert(
    rankCapabilities(entries, 'Headphone', '', { includeKnowledge: true }).some(
      (e) => e.id === 'lesson',
    ),
  );
  assert(reads > 0);
  const prior = reads;
  assert.deepEqual(
    rankCapabilities(entries, 'Headphone').map((e) => e.id),
    ['tool'],
  );
  assert.equal(reads, prior);
  assert(rankCapabilities(entries, 'Headphone', 'knowledge').some((e) => e.id === 'lesson'));
});
test('search evidence uses original display offsets for exact, normalized and fuzzy matches', () => {
  const entries = [{ id: 'headphones', title: 'Wireless Headphone', aliases: [] }];
  const exact = rankCapabilities(entries, 'HEADPHONE')[0];
  assert.equal(marked(exact.title, exact.searchMatch.title), 'Headphone');
  assert.deepEqual(exact.searchMatch.snippets, []);
  const fuzzy = rankCapabilities(entries, 'hedphone')[0];
  assert.equal(fuzzy.searchMatch.approximate, true);
  assert.equal(marked(fuzzy.title, fuzzy.searchMatch.title), 'He|dphone');
  const normalized = { title: '🎧 Ｂａｓｅ ６４ · café e\u0301 ﬃ 𝒜', aliases: [] };
  for (const [query, expected] of [
    ['base64', 'Ｂａｓｅ ６４'],
    ['é', 'é|e\u0301'],
    ['ffi', 'ﬃ'],
    ['a', 'ａ|a|𝒜'],
  ]) {
    assert.equal(
      marked(normalized.title, literalSearchEvidence(normalized, query).title),
      expected,
      query,
    );
  }
  assert.equal(entries[0].searchMatch, undefined);
  const greek = rankCapabilities([{ id: 'g', title: 'ΟΣ', aliases: [] }], 'ος')[0];
  assert.equal(
    marked(greek.title, greek.searchMatch.title),
    'ΟΣ',
    'contextual lowercase normalization stays consistent with searchText',
  );
});
test('search evidence explains alias and operation matches with bounded original context', () => {
  for (const query of ['ASCII', 'From Base64', 'Pyhton', '提取日期']) {
    const result = searchEntries(registry, query)[0];
    assert.ok(
      result.searchMatch.title.length || result.searchMatch.snippets.some((s) => s.ranges.length),
      query,
    );
    assert.ok(result.searchMatch.snippets.length <= 2);
  }
  const inverse = searchEntries(registry, 'From Base64')[0];
  assert.equal(
    inverse.searchMatch.snippets[0].text,
    'From Base64',
    'complete operation match precedes unrelated From Base32 token matches',
  );
  const text = '开头'.repeat(100) + '目标词' + '后续'.repeat(100);
  const entry = { id: 'a', title: '工具', aliases: [text] },
    match = rankCapabilities([entry], '目标词')[0].searchMatch;
  assert.ok(match.snippets[0].text.startsWith('…'));
  assert.ok(match.snippets[0].text.length <= 122);
  assert.equal(marked(match.snippets[0].text, match.snippets[0].ranges), '目标词');
  const multi = rankCapabilities(
    [{ id: 'b', title: '文字', aliases: ['键盘编码'] }],
    '文字 键盘',
  )[0];
  assert.equal(marked(multi.title, multi.searchMatch.title), '文字');
  assert.equal(
    marked(multi.searchMatch.snippets[0].text, multi.searchMatch.snippets[0].ranges),
    '键盘',
  );
  assert.equal(
    rankCapabilities([entry], '')[0],
    entry,
    'empty search retains canonical entries without stale highlights',
  );
});
test('search: local fuzzy matching tolerates typos while exact titles and directions retain priority', () => {
  assert.equal(searchEntries(registry, 'ASCII 文本与数字')[0].id, 'topic:character-codes');
  assert.equal(
    searchEntries(registry, 'ASCII')[0].id,
    'topic:character-codes',
    'an exact tool alias precedes its similarly named lesson',
  );
  assert.equal(searchEntries(registry, 'ASCII')[0].preferredVariant, 'native:ascii');
  assert.ok(
    searchEntries(registry, 'Bsae64')
      .slice(0, 8)
      .some((entry) => entry.id === 'topic:base-family'),
  );
  assert.ok(
    searchEntries(registry, 'Pyhton')
      .slice(0, 8)
      .some((entry) => entry.id === 'topic:code-runner'),
  );
  assert.equal(searchEntries(registry, 'From Base64')[0].preferredOperation, 'From Base64');
  assert.equal(searchEntries(registry, 'To Base64')[0].preferredOperation, 'To Base64');
  assert.equal(searchEntries(registry, 'CIF')[0].id, 'native:model');
  assert.equal(
    searchEntries(registry, 'COD CIF')[0].id,
    'native:cod',
    'an explicit online source selects retrieval while a bare file format retains the local file reader',
  );
  assert.deepEqual(
    searchEntries(registry, 'SM4').map((entry) => entry.id),
    ['pair:SM4%20Encrypt'],
    'default search returns only the known tool',
  );
  assert.deepEqual(
    searchEntries(registry, 'SM4', '', { includeKnowledge: true }).map((entry) => entry.id),
    ['pair:SM4%20Encrypt', 'learn:function-pair:SM4%20Encrypt'],
    'opt-in search never expands to lookalike algorithms',
  );
});

test('search: consolidated topics keep exact operation and native-mode intent without duplicate member results', () => {
  const before = JSON.stringify(registry.entries);
  for (const [query, id, op] of [
    ['PGP Verify', 'topic:pgp', 'PGP Verify'],
    ['PGP Sign', 'topic:pgp', 'PGP Sign'],
    ['Extract dates', 'topic:extract-patterns', 'Extract dates'],
    ['提取日期', 'topic:extract-patterns', 'Extract dates'],
    ['Extract URLs', 'topic:extract-patterns', 'Extract URLs'],
    ['MD5', 'topic:hash-digests', 'MD5'],
  ]) {
    const results = searchEntries(registry, query),
      matches = results.filter((entry) => entry.id === id);
    assert.equal(matches.length, 1, query + ' has one actual workbench result');
    assert.equal(matches[0].preferredOperation, op, query + ' opens the requested real action');
    assert.ok(
      !results.some((entry) => entry.id === 'op:' + encodeURIComponent(op)),
      'merged actions are not separate search entries',
    );
  }
  for (const [query, id, variant] of [
    ['Python', 'topic:code-runner', 'native:code-python'],
    ['仓颉', 'topic:hanzi-lookup', 'native:hanzi-cangjie'],
    ['五笔', 'topic:hanzi-lookup', 'native:hanzi-wubi'],
    ['Boggle', 'topic:word-grids', 'native:word-boggle'],
    ['歇后语', 'topic:chinese-phrases', 'native:hanzi-xhy'],
  ]) {
    const results = searchEntries(registry, query),
      match = results.find((entry) => entry.id === id);
    assert.ok(match, query);
    assert.equal(match.preferredVariant, variant, query + ' retains its original controller mode');
    assert.ok(!results.some((entry) => entry.id === variant));
  }
  assert.equal(
    JSON.stringify(registry.entries),
    before,
    'transient selection intent must never overwrite canonical defaults',
  );
});
test('search: cached indexes preserve inventory, category bounds, hidden entries and immutable registry values', () => {
  const before = JSON.stringify(registry.entries);
  const empty = rankCapabilities(registry.entries, '');
  assert.deepEqual(
    empty,
    registry.entries.filter((entry) => entry.listed !== false),
  );
  assert.ok(
    searchEntries(registry, 'Bsae64', 'codec').every((entry) => entry.category === 'codec'),
  );
  assert.deepEqual(searchEntries(registry, 'Bsae64', 'missing'), []);
  assert.ok(!searchEntries(registry, 'Fork').some((entry) => entry.mode === 'chain'));
  assert.equal(JSON.stringify(registry.entries), before);
  assert.deepEqual(searchEntries(registry, 'zzqvwxnoexistentsearchzz'), []);
});

test('bare algorithm searches prefer executable tools and their matching topic operation', () => {
  for (const algorithm of ['Base32', 'Base64', 'Base85']) {
    const result = searchEntries(registry, algorithm);
    assert.equal(result[0].id, 'topic:base-family');
    assert.equal(result[0].preferredOperation, 'To ' + algorithm);
    assert.equal(
      searchEntries(registry, 'From ' + algorithm)[0].preferredOperation,
      'From ' + algorithm,
    );
    assert.equal(searchEntries(registry, algorithm, 'knowledge')[0].category, 'knowledge');
  }
  assert.equal(
    registry.coverage.visibleEntryCount,
    registry.coverage.visibleToolCount + registry.coverage.knowledgeCount,
  );
});

test('匹配层级先于代表位，专题成员的附带别名不会按操作名称提权', () => {
  const rows = [
    { id: 'alias-part', title: '泛用工具', variants: [{ title: '选项', aliases: ['参考标记表'] }] },
    { id: 'op-part', title: '操作集合', sourceOperationIds: ['查看标记值'] },
    { id: 'title-part', title: '提取标记' },
    { id: 'alias', title: '别称', aliases: ['标记'] },
    { id: 'prefix', title: '标记查看器', representativeRank: 2 },
    {
      id: 'algorithm',
      title: '原算法',
      aliases: ['标记'],
      coreNames: ['标记'],
      representativeRank: 0,
    },
    { id: 'exact', title: '标记' },
  ];
  assert.deepEqual(
    rankCapabilities(rows, '标记').map((e) => e.id),
    ['exact', 'algorithm', 'prefix', 'alias', 'title-part', 'op-part', 'alias-part'],
  );
});
