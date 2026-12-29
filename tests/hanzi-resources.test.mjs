import test from 'node:test';
import assert from 'node:assert/strict';
import {
  contextualPinyin,
  pinyinColumn,
  hanziColumn,
  hanziReadings,
  loadHanziResource,
} from '../public/round1/hanzi-resources.js';
import { pinyin } from '../public/vendor/round1/pinyin-pro/dist/index.mjs';

test('同一位置的得在整句、数字声调、逐字属性、轻声和韵母投影中一致', () => {
  const expected = { 0: ['de', 'de0', 'e'], 2: ['dé', 'de2', 'é'], 3: ['děi', 'dei3', 'ěi'] };
  for (const [text, tones] of [
    ['你说得对。', [0]],
    ['我得回家了。', [3]],
    ['他走得很快，我得走了。', [0, 3]],
    ['我得先得到许可。', [3, 2]],
    ['这件事我得想想。', [3]],
    ['你跑得快，美得冒泡。', [0, 0]],
    ['做得好就得表扬。', [0, 3]],
    ['我觉得你做得很好。', [0, 0]],
    ['你們還得早點回家。', [3]],
    ['𠮷🌥你走得太快，您得慢点。', [0, 3]],
    ['得到、获得、取得、得分、得体、得意、得奖、心得。', Array(8).fill(2)],
    ['你说\n得对，我得\n回家了。', [2, 2]],
    ['我得出结论，他得了奖。', [2, 2]],
    ['他总得走，记得提醒他。', [3, 0]],
  ]) {
    const marked = contextualPinyin(text, pinyin).filter((r) => r.origin === '得');
    const numbered = contextualPinyin(text, pinyin, 'num').filter((r) => r.origin === '得');
    const rows = hanziReadings(text, pinyin).filter((r) => r.character === '得');
    assert.deepEqual(
      marked.map((r) => r.num),
      tones,
      text,
    );
    assert.deepEqual(
      marked.map((r, i) => [r.pinyin, numbered[i].result, r.final]),
      tones.map((t) => expected[t]),
      text,
    );
    assert.deepEqual(
      rows.map((r) => r.pinyin),
      tones.map((t) => expected[t][1]),
      text,
    );
    assert.equal(hanziColumn(rows, 'tone'), tones.join('\n'), text);
    assert.ok(
      marked.every((r) => r.initial === 'd' && r.first === 'd' && r.polyphonic.length === 3),
    );
  }
  assert.equal(pinyin('得'), 'dé', '上下文不应污染其他查询的词典');
});

test('原词库的非目标汉字、轻声、变调、标点和生僻字在全部拼音投影中保持原样', () => {
  const text =
    '银行行长骑自行车经过重庆。 A行\n长大。k行，长颈鹿。 一把雨伞 一天 一本书 不是 不懂 女绿吕略虐 🧩𠮷';
  const marked = contextualPinyin(text, pinyin);
  const numeric = contextualPinyin(text, pinyin, 'num');
  assert.equal(pinyinColumn(marked), pinyin(text));
  assert.equal(pinyinColumn(numeric), pinyin(text, { toneType: 'num' }));
  for (const pattern of ['initial', 'final', 'first']) {
    assert.equal(
      pinyinColumn(pattern === 'first' ? numeric : marked, pattern),
      pinyin(text, { pattern, toneType: pattern === 'first' ? 'none' : 'symbol' }),
    );
    assert.equal(
      pinyinColumn(contextualPinyin(text, pinyin, 'none'), pattern),
      pinyin(text, { pattern, toneType: 'none' }),
    );
  }
});

test('逐字属性按原文语境取音，保留分词边界、轻声和缺项位置', () => {
  for (const separator of ['\n', '\r\n', ' ', ' @ ', '，', '。', '、', '🎶']) {
    const rows = hanziReadings('旅行' + separator + '长江', pinyin);
    assert.equal(hanziColumn(rows, 'initial'), 'l\nx\nc\nj');
    assert.equal(hanziColumn(rows, 'tone'), '3\n2\n2\n1');
  }
  const rows = hanziReadings('𠮷中国吗龘', pinyin);
  assert.equal(hanziColumn(rows, 'initial'), '未收录（𠮷）\nz\ng\nm\nd');
  assert.equal(hanziColumn(rows, 'tone'), '未收录（𠮷）\n1\n2\n0\n2');
  assert.equal(
    hanziColumn(
      [
        { character: '𠮷', stroke: 0 },
        { character: '中', stroke: 4 },
      ],
      'stroke',
    ),
    '未收录（𠮷）\n4',
  );
  assert.equal(hanziReadings('字'.repeat(301), pinyin).length, 300);
  assert.throws(() => hanziReadings('abc', pinyin), /未找到汉字/);
});

test('汉字资源用真实目录和码点构造地址，不把HTTP失败当成未收录', async () => {
  const calls = [];
  const data = { 永远: '长远；永久。' };
  const fetcher = async (url, options) => {
    calls.push({ url: String(url), options });
    return Response.json(data);
  };
  const controller = new AbortController();
  assert.deepEqual(
    await loadHanziResource('explanation', '永', { fetcher, signal: controller.signal }),
    data,
  );
  assert.match(calls[0].url, /\/data\/explanation\/%E6%B0%B8\.json$/);
  assert.equal(calls[0].options.signal, controller.signal);
  for (const status of [404, 503])
    await assert.rejects(
      loadHanziResource('explanation', '永', {
        fetcher: async () => new Response('', { status }),
      }),
      new RegExp('资料载入失败.*' + status),
    );
  await assert.rejects(
    loadHanziResource('explanation', '永', {
      fetcher: async () => {
        throw new TypeError('Failed to fetch');
      },
    }),
    /字词释义资料载入失败，请检查连接后重试/,
  );
});

test('只有有效原字库对象可用于未收录判断，笔顺必须保留有效原始数据', async () => {
  assert.deepEqual(
    await loadHanziResource('explanation', '永', { fetcher: async () => Response.json({}) }),
    {},
  );
  const drawing = {
    strokes: ['M 1 2 L 3 4'],
    medians: [
      [
        [1, 2],
        [3, 4],
      ],
    ],
    radStrokes: [],
  };
  assert.deepEqual(
    await loadHanziResource('draw', '永', { fetcher: async () => Response.json(drawing) }),
    drawing,
  );
  for (const data of [
    null,
    [],
    { strokes: [], medians: [] },
    { strokes: ['M 0 0'], medians: [[]] },
  ])
    await assert.rejects(
      loadHanziResource('draw', '永', { fetcher: async () => Response.json(data) }),
      /资料格式不正确/,
    );
  await assert.rejects(
    loadHanziResource('explanation', '永', {
      fetcher: async () =>
        new Response('broken', { headers: { 'content-type': 'application/json' } }),
    }),
    /资料格式不正确/,
  );
  await assert.rejects(
    loadHanziResource('explanation', '永', {
      fetcher: async () => ({
        ok: true,
        json: async () => {
          throw new TypeError('Failed to fetch');
        },
      }),
    }),
    /资料载入失败，请检查连接后重试/,
  );
});

test('取消后即使旧资源晚到也不得采纳，失败不缓存以允许下一次真实重试', async () => {
  const controller = new AbortController();
  let release;
  const pending = loadHanziResource('explanation', '永', {
    signal: controller.signal,
    fetcher: () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  });
  controller.abort();
  release(Response.json({ 永: '永久。' }));
  await assert.rejects(pending, { name: 'AbortError' });
  let calls = 0;
  const fetcher = async () =>
    ++calls === 1 ? new Response('', { status: 503 }) : Response.json({ 永: '永久。' });
  await assert.rejects(loadHanziResource('explanation', '永', { fetcher }), /503/);
  assert.deepEqual(await loadHanziResource('explanation', '永', { fetcher }), { 永: '永久。' });
  assert.equal(calls, 2);
});
