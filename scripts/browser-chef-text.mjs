import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chooseOperation, chooseNativeTask } from './browser-navigation.mjs';

async function download(page, button) {
  const [file] = await Promise.all([page.waitForEvent('download'), button.click()]);
  try {
    return await readFile(await file.path());
  } finally {
    await file.delete();
  }
}

async function search(page, query, capability) {
  await page.waitForFunction(() => document.documentElement.dataset.startupState === 'ready');
  await page.keyboard.press('Control+k');
  await page.locator('#workspace-search-input').fill(query);
  await page
    .locator('#workspace-search-results [role=option][data-capability="' + capability + '"]')
    .first()
    .click();
}

function tasks(page, record = () => {}) {
  const root = page.locator('.panel:visible .ct-tool:visible');
  async function select(name) {
    await chooseOperation(page, name);
    await root.locator('.ct-run').waitFor();
  }
  async function run(input, args = {}, error = false) {
    for (const [index, value] of Object.entries(args)) {
      const field = root.locator('.ct-parameters [data-arg="' + index + '"]');
      const control = field.locator('select,input,textarea').first();
      if (!(await control.isVisible())) {
        const details = field.locator('xpath=ancestor::details[1]');
        if (await details.count()) await details.locator('summary').first().click();
      }
      if (typeof value === 'boolean') await control.setChecked(value);
      else if (await field.locator('select').count()) await control.selectOption(String(value));
      else await control.fill(String(value));
    }
    if (input !== null) await root.locator('.ct-input').fill(input);
    await root.locator('.ct-run').click();
    await root.locator('.ct-run:enabled').waitFor();
    const status = await root.locator('.ct-status').innerText();
    const op = await root.getAttribute('data-operation');
    const ok = await root.locator('.ct-download').isEnabled();
    const text = ok ? await root.locator('.ct-output').inputValue() : null;
    const raw = ok ? await download(page, root.locator('.ct-download')) : null;
    const note = await root.locator('.ct-result').innerText();
    await record(op, {
      input,
      args,
      status,
      text,
      raw: raw?.toString(),
      hex: raw?.toString('hex'),
      note,
    });
    assert.equal(ok, !error, op + ' ' + JSON.stringify(input) + ' ' + status);
    return { text, raw, status, note };
  }
  return { root, select, run };
}

async function chain(page, op, record = () => {}) {
  await chooseNativeTask(page, 'native:cyberchef');
  await page.locator('#cyberchef-stage[data-ready=true]').waitFor();
  if (await page.locator('#chef-recipe .chef-step-heading strong').count())
    await page.locator('#chef-clear-recipe').click();
  await page.locator('#chef-category').selectOption('all');
  await page.locator('#chef-search').fill(op);
  await page.locator('#chef-operations [data-operation="' + op + '"]').click();
  return async (input, error = false) => {
    await page.locator('#chef-input').fill(input);
    await page.locator('#chef-run').click();
    await page.locator('#chef-run:enabled').waitFor();
    const status = await page.locator('#cyberchef-status').innerText();
    const ok = await page.locator('#chef-download').isEnabled();
    const text = await page.locator('#chef-output').inputValue();
    const raw = ok ? await download(page, page.locator('#chef-download')) : null;
    await record('chain ' + op, { input, status, text, raw: raw?.toString() });
    assert.equal(ok, !error, op + ' ' + JSON.stringify(input) + ' ' + status);
    return { text, raw, status };
  };
}

export async function textPreview(page, record) {
  const { root, select, run } = tasks(page, record);
  await search(page, '比较差异', 'topic:text-comparison');
  await page.locator('#panel-textlab .ct-tool[data-operation="Diff"]').waitFor();
  const help = page.locator('#panel-textlab .tool-help-button');
  await help.click();
  assert.match(
    await page.locator('#panel-textlab .ct-instructions:visible').innerText(),
    /同一个输入框.*空行.*样本分隔符/,
  );
  await help.click();
  assert.match(await root.locator('.ct-input-guidance').innerText(), /AXC.*ABC/);
  assert.match((await run('AXC', {}, true)).status, /样本分隔符.*空一行/);
  assert.match((await run('AXC', { 0: 'ABC' }, true)).status, /样本分隔符/);
  await root.locator('.ct-input-guidance button').click();
  assert.equal(await root.locator('.ct-input').inputValue(), 'AXC\n\nABC');
  const diff = await run(null);
  assert.equal(diff.text, 'A【删除：X】【新增：B】C');
  assert.equal(diff.raw.toString(), 'A<del>X</del><ins>B</ins>C');
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text) => {
          window.copiedChefText = text;
        },
      },
    });
  });
  await root.locator('.ct-copy').click();
  assert.equal(await page.evaluate(() => window.copiedChefText), diff.text);
  await root.locator('[data-notebook-result]').click();
  const capture = page.locator('#notebook-capture');
  await capture.locator('.notebook-capture-preview').filter({ hasText: diff.text }).waitFor();
  await capture.locator('select').filter({ hasText: '原始结果.txt' }).selectOption('1');
  await capture
    .locator('.notebook-capture-preview')
    .filter({ hasText: diff.raw.toString() })
    .waitFor();
  await capture.getByRole('button', { name: '关闭', exact: true }).click();
  assert.equal((await run('old\n\nnew')).text, '【删除：old】【新增：new】');
  const changed = await run('AB\n\nAC');
  assert.equal(changed.text, 'A【删除：B】【新增：C】');
  const same = await run('ABC\n\nABC');
  assert.equal(same.text, 'ABC');
  assert.match(same.note, /未发现差异/);
  assert.equal((await run('A\n\nB|A\n\nC', { 0: '|' })).text, 'A\n\n【删除：B】【新增：C】');
  await select('Fuzzy Match');
  assert.equal((await run('Lamp', { 0: 'la' })).text, '【命中：La】mp');
  assert.match((await run('Lamp', { 0: 'pa' })).note, /未找到匹配/);
  const lines = 'red fox\nblue hat\nspring\npurple\n';
  for (const word of ['red', 'blue']) {
    const result = await run(lines, { 0: word });
    assert.equal(result.text, lines.replace(word, '【命中：' + word + '】'));
    assert.match(result.raw.toString(), /<span class="hl\d"><b>/);
  }
  assert.match((await run(lines, { 0: 'none' })).note, /未找到匹配/);
  await select('Offset checker');
  assert.equal((await run('MIST#42\n\nMIST@19')).text, '【相同：MIST】#42\n\n【相同：MIST】@19');
  await select('Regular expression');
  const high = 'Highlight matches';
  assert.equal(
    (await run('X-12 then ID-345', { 1: 'ID-\\d+', 8: high })).text,
    'X-12 then 【命中：ID-345】',
  );
  const digits = 'A=31 雾 b=17。';
  assert.equal((await run(digits, { 1: '[0-9]+' })).text, 'A=【命中：31】 雾 b=【命中：17】。');
  assert.equal((await run(digits, { 1: '[a-z]+' })).text, '【命中：A】=31 雾 【命中：b】=17。');
  assert.match((await run(digits, { 1: 'qwerty' })).note, /未找到匹配/);
  for (const [input, pattern, expected] of [
    ['A | B | C', ' [A-Z] ', ' B '],
    ['\tX\t', '\\tX\\t', '\tX\t'],
    ['A B  C', ' +', ' \n  '],
    ['A\nB\nC', '\\nB\\n', '\nB\n'],
  ]) {
    const result = await run(input, { 1: pattern, 8: 'List matches' });
    assert.equal(result.text, expected);
    assert.deepEqual(result.raw, Buffer.from(expected));
    assert.match(result.note, /空白示意/);
  }
  const compare = await chain(page, 'Diff', record);
  const result = await compare('AB\n\nAC');
  assert.equal(result.text, changed.text);
  assert.deepEqual(result.raw, changed.raw);
  assert.equal((await compare('ABC\n\nABC')).text, 'ABC');
  assert.match(await page.locator('#chef-output-info').innerText(), /未发现差异/);
}

export async function textStructure(page, record) {
  const { root, select, run } = tasks(page, record);
  await select('To Table');
  const table = await run('Name|Score\nAda|7\nLin|12', { 0: '|', 2: true, 3: 'HTML' });
  assert.equal(table.text, '| Name | Score |\n| --- | --- |\n| Ada | 7 |\n| Lin | 12 |');
  assert.match(table.raw.toString(), /<th>Name<\/th><th>Score<\/th>/);
  assert.equal((await run('A,B\nC,D', { 0: ',', 2: false })).text, '| A | B |\n| C | D |');
  assert.equal(
    (await run('key,freq\nAB,123\nAB1,23')).text,
    '| key | freq |\n| AB | 123 |\n| AB1 | 23 |',
  );
  assert.equal(
    (await run('a,b,c\n1,,23\n12,,3')).text,
    '| a | b | c |\n| 1 |  | 23 |\n| 12 |  | 3 |',
  );
  await select('Render Markdown');
  assert.equal((await run('- A\n- B')).text, '- A\n- B');
  const md = await run('# First\n\n1. **红色**\n2. 蓝色\n\n[入口](#home)');
  assert.equal(md.text, '# First\n1. **红色**\n2. 蓝色\n[入口](#home)');
  assert.match(md.raw.toString(), /<h1>First<\/h1>/);
  assert.equal(
    await root.locator('.ct-result :is(a,script,img,iframe,style,object,embed)').count(),
    0,
  );
  const inert = await page.evaluate(async () => {
    const { htmlText } = await import('/chef-tools/result-view.js');
    return htmlText(
      '   &lt;hello&gt;<style>omit</style><script>omit</script><iframe>omit</iframe>\t',
    );
  });
  assert.equal(inert, '   <hello>\t');
}

export async function colourParsing(page, record) {
  const { root, select, run } = tasks(page, record);
  const article = 'function-op:Parse%20colour%20code';
  await page.goto(
    new URL('/#knowledge?task=' + encodeURIComponent('learn:' + article), page.url()).href,
  );
  const detail = page.locator('[data-knowledge-detail="' + article + '"]');
  await detail.locator('[data-knowledge-related]').first().click();
  for (const refresh of [false, true]) {
    if (refresh) await page.reload();
    await page.locator('#ct-image[data-operation="Parse colour code"] .ct-run').waitFor();
    assert.equal(await root.locator('.ct-source').inputValue(), 'text');
    assert.equal(await root.locator('.ct-input').isVisible(), true);
    for (const [colour, rgb] of [
      ['#f80', [255, 136, 0]],
      ['#ff8800', [255, 136, 0]],
      ['#fff', [255, 255, 255]],
      ['#09C', [0, 153, 204]],
      ['#ff000080', [255, 0, 0, 128 / 255]],
      ['#f008', [255, 0, 0, 136 / 255]],
      ['#0000', [0, 0, 0, 0]],
      ['rgba(255,0,0,0.5)', [255, 0, 0, 0.5]],
      ['hsla(120, 100%, 50%, 0.5)', [0, 255, 0, 0.5]],
      ['cmyk(0, 1, 1, 0)', [255, 0, 0]],
    ]) {
      const result = await run(colour);
      const hex = '#' + Buffer.from(rgb.slice(0, 3)).toString('hex');
      const rgba = 'rgba(' + [...rgb.slice(0, 3), rgb[3] ?? 1].join(', ') + ')';
      assert.ok(result.text.includes(hex) && result.text.includes(rgba), result.text);
      assert.ok(result.raw.toString().includes(rgba));
      assert.equal(await root.locator('.ct-result script,.ct-result #colorpicker').count(), 0);
    }
    for (const invalid of [
      '#xyz',
      'not-a-color',
      '#ff88000',
      '#ff8800xx',
      'rgb(256,0,0)',
      'rgba(1,2,3,1.2)',
    ])
      assert.match((await run(invalid, {}, true)).status, /颜色/);
    assert.match((await run('#000000')).text, /#000000/);
  }
  await root.locator('.ct-source').selectOption('file');
  await root
    .locator('.ct-file-input')
    .setInputFiles({ name: 'colour.txt', mimeType: 'text/plain', buffer: Buffer.from('#09c') });
  await select('Resize Image');
  await select('Parse colour code');
  assert.equal(await root.locator('.ct-source').inputValue(), 'file');
  assert.match((await run(null)).text, /#0099cc/);
}

export async function textComparison(page, record) {
  const { select, run } = tasks(page, record);
  await select('Hamming Distance');
  for (const [a, b] of [
    ['E', '中'],
    ['中', 'E'],
    ['中', 'abc'],
    ['abc', '中'],
    ['雾', 'ABC'],
    ['ab', 'é'],
    ['😄', 'AB'],
    ['粥', '米'],
    ['é', 'è'],
  ]) {
    const left = Buffer.from(a),
      right = Buffer.from(b);
    const mismatch = left.length !== right.length;
    for (const format of ['Raw string', 'Hex']) {
      const input =
        format === 'Hex' ? left.toString('hex') + '\n\n' + right.toString('hex') : a + '\n\n' + b;
      const result = await run(input, { 1: 'Byte', 2: format }, mismatch);
      if (mismatch) assert.match(result.status, /字节长度不同/);
      else {
        const distance = left.reduce((n, value, i) => n + Number(value !== right[i]), 0);
        assert.equal(result.text, String(distance));
        assert.deepEqual(result.raw, Buffer.from(String(distance)));
      }
    }
  }
  assert.equal((await run('F0 32\n\nFF32', { 1: 'Bit', 2: 'Hex' })).text, '4');
  assert.equal((await run('中|abc', { 0: '|', 1: 'Byte', 2: 'Raw string' })).text, '3');
  const compare = await chain(page, 'Hamming Distance', record);
  for (const input of ['E\n\n中', '中\n\nE'])
    assert.match((await compare(input, true)).status, /字节长度不同/);
  assert.equal((await compare('中\n\nabc')).text, '3');
  assert.equal((await compare('abc\n\ndef')).text, '3');
}

export async function textEmail(page, record) {
  const { select, run } = tasks(page, record);
  await select('Extract email addresses');
  const list = 'team@example.com\nclue@example.org';
  for (const [input, expected] of [
    ['team@example.com，clue@example.org', list],
    ['联系：team@example.com，抄送：clue@example.org。', list],
    ['a@example.org、b@example.net', 'a@example.org\nb@example.net'],
    ['提示：support@archive.example.com；严禁转发。', 'support@archive.example.com'],
    ['team@example.com, clue@example.org.', list],
    [list, list],
    ['联系：读者@例子.中国、作者@示例.公司', '读者@例子.中国\n作者@示例.公司'],
  ]) {
    const result = await run(input);
    assert.equal(result.text, expected);
    assert.deepEqual(result.raw, Buffer.from(expected));
  }
  const sorted = await run('b@example.net、a@example.org，b@example.net', {
    0: true,
    1: true,
    2: true,
  });
  assert.equal(sorted.text, 'Total found: 2\n\na@example.org\nb@example.net');
  const extract = await chain(page, 'Extract email addresses', record);
  for (const sep of ['，', '\n']) {
    const result = await extract('kid@example.com' + sep + 'fox@example.net');
    assert.equal(result.text, 'kid@example.com\nfox@example.net');
    assert.deepEqual(result.raw, Buffer.from(result.text));
  }
}

export async function textUnicode(page, record) {
  const { root, select, run } = tasks(page, record);
  await select('Unicode Text Format');
  for (const [underline, strike, samples, suffix] of [
    [true, false, ['Ab', 'é', '中', 'A😀B'], '\u0332'],
    [false, true, ['A', '中', '🧩'], '\u0336'],
    [true, true, ['é中😀'], '\u0336\u0332'],
    [false, false, ['é中😀'], ''],
  ]) {
    for (const input of samples) {
      const expected = Array.from(input, (ch) => ch + suffix).join('');
      const result = await run(input, { 0: underline, 1: strike });
      assert.equal(result.text, expected);
      assert.deepEqual(result.raw, Buffer.from(expected));
    }
  }
  await root.locator('.ct-source').selectOption('hex');
  assert.match((await run('e4 b8', { 0: true }, true)).status, /UTF-8/);
  assert.deepEqual((await run('e4 b8 ad')).raw, Buffer.from('e4b8adccb2', 'hex'));
}

export async function textItems(page, record) {
  const { select, run } = tasks(page, record);
  const split = 'Nothing (separate chars)';
  for (const [op, cases] of [
    [
      'Unique',
      [
        ['😀😁😀', false, '😀😁'],
        ['𠮷𠮶𠮷', false, '𠮷𠮶'],
        ['甲乙甲', false, '甲乙'],
        ['🧩🧪🧩', false, '🧩🧪'],
      ],
    ],
    [
      'Head',
      [
        ['A𠮷B', 2, 'A𠮷'],
        ['𠮷野家', 1, '𠮷'],
        ['A😄B', 2, 'A😄'],
        ['A中B', 2, 'A中'],
      ],
    ],
    [
      'Tail',
      [
        ['A𠮷B', 2, '𠮷B'],
        ['A🧩', 1, '🧩'],
        ['A😄B', 2, '😄B'],
        ['A中B', 2, '中B'],
      ],
    ],
    [
      'Sort',
      [
        ['😁😀', false, '😀😁'],
        ['A𠮷𠮶', false, 'A𠮶𠮷'],
        ['BAC', false, 'ABC'],
      ],
    ],
    [
      'Filter',
      [
        ['A🧩B', '🧩', '🧩'],
        ['A𠮷B', '𠮷', '𠮷'],
        ['A中B', '中', '中'],
      ],
    ],
  ]) {
    await select(op);
    for (const [input, arg, expected] of cases) {
      const result = await run(input, { 0: split, 1: arg });
      assert.equal(result.text, expected);
      assert.deepEqual(result.raw, Buffer.from(expected));
      if (op === 'Unique') {
        const lines = await run([...input].join('\n'), { 0: 'Line feed', 1: false });
        assert.deepEqual(lines.raw, Buffer.from([...expected].join('\n')));
      }
    }
  }
  await select('Shuffle');
  const input = 'A😀𠮷b😁Z';
  for (let i = 0; i < 4; i++) {
    const result = await run(input, { 0: split });
    assert.deepEqual([...result.raw.toString()].sort(), [...input].sort());
  }
  await select('File Tree');
  assert.equal((await run('😁😀😁', { 1: split })).raw.toString(), '😀\n😁');
}

async function runNative(page, input, record) {
  await page.locator('#basics-input').fill(input);
  await page.locator('#basics-run').click();
  await page.locator('#basics-run:enabled').waitFor();
  const status = await page.locator('#basics-status').innerText();
  assert.match(status, /转换完成/);
  const text = await page.locator('#basics-output').inputValue();
  const raw = await download(page, page.locator('#basics-save'));
  const format = await page.locator('#basics-format').inputValue();
  const label = await page.locator('#basics-input').getAttribute('aria-label');
  await record?.('native ' + format, {
    input,
    format,
    label,
    status,
    text,
    hex: raw.toString('hex'),
  });
  assert.deepEqual(raw, Buffer.from(text));
  return text;
}

export async function textCharcode(page, record) {
  const { root, select, run } = tasks(page, record);
  for (const text of ['𠮷', '𠮷A', '🧩', '\u{1ffff}', '\u{20000}', '\u{30000}', '\u{10ffff}']) {
    await select('To Charcode');
    if ((await root.locator('.ct-source').inputValue()) !== 'text')
      await root.locator('.ct-source').selectOption('text');
    const codes = Array.from(text, (ch) => ch.codePointAt(0).toString(2)).join(' ');
    assert.equal((await run(text, { 0: 'Space', 1: 2 })).text, codes);
    await root.locator('.ct-use').click();
    await select('From Charcode');
    const result = await run(null);
    assert.equal(result.text, text);
    assert.deepEqual(result.raw, Buffer.from(text));
  }
  await chooseNativeTask(page, 'native:codepoint');
  await page.locator('#basics-direction').selectOption('decode');
  await page.locator('#basics-base').selectOption('2');
  assert.equal(await runNative(page, '100000101110110111', record), '𠮷');
}

export async function utf8Formats(page, record) {
  const format = page.locator('#basics-format');
  const topic = page.locator('#panel-basics .capability-topic-settings select');
  await search(page, 'UTF-8 字节与文字', 'topic:character-codes');
  await page.locator('#basics-input').waitFor();
  assert.equal(await format.isVisible(), true);
  assert.deepEqual(await format.locator('option').evaluateAll((list) => list.map((n) => n.value)), [
    'hex',
    'binary',
    'decimal',
    'octal',
  ]);
  await page.locator('#basics-direction').selectOption('decode');
  for (const [value, label, input, expected] of [
    ['hex', '十六进制', '65 66', 'ef'],
    ['binary', '二进制', '01000001 01000010', 'AB'],
    ['octal', '八进制', '101 102', 'AB'],
    ['decimal', '十进制', '65 66', 'AB'],
  ]) {
    await format.selectOption(value);
    assert.equal(await page.locator('#basics-output').inputValue(), '');
    assert.ok((await page.locator('#basics-input').getAttribute('aria-label')).includes(label));
    assert.equal(await runNative(page, input, record), expected);
  }
  await topic.selectOption('native:codepoint');
  await page.locator('#basics-base').waitFor();
  assert.equal(await format.isVisible(), false);
  assert.equal(await format.inputValue(), 'codepoint');
  await topic.selectOption('native:utf8');
  await format.waitFor();
  assert.equal(await format.inputValue(), 'decimal');
  assert.equal(await page.locator('#basics-input').inputValue(), '65 66');
  assert.equal(await runNative(page, '65 66', record), 'AB');
  await topic.selectOption('native:ascii');
  await page.locator('#basics-base').waitFor();
  await search(page, '中文编码', 'topic:character-codes');
  await format.waitFor();
  assert.equal(await format.inputValue(), 'decimal');
  await page.locator('#basics-direction').selectOption('encode');
  assert.equal(await runNative(page, 'AB', record), '65 66');
}

export async function textBoundaries(page, record) {
  const { root, select, run } = tasks(page, record);
  await select('Parse colour code');
  const source = root.locator('.ct-source');
  const textInput = root.locator('.ct-input');
  const picker = root.locator('#image-input');
  assert.equal(await source.inputValue(), 'text');
  assert.ok(
    await textInput.evaluate((node) =>
      Boolean(
        node.compareDocumentPosition(document.getElementById('image-input')) &
        Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    ),
  );
  assert.match((await run('#09c')).text, /^Hex:\s+#0099cc/);
  await textInput.fill('');
  await select('Resize Image');
  assert.equal(await source.inputValue(), 'shared');
  const png = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(16, 8);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#f80';
    ctx.fillRect(0, 0, 16, 8);
    return Array.from(new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer()));
  });
  await picker.setInputFiles({ name: 'clue.png', mimeType: 'image/png', buffer: Buffer.from(png) });
  await page.waitForFunction(() =>
    document.getElementById('image-status').textContent.includes('已载入'),
  );
  await select('Parse colour code');
  assert.equal(await source.inputValue(), 'shared');
  await select('Resize Image');
  for (const [index, value] of [
    [0, '8'],
    [1, '4'],
  ])
    await root.locator('.ct-parameters [data-arg="' + index + '"] input').fill(value);
  await root.locator('.ct-run').click();
  await root.locator('.ct-run:enabled').waitFor();
  const size = await root
    .locator('.ct-result-image')
    .evaluate((img) => [img.naturalWidth, img.naturalHeight]);
  const imageBytes = await download(page, root.locator('.ct-download'));
  assert.deepEqual(size, [8, 4]);
  assert.deepEqual([...imageBytes.slice(0, 4)], [137, 80, 78, 71]);
  await record?.('Resize Image', { text: '8 × 4', size, png: imageBytes.length });
  await select('Render Markdown');
  assert.equal(
    (await run('名|数\n---|---\n甲|1\n甲1|2')).text,
    '| 名 | 数 |\n| --- | --- |\n| 甲 | 1 |\n| 甲1 | 2 |',
  );
  const list = await page.evaluate(async () => {
    const { htmlText } = await import('/chef-tools/result-view.js');
    return htmlText('\r\n\t', 'Regular expression', [, , , , , , , , 'List matches']);
  });
  assert.equal(list, '\r\n\t');
  await select('Hamming Distance');
  assert.equal((await run('AB', { 0: '' })).text, '1');
  assert.equal((await run('中文')).text, '3');
  assert.match((await run('A中', {}, true)).status, /字节长度不同/);
  await select('From Charcode');
  assert.equal((await run('0000000000000000001000001', { 0: 'Space', 1: 2 })).text, 'A');
  assert.equal((await run('31323334353637383930', { 1: 16 })).text, '1234567890');
}
