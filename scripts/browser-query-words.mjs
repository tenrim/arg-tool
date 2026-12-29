import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from '../test-tools/node_modules/playwright/index.mjs';
import { startBrowserTestSite } from './browser-test-site.mjs';
import { chooseNativeTask } from './browser-navigation.mjs';
const names = ['regex', 'anagram', 'handoff', 'variants', 'properties', 'pinyin', 'phrases'];
const cases =
  process.argv
    .find((arg) => arg.startsWith('--case='))
    ?.slice(7)
    .split(',') || names;
assert(
  cases.every((name) => names.includes(name)),
  'Unknown query regression case',
);
const site = await startBrowserTestSite();
let browser;
try {
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROMIUM_PATH || undefined,
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(site.base + '/#home');
  const field = (id) => page.locator('#' + id);
  const download = async (id, expected) => {
    const [file] = await Promise.all([page.waitForEvent('download'), field(id).click()]);
    assert.deepEqual(await readFile(await file.path()), Buffer.from(expected));
  };
  const unavailable = async (...ids) => {
    for (const id of ids) assert(await field(id).isDisabled(), id);
  };
  const find = async (inputId, pattern) => {
    await field(inputId).fill(pattern);
    await field('word-run').click();
    await field('word-status').filter({ hasText: /^找到/ }).waitFor();
    return field('word-output').inputValue();
  };
  const lookup = async (input) => {
    await field('hanzi-input').fill(input);
    await field('hanzi-run').click();
    await page.waitForFunction(() => {
      const status = document.getElementById('hanzi-status').textContent;
      return status && !status.startsWith('正在载入');
    });
    return field('hanzi-output').inputValue();
  };
  for (const name of cases) {
    if (name === 'regex') {
      await chooseNativeTask(page, 'native:words-regex');
      const query = async (pattern, corpus) => {
        await page.locator('#word-query').fill(pattern);
        await page.locator('#word-custom').fill(corpus);
        await page.locator('#word-run').click();
        await page.waitForFunction(() => {
          const text = document.getElementById('word-status').textContent;
          return text && !text.startsWith('正在加载');
        });
        return {
          status: await page.locator('#word-status').textContent(),
          output: await page.locator('#word-output').inputValue(),
        };
      };
      for (const [pattern, corpus, expected] of [
        ['^\\D+$', 'abc 123', 'abc'],
        ['^\\W+$', 'abc @@@', '@@@'],
        ['^ABC$', 'abc', ''],
        ['^ABC$', 'abc ABC', 'ABC'],
        ['^abc$', 'abc 123', 'abc'],
        ['^nomatch$', 'abc', ''],
      ]) {
        const result = await query(pattern, corpus);
        assert.match(result.status, /^找到/);
        assert.equal(result.output, expected, pattern);
      }
      const invalid = await query('[', 'abc');
      assert(!invalid.status.startsWith('找到'));
      assert.equal(invalid.output, '');
      assert.equal(
        (await query('^abc$', 'abc')).output,
        'abc',
        'failure does not poison the next query',
      );
    } else if (name === 'anagram') {
      await chooseNativeTask(page, 'native:words');
      await field('word-custom').fill('');
      await field('word-dictionary').selectOption('idioms');
      for (const query of ['board above', 'ABOVEBOARD', 'above board'])
        assert.equal(await find('word-query', query), 'above board');
      assert.equal(await find('word-query', 'zonk out'), 'zonk out');
      assert.equal(await find('word-query', 'catch-22'), 'Catch-22');
      await download('word-download', 'Catch-22');
      await field('word-custom').fill('above board\nZONK OUT\nEbauche');
      for (const [query, original] of [
        ['above board', 'above board'],
        ['aboveboard', 'above board'],
        ['zonk out', 'ZONK OUT'],
        ['ehcuabe', 'Ebauche'],
        ['above', ''],
      ])
        assert.equal(await find('word-query', query), original);
      await field('word-custom').fill('');
      await chooseNativeTask(page, 'native:words-regex');
      assert.equal(await find('word-query', '^Catch-22$'), 'Catch-22');
      assert.equal(await find('word-query', '^catch-22$'), '');
      await unavailable('word-download', 'word-extract', 'word-result-notebook');
    } else if (name === 'handoff') {
      await chooseNativeTask(page, 'native:words-chinese');
      for (const query of ['{z中国}天气', '{z中国}##']) {
        await field('chinese-query').fill(query);
        await field('word-run').click();
        await field('word-status')
          .filter({ hasText: /组词条件.*#/ })
          .waitFor();
        assert.equal(await field('word-output').inputValue(), '');
        await unavailable('word-download', 'word-extract', 'word-result-notebook');
      }
      assert((await find('chinese-query', '{z黑#&z#术}{z#球&z#术}')).includes('枪手'));
      const invalidAnswer = async (error = false) => {
        assert.equal(await field('extract-output').inputValue(), '');
        assert.match(await field('extract-status').textContent(), error ? /索引无效/ : /^$/);
        await unavailable('extract-download', 'extract-result-notebook');
      };
      for (const word of ['一心一意', '画蛇添足']) {
        await chooseNativeTask(page, 'native:words-chinese');
        await field('chinese-dictionary').selectOption('idioms');
        assert.equal(await find('chinese-query', word), word);
        await field('word-extract').click();
        await field('extract-input').waitFor();
        assert.equal(await field('extract-input').inputValue(), word);
        await invalidAnswer();
        await field('extract-run').click();
        await download('extract-download', word[0]);
      }
      await field('extract-input').fill('𠮷甲\n日月');
      await invalidAnswer();
      await field('extract-run').click();
      assert.equal(await field('extract-output').inputValue(), '𠮷日');
      await field('extract-indices').fill('2');
      await invalidAnswer();
      await field('extract-run').click();
      await download('extract-download', '甲月');
      await field('extract-indices').fill('99');
      await invalidAnswer();
      await field('extract-run').click();
      await invalidAnswer(true);
      await chooseNativeTask(page, 'native:extract-last');
      await field('extract-run').click();
      assert.equal(await field('extract-output').inputValue(), '甲月');
      await chooseNativeTask(page, 'native:extract-transpose');
      await invalidAnswer();
      const draft = '合成草稿 529\n第二行';
      await field('extract-input').fill(draft);
      await chooseNativeTask(page, 'native:words-chinese');
      assert.equal(await find('chinese-query', '甲乙丙丁戊己庚辛壬癸'), '');
      await unavailable('word-download', 'word-extract', 'word-result-notebook');
      await field('word-extract').dispatchEvent('click');
      await chooseNativeTask(page, 'native:hanzi-simplified');
      assert.equal(await lookup('漢字'), '汉字');
      await field('hanzi-input').fill('新輸入');
      assert.equal(await field('hanzi-status').textContent(), '');
      await unavailable('hanzi-download', 'hanzi-extract', 'hanzi-result-notebook');
      await field('hanzi-extract').dispatchEvent('click');
      await chooseNativeTask(page, 'native:extract-position');
      assert.equal(await field('extract-input').inputValue(), draft);
      await field('extract-indices').fill('1');
    } else if (name === 'variants') {
      await chooseNativeTask(page, 'native:hanzi-simplified');
      for (const [source, expected] of [
        ['　　臺灣的風景\n\t學習軟體  \n', '　　台湾的风景\n\t学习软体  \n'],
        ['\n\n測試\n\n', '\n\n测试\n\n'],
      ]) {
        assert.equal(await lookup(source), expected);
        await download('hanzi-download', expected);
      }
      for (const text of ['国'.repeat(1999) + '𠮷', '𠮷'.repeat(2000)]) {
        assert.equal(await lookup(text), text);
        await download('hanzi-download', text);
      }
      assert.equal(await lookup('𠮷'.repeat(2001)), '');
      assert.match(await field('hanzi-status').textContent(), /2,000/);
      await unavailable('hanzi-download', 'hanzi-extract');
      await chooseNativeTask(page, 'native:hanzi-traditional');
      const converted = '  頭髮與理髮\n\t發展  \n';
      assert.equal(await lookup('  头发与理发\n\t发展  \n'), converted);
      await download('hanzi-download', converted);
    } else if (name === 'properties') {
      await chooseNativeTask(page, 'native:hanzi');
      const result = await lookup('国𠮷𠀀𰻞𪚥﨑中');
      assert(!result.includes('五笔：/'));
      await field('hanzi-property').selectOption('fiveStroke');
      await field('hanzi-project').click();
      const expected =
        'LGYI\n未收录（𠮷）\n未收录（𠀀）\n未收录（𰻞）\n未收录（𪚥）\n未收录（﨑）\nKHK';
      assert.equal(await field('hanzi-output').inputValue(), expected);
      await download('hanzi-download', expected);
      await field('hanzi-property').selectOption('character');
      assert.equal(await field('hanzi-output').inputValue(), '');
      await unavailable('hanzi-download', 'hanzi-extract', 'hanzi-result-notebook');
      await field('hanzi-project').click();
      assert.equal(await field('hanzi-output').inputValue(), [...'国𠮷𠀀𰻞𪚥﨑中'].join('\n'));
      await field('hanzi-property').selectOption('fiveStroke');
      await field('hanzi-project').click();
      await field('hanzi-extract').click();
      await field('extract-input').waitFor();
      assert.equal(await field('extract-input').inputValue(), expected);
      await chooseNativeTask(page, 'native:hanzi');
      const full = field('hanzi-full');
      await field('hanzi-full-input').fill('永明');
      await full.getByRole('button', { name: '查看汉字', exact: true }).click();
      const drawings = full.locator('.hanzi-native-drawing svg');
      await drawings.nth(1).waitFor();
      for (const [action, current] of [
        [null, 8],
        ['上一笔', 7],
        ['下一笔', 8],
      ]) {
        if (action) await full.getByRole('button', { name: action, exact: true }).click();
        for (const [index, character, shown] of [
          [0, '永', 5],
          [1, '明', current],
        ]) {
          const svg = drawings.nth(index);
          assert.equal(await svg.locator('path[opacity="1"]').count(), shown);
          assert.equal(await svg.getAttribute('aria-label'), character + ' 的前 ' + shown + ' 笔');
        }
      }
    } else {
      await chooseNativeTask(page, name === 'pinyin' ? 'native:hanzi-sound' : 'native:hanzi-idiom');
      if (name === 'phrases') {
        assert(
          (await lookup('?心?意')).includes('一心一意'),
          'a wildcard in the first position stays a character query',
        );
        const all = await lookup('????');
        const expected = await page.evaluate(() =>
          window.cnchar.idiom.dict.idiom.filter((word) => [...word].length === 4),
        );
        assert(expected.length > 1000);
        assert.deepEqual(
          all.split('\n'),
          expected,
          'all matches, including downloads and recording source, remain in the original output',
        );
        await chooseNativeTask(page, 'native:hanzi-xhy');
        assert.equal(
          await lookup('大'),
          await page.evaluate(() => window.cnchar.xhy('大', 'fuzzy').join('\n')),
        );
        console.log('PASS query-' + name);
        continue;
      }
      const all = await lookup('yong');
      for (const char of ['永', '用', '庸', '詠']) assert(all.includes(char));
      const third = await lookup('yong3');
      assert(third.includes('永') && !third.includes('用'));
      assert.equal(await lookup('yǒng'), third);
      assert.equal(
        await lookup('YO\u030cNG'),
        third,
        'decomposed Unicode tone marks normalize before lookup',
      );
      assert.equal(
        await lookup('yong0'),
        '未找到匹配结果。',
        'explicit neutral tone is not expanded to all tones',
      );
      await unavailable('hanzi-extract', 'hanzi-download', 'hanzi-result-notebook');
      for (const invalid of [
        'shǎn3',
        'mā1',
        'lǜ4',
        'shǎn shan3',
        'ma\u03041',
        'maā',
        'māa',
        'zzzz',
      ]) {
        assert.equal(await lookup(invalid), '');
        assert.match(await field('hanzi-status').textContent(), /声调只标一次.*shǎn.*shan3/);
        await unavailable('hanzi-download', 'hanzi-extract');
      }
      assert.match(await lookup('shǎn'), /闪/);
      const lv = await lookup('lv4');
      assert(lv.includes('绿'));
      assert.equal(await lookup('lü4'), lv);
      assert.equal(await lookup('lǜ'), lv);
      assert.equal(
        await lookup('lü'),
        await page.evaluate(() =>
          [...new Set(window.cnchar.spellToWord('lü', 'alltone'))].join(' '),
        ),
      );
    }
    console.log('PASS query-' + name);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await site.close();
}
