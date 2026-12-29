import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { startBrowserTestSite } from './browser-test-site.mjs';

// Run all cases, or select specific IDs, e.g. node scripts/browser-simulation-repairs.mjs S14 S16.
const { chromium } = createRequire(import.meta.url)('playwright');
const checks = new Map();
const evidence = process.env.ARG_SIMULATION_EVIDENCE;
let page, base;
const el = (selector) => page.locator(selector);
const click = (selector) => el(selector).click();
const fill = (selector, value) => el(selector).fill(String(value));
const text = (selector) => el(selector).textContent();
const value = (selector) => el(selector).inputValue();
const select = (selector, option) => el(selector).selectOption(option, { force: true });
const upload = (selector, name, data) =>
  el(selector).setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(data) });
async function download(selector) {
  const [file] = await Promise.all([page.waitForEvent('download'), click(selector)]);
  try {
    return await readFile(await file.path());
  } finally {
    await file.delete();
  }
}
async function nav(hash, selector) {
  await page.goto(base + '/#' + hash, { waitUntil: 'domcontentloaded' });
  await el(selector).waitFor({ state: 'visible' });
}
const ready = (selector) =>
  page.waitForFunction((s) => !document.querySelector(s).disabled, selector);
const message = (selector, expected) =>
  page.waitForFunction(
    ([s, match]) => document.querySelector(s).textContent.includes(match),
    [selector, expected],
  );
async function shot(name, selector) {
  if (!evidence) return;
  if (selector) await el(selector).scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(evidence, name + '.png') });
}
async function openMachine(name, data) {
  await upload('#turing-file', name, data);
  await page.waitForFunction(
    () =>
      !document.querySelector('#turing-file').value &&
      document.querySelector('#turing-status').textContent.includes('配置已打开'),
  );
}
async function runMachine() {
  await click('#turing-compile');
  await ready('#turing-compile');
  assert.equal(await el('#turing-run').isEnabled(), true, await text('#turing-status'));
  await click('#turing-run');
  await message('#turing-status', '已停机');
}
checks.set('S14', async () => {
  await nav('turing', '#turing-compile');
  const rules = "blank: '_'\nstart state: a\ntable:\n  a:\n    'x': {R: done}\n  done:";
  for (const [input, head] of [
    ['old', 4],
    ['xx', 1],
  ]) {
    await fill('#turing-input', input);
    await fill('#turing-head', head);
    await openMachine('only.yaml', rules);
    assert.equal(await value('#turing-input'), input);
    assert.equal(await value('#turing-head'), String(head));
    assert.equal(await value('#turing-rules'), rules);
    assert.equal(await el('#turing-save-output').isDisabled(), true);
  }
  await runMachine();
  assert.equal(await text('#turing-position'), '2');
  return {
    rules,
    input: await value('#turing-input'),
    initialHead: await value('#turing-head'),
    endHead: await text('#turing-position'),
  };
});
checks.set('S15', async () => {
  await nav('turing', '#turing-compile');
  const flow = "{blank: '_', start state: a, table: {a: {x: R}}}";
  await fill('#turing-input', 'x');
  await fill('#turing-rules', flow);
  await runMachine();
  const steps = await text('#turing-steps');
  assert.equal(steps, '1');
  for (const filename of ['state.yaml', 'state.YML', 'state.txt']) {
    await openMachine(filename, flow);
    await runMachine();
    assert.equal(await text('#turing-steps'), steps);
    assert.equal(await text('#turing-position'), '1');
  }
  await upload('#turing-file', 'bad.json', flow);
  await message('#turing-status', 'JSON 配置无效');
  assert.equal(await value('#turing-input'), 'x');
  await openMachine('second.yaml', '{blank: " ", start state: q, table: {q: {a: S}}}');
  await click('#turing-compile');
  await message('#turing-status', '已停机');
  assert.equal(await text('#turing-state'), 'q');
  return { flow, steps, second: await text('#turing-status') };
});
checks.set('S16', async () => {
  await nav('turing', '#turing-compile');
  const rules =
    'blank: \'_\'\nstart state: write\ntable:\n  write:\n    \'x\': {write: "\\r", S: check}\n  check:\n    "\\r": {S: done}\n  done:';
  await fill('#turing-input', 'axb');
  await fill('#turing-head', 1);
  await fill('#turing-rules', rules);
  await runMachine();
  assert.equal(await text('#turing-steps'), '2');
  const hex = (await download('#turing-save-output')).toString('hex');
  assert.equal(hex, '610d62');
  await page.evaluate(() => {
    window.originalClipboardWrite = navigator.clipboard.writeText;
    navigator.clipboard.writeText = async (t) => {
      window.copiedTape = t;
    };
  });
  await click('#turing-copy');
  assert.equal(
    await page.evaluate(() => {
      navigator.clipboard.writeText = window.originalClipboardWrite;
      return window.copiedTape;
    }),
    'a\rb',
  );
  await shot('S16', '#turing-tape');
  const config = {
    format: 'mist-turing',
    version: 1,
    rules: rules.replace('start state: write', 'start state: check'),
    input: 'a\rb',
    head: 1,
  };
  await openMachine('containsCR.json', JSON.stringify(config));
  const exported = JSON.parse((await download('#turing-export')).toString());
  assert.deepEqual(exported, config);
  await runMachine();
  assert.equal(await text('#turing-steps'), '1');
  assert.equal(await text('#turing-state'), 'done');
  await openMachine('rule.yml', config.rules);
  await fill('#turing-head', 2);
  assert.equal(JSON.parse((await download('#turing-export')).toString()).input, config.input);
  await fill('#turing-input', 'changed');
  await fill('#turing-input', 'a\nb');
  assert.equal(JSON.parse((await download('#turing-export')).toString()).input, 'a\nb');
  return { hex, exported };
});
checks.set('S17', async () => {
  await nav('life', '#life-load');
  await fill('#life-rle', 'x = 3, y = 3, rule = B3/S23\nbo$2bo$3o!');
  await click('#life-load');
  await fill('#life-speed', 31);
  await click('#life-play');
  const invalid = await text('#life-status');
  assert.match(invalid, /1 至 30/);
  assert.match(await text('#life-info'), /第 0 代/);
  await fill('#life-speed', 4);
  await click('#life-play');
  await message('#life-info', '第 2 代');
  assert.equal(await text('#life-play'), '暂停');
  assert.equal(await text('#life-status'), '');
  assert.equal(await el('#life-status.error').count(), 0);
  await shot('S17', '#life-play');
  await click('#life-play');
  const info = await text('#life-info');
  await fill('#life-size', 129);
  await click('#life-resize');
  assert.match(await text('#life-status'), /16 至 128/);
  await fill('#life-size', 64);
  await click('#life-resize');
  assert.equal(await text('#life-status'), '');
  return { invalid, info, status: await text('#life-status') };
});

checks.set('S08', async () => {
  await nav('chess', '#chess-load');
  const initial = await value('#chess-fen');
  const load = async (data, format = 'fen') => {
    await select('#chess-format', format);
    await fill('#chess-input', data);
    await click('#chess-load');
    return text('#chess-status');
  };
  const move = async (from, to) => {
    await click('[data-square="' + from + '"]');
    await click('[data-square="' + to + '"]');
    assert.match(await text('#chess-status'), /已走棋/);
  };
  const errors = [];
  for (const [fen, reason] of [
    ['8/8/8/8/8/8/4k3/4K3 w - - 0 1', /王/],
    ['4k3/8/8/8/8/8/8/4K3 w K - 0 1', /易位/],
    ['4k3/8/8/2P5/8/8/8/4K3 w - d6 0 23', /过路兵/],
    ['4k3/8/8/8/8/8/4R3/4K3 w - - 0 1', /王/],
    ['4k3/8/8/8/8/8/8/3K3R w K - 0 1', /易位/],
    ['4k3/8/8/8/2pP4/8/3N4/4K3 b - d3 0 2', /过路兵/],
  ]) {
    for (const format of ['fen', 'pgn']) {
      const input = format === 'fen' ? fen : '[SetUp "1"]\n[FEN "' + fen + '"]\n\n*';
      const error = await load(input, format);
      assert.match(error, reason);
      errors.push({ format, fen, error });
      assert.equal(await value('#chess-fen'), initial);
      assert.equal(await el('#chess-save').isDisabled(), true);
      assert.equal(await el('#chess-board').evaluate((board) => board.inert), true);
      if (errors.length === 1) await shot('S08', '#chess-status');
      await click('#chess-resume');
      assert.equal((await download('#chess-save')).toString(), initial);
    }
  }
  for (const fen of [
    '4k3/8/8/3p4/8/8/8/4K3 w - d6 0 23',
    '4k3/8/8/8/8/8/4r3/4K3 w - - 0 1',
    '4k3/8/8/2Pp4/8/8/8/4K3 w - d6 0 23',
  ])
    assert.match(await load(fen), /已载入/);
  await move('c5', 'd6');
  const ep = (await download('#chess-save')).toString();
  assert.match(ep, /^4k3\/8\/3P4\/8\//);
  const pgn = (await download('#chess-pgn')).toString();
  assert.match(await load(pgn, 'pgn'), /已载入 1 半回合/);
  await click('#chess-last');
  assert.equal(await value('#chess-fen'), ep);
  assert.match(await load('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1'), /已载入/);
  await move('e1', 'g1');
  await move('e8', 'c8');
  const castled = await value('#chess-fen');
  assert.match(castled, /^2kr3r\/8\/8\/8\/8\/8\/8\/R4RK1/);
  assert.match(await load('4k3/1P6/8/8/8/8/8/3K4 w - - 0 29'), /已载入/);
  await select('#chess-promotion', 'n');
  await move('b7', 'b8');
  const promotion = (await download('#chess-save')).toString();
  assert.match(promotion, /^1N2k3/);
  assert.match(await load(promotion), /已载入/);
  return { errors, ep, castled, promotion };
});
async function loadGo(sgf) {
  await fill('#go-input', sgf);
  await click('#go-load');
  await ready('#go-load');
  assert.match(await text('#go-status'), /已载入/);
}
checks.set('S10', async () => {
  await nav('go', '#go-load');
  await loadGo('(;FF[4]GM[1]SZ[9];AB[cc][gg];W[cg])');
  await click('#go-next');
  const setup = await text('#go-position');
  assert.match(setup, /白方行棋/);
  assert.deepEqual(await el('#go-branch option').allTextContents(), [
    '选择下一节点／分支',
    '白 C3',
  ]);
  await shot('S10', '#go-position');
  await click('#go-next');
  assert.equal(await el('#go-board [data-point="C3"]').getAttribute('data-color'), '2');
  await loadGo('(;FF[4]GM[1]SZ[9]AB[cc][gg];W[cg])');
  const root = await text('#go-position');
  assert.equal(setup, root);
  await loadGo('(;SZ[9];B[af];W[ab];AE[af];C[提示];W[cg])');
  for (let n = 0; n < 3; n++) await click('#go-next');
  assert.match(await text('#go-position'), /白方行棋/);
  await loadGo('(;SZ[9];AB[cc]PL[B];W[cg])');
  await click('#go-next');
  assert.match(await text('#go-position'), /黑方行棋/);
  await loadGo('(;SZ[9];AB[cc](;C[白先];W[cg])(;C[黑先];B[ea]))');
  await click('#go-next');
  const mixed = await text('#go-position');
  assert.match(mixed, /行棋方因分支而异/);
  await click('#go-next');
  assert.match(await text('#go-position'), /白方行棋/);
  return { setup, root, mixed };
});
checks.set('S11', async () => {
  await nav('go', '#go-load');
  const multi =
    '(;GM[1]FF[4]CA[UTF-8]SZ[5]GN[角上]AB[ba]AW[aa]C[前\\]后];B[ab]C[提1]TR[ca]LB[cc:甲](;W[];B[bb])(;W[cc]C[分支]))\r\n(;SZ[9]GN[第二局]AB[ab:bb]AW[aa]PL[W];W[dc])';
  const original = Buffer.from('\uFEFF' + multi);
  await upload('#go-file', 'collection.sgf', original);
  await message('#go-status', '已载入 2 局棋谱');
  const raw = await download('#go-save');
  assert.deepEqual(raw, original);
  await click('#go-load');
  await ready('#go-load');
  const again = await download('#go-save');
  assert.deepEqual(again, original);
  await select('#go-game', '1');
  assert.deepEqual(await download('#go-save'), original);
  await loadGo('(;SZ[9]GN[编辑后];W[dc])');
  await loadGo(multi.replaceAll('\r\n', '\n'));
  const edited = await download('#go-save');
  assert.equal(edited.toString(), multi.replaceAll('\r\n', '\n'));
  return {
    source: original.toString('hex'),
    raw: raw.toString('hex'),
    again: again.toString('hex'),
    edited: edited.toString(),
  };
});
checks.set('S09', async () => {
  await nav('paper', '#paper-solve');
  const topic = '#panel-paper select:has(option[value="native:paper"])';
  const akari = {
    version: 1,
    type: 'akari',
    rows: 2,
    cols: 2,
    cells: [
      [2, null],
      [null, -1],
    ],
  };
  const check = async (type) => {
    const id = type === 'sudoku' ? 'native:paper' : 'native:paper-' + type;
    const hash = new URL(page.url()).hash;
    const query = new URLSearchParams(hash.split('?')[1]);
    assert.equal(query.get('task'), 'topic:paper-puzzles');
    assert.equal(query.get('view'), id);
    assert.equal(await value('#paper-type'), type);
    assert.equal(await value(topic), id);
    return hash;
  };
  const open = async (data) => {
    await upload('#paper-file', 'case.json', JSON.stringify(data));
    await page.waitForFunction(
      (type) =>
        document.querySelector('#paper-type').value === type &&
        document.querySelector('#paper-io-status').textContent.includes('已打开'),
      data.type,
    );
    return check(data.type);
  };
  await click('#panel-paper summary:has-text("文本录题")');
  await click('.paper-cell[data-row="0"][data-col="0"]');
  await page.keyboard.press('1');
  const sudoku = JSON.parse((await download('#paper-export')).toString());
  assert.equal(sudoku.cells[0][0], 1);
  const route = await open(akari);
  assert.match(await el('#panel-paper button[role="combobox"]').first().textContent(), /照明/);
  await click('#paper-solve');
  await ready('#paper-solve');
  const output = (await download('#paper-save-result')).toString();
  assert.equal(output, '2 ●\n● #');
  assert.match((await download('#paper-svg')).toString(), /<title>照明求解结果<\/title>/);
  await shot('S09', '#paper-board');
  await nav('life', '#life-step');
  await nav('paper', '#paper-solve');
  await page.waitForFunction(() => document.querySelector('#paper-type').value === 'akari');
  assert.equal(await check('akari'), route);
  assert.deepEqual(JSON.parse((await download('#paper-export')).toString()), akari);
  await click('#paper-undo');
  assert.equal(await value('#paper-rows'), '5');
  await click('#paper-redo');
  assert.deepEqual(JSON.parse((await download('#paper-export')).toString()), akari);
  await select(topic, 'native:paper');
  await page.waitForFunction(() => document.querySelector('#paper-type').value === 'sudoku');
  await check('sudoku');
  assert.deepEqual(JSON.parse((await download('#paper-export')).toString()), sudoku);
  await click('#paper-undo');
  assert.equal(JSON.parse((await download('#paper-export')).toString()).cells[0][0], null);
  await upload('#paper-file', 'bad.json', JSON.stringify({ ...akari, type: ['akari'] }));
  await message('#paper-io-status', '无法读取');
  await check('sudoku');
  for (const type of ['nurikabe', 'slitherlink']) {
    await open({
      ...akari,
      type,
      cells: [
        [1, null],
        [null, null],
      ],
    });
  }
  await open(sudoku);
  return { route, output, final: await value('#paper-type') };
});
async function cube(algorithm) {
  await nav('cube', '#cube-apply');
  await message('#cubing-status', '当前状态已载入');
  await select('#cubing-view', '2D');
  await el('twisty-player[data-view="2D"]').waitFor();
  await fill('#cubing-alg', algorithm);
  await click('#cube-apply');
  await message('#cubing-status', '当前状态已载入');
}
const cubeRecord = async () => JSON.parse((await download('#cube-save')).toString());
const cubeState = async () => ({
  puzzle: await value('#cubing-puzzle'),
  view: await value('#cubing-view'),
  setup: await value('#cubing-setup'),
  algorithm: await value('#cubing-alg'),
  actual: await el('twisty-player').getAttribute('data-puzzle'),
  displayed: await el('twisty-player').evaluate(async (p) =>
    (await p.experimentalModel.setupAlg.get()).alg.toString(),
  ),
  step: await text('#cube-position'),
  observation: JSON.parse(await value('#cubing-output')),
  canRecord: await el('#cubing-native-result-notebook').isEnabled(),
  prev: await el('#cube-prev').isEnabled(),
  next: await el('#cube-next').isEnabled(),
});
checks.set('S12', async () => {
  await cube('F U2');
  await click('#cube-next');
  await message('#cube-position', '1 / 2');
  const original = await cubeState();
  assert.equal(original.displayed, 'F');
  const valid = {
    format: 'mist-cube-observation',
    version: 1,
    puzzle: '2x2x2',
    view: '2D',
    setup: '',
    algorithm: 'R U',
    position: 1,
  };
  const failures = [];
  for (const changes of [
    { algorithm: 'BADMOVE' },
    { algorithm: 'R BADMOVE', setup: 'U' },
    { puzzle: ['2x2x2'] },
    { position: 3 },
    { position: -1 },
  ]) {
    await upload('#cubing-import', 'record.json', JSON.stringify({ ...valid, ...changes }));
    await el('#cubing-status.error').waitFor();
    failures.push(await text('#cubing-status'));
    assert.deepEqual(await cubeState(), original);
    assert.deepEqual(await cubeRecord(), original.observation);
    if (failures.length === 1) await shot('S12', '#cubing-status');
  }
  await upload('#cubing-import', 'record.json', JSON.stringify(valid));
  await message('#cubing-status', '当前状态已载入');
  const imported = await cubeState();
  assert.equal(imported.puzzle, valid.puzzle);
  assert.equal(imported.actual, valid.puzzle);
  assert.equal(imported.algorithm, valid.algorithm);
  assert.equal(imported.displayed, 'R');
  assert.equal(imported.observation.position, 1);
  return { original, failures, imported };
});
checks.set('S13', async () => {
  await cube('R U F D');
  await click('#cube-play');
  await message('#cube-position', '1 / 4');
  await click('#cube-stop');
  const stopped = await cubeRecord();
  assert.equal(stopped.position, 1);
  assert.equal(stopped.algorithm, 'R U F D');
  assert.equal(await el('#cubing-native-result-notebook').isEnabled(), true);
  assert.equal((await cubeState()).displayed, 'R');
  await fill('#cubing-move', 'B');
  await click('#cubing-append');
  await message('#cube-position', '2 / 2');
  const branch = await cubeRecord();
  assert.equal(branch.algorithm, 'R B');
  assert.equal((await cubeState()).displayed, 'R B');
  await shot('S13', '#cubing-status');
  await click('#cube-prev');
  await message('#cube-position', '1 / 2');
  const retained = await cubeState();
  // Start and stop in the same browser task, before the Worker can respond.
  await page.evaluate(() => {
    document.querySelector('#cube-play').click();
    document.querySelector('#cube-stop').click();
  });
  assert.deepEqual(await cubeState(), retained);
  assert.deepEqual(await cubeRecord(), retained.observation);
  await fill('#cubing-move', 'U B');
  await click('#cubing-append');
  await message('#cubing-status', '原公式已保留');
  assert.deepEqual(await cubeState(), retained);
  await fill('#cubing-alg', 'F');
  await click('#cube-stop');
  assert.equal(await value('#cubing-output'), '');
  assert.equal(await el('#cubing-native-result-notebook').isDisabled(), true);
  return { stopped, branch, retained };
});
async function language(id) {
  if ((await value('#code-language')) === id) return;
  const topic = '#panel-code select:has(option[value="native:code"])';
  await select(topic, id === 'brainfuck' ? 'native:code' : 'native:code-' + id);
  await page.waitForFunction(
    (target) => document.querySelector('#code-language').value === target,
    id,
  );
}
async function runCode(id, code, expected, input = '', errorPattern) {
  await language(id);
  await fill('#code-source', code);
  if (id !== 'sql') await fill('#code-input', input);
  await click('#code-run');
  await page.waitForFunction(() => !document.querySelector('#code-run').disabled, null, {
    timeout: 70000,
  });
  const status = await text('#code-status');
  const error = await text('#code-error');
  if (errorPattern) {
    assert.match(status, /失败/);
    assert.match(error, errorPattern);
  } else assert.match(status, /运行完成/, error);
  assert.equal(await value('#code-output'), expected);
  const downloaded = await download('#code-save-output');
  assert.deepEqual(downloaded, Buffer.from(expected));
  return { code, status, output: downloaded.toString(), error };
}
checks.set('S03', async () => {
  await nav('code', '#code-run');
  const values = ['-9223372036854775808', '9007199254740993', '9223372036854775807'];
  const exact = values.map((v) => [v, v, 'integer']);
  const query = 'SELECT id, CAST(id AS TEXT), typeof(id) FROM exact ORDER BY id;';
  const rows = exact.map((row) => JSON.stringify(row) + '\n').join('');
  const simple = await runCode(
    'sql',
    'SELECT 9007199254740993, CAST(9007199254740993 AS TEXT), 42;',
    '["9007199254740993","9007199254740993",42]\n',
  );
  const inserted = await runCode(
    'sql',
    'CREATE TABLE exact(id INTEGER); INSERT INTO exact VALUES(9007199254740993), (9223372036854775807), (-9223372036854775808); ' +
      query,
    rows,
  );
  const table = () =>
    el('#code-sql-results tbody tr').evaluateAll((list) =>
      list.map((row) => [...row.cells].map((cell) => cell.textContent)),
    );
  assert.deepEqual(await table(), exact);
  await shot('S03', '#code-sql-results');
  const db = await download('#code-db-save');
  assert.equal(db.subarray(0, 16).toString(), 'SQLite format 3\0');
  await upload('#code-db-file', 'exact.sqlite', db);
  await message('#code-status', '数据库已载入');
  const reread = await runCode('sql', query, rows);
  assert.deepEqual(await table(), exact);
  return { simple, inserted, reread, table: await table(), bytes: db.length };
});
checks.set('S04', async () => {
  await nav('code', '#code-run');
  const one = await runCode('python', "print('完成',end='')", '完成');
  const tail = await runCode('python', "print('保留')\nprint('丢失',end='')", '保留\n丢失');
  const control = await runCode(
    'python',
    "print('保留')\nprint('丢失',end='',flush=True)",
    '保留\n丢失',
  );
  const failure = await runCode(
    'python',
    "import sys\nprint('末尾🌊',end='')\nprint('诊断',end='',file=sys.stderr)\nraise ValueError('原异常')",
    '末尾🌊',
    '',
    /ValueError: 原异常/,
  );
  assert.match(failure.error, /诊断/);
  return { one, tail, control, failure };
});
checks.set('S05', async () => {
  await nav('code', '#code-run');
  const big = await runCode(
    'javascript',
    'console.log(9007199254740993n + 2n)',
    '9007199254740995n\n',
  );
  const special = await runCode(
    'javascript',
    'console.log(undefined,null,NaN,Infinity,-Infinity,-0)',
    'undefined null NaN Infinity -Infinity -0\n',
  );
  const circular = await runCode(
    'javascript',
    'let v={n:3n}, o={a:v,b:v};o.self=o;console.log(o);print("继续")',
    '{"a":{"n":"3n"},"b":{"n":"3n"},"self":"[Circular]"}\n继续\n',
  );
  const fallback = await runCode(
    'javascript',
    'console.log({get x(){throw Error("不能读")}});Promise.resolve(42).then(print);',
    '[无法显示的值]\n42\n',
  );
  return { big, special, circular, fallback };
});
checks.set('S06', async () => {
  await nav('code', '#code-run');
  const js = await runCode(
    'javascript',
    "print('a\\u0000b');print(stdin.length,stdin.charCodeAt(2));print(readline())",
    'a\0b\n3 66\nA\0B\n',
    'A\0B',
  );
  const lua = await runCode('lua', "io.write('a\\0b')", 'a\0b');
  const ext = await runCode(
    'lua',
    "print(io.read(), 'a%00\\0%25b')",
    '甲\0乙\ta%00\0%25b\n',
    '甲\0乙\n',
  );
  const sql = await runCode(
    'sql',
    "SELECT 'A'||char(0)||'B',hex('A'||char(0)||'B'),CAST('A'||char(0)||'B' AS BLOB), '中'||char(0)||'雪';",
    '["A\\u0000B","410042","0x410042","中\\u0000雪"]\n',
  );
  const cells = await el('#code-sql-results td').allTextContents();
  assert.deepEqual(cells, ['A\0B', '410042', '0x410042', '中\0雪']);
  return { js, lua, ext, sql, cells };
});
checks.set('S07', async () => {
  await nav('code', '#code-run');
  const tests = [];
  for (const [id, code, output, steps] of [
    ['malbolge', 'DP', '', 2],
    ['malbolge', 'DCO', '', 3],
    ['whitespace', '   \t   \t  \n\t\n  \n\n\n', 'D', 3],
    ['whitespace', '   \t   \t \t\n\t\n  \n\n\n', 'E', 3],
  ]) {
    await language(id);
    await fill('#code-source', code);
    await click('#code-step');
    await ready('#code-step');
    assert.match(await text('#code-status'), /暂停/);
    const next = await text('#code-next');
    const state = await text('#code-state');
    if (id === 'whitespace') {
      assert.match(next, /下一条指令：第 2 行，第 1 列/);
      assert.ok(state.includes(String(output.codePointAt(0))));
    } else {
      assert.match(next, /下一条指令：内存地址 1（寄存器 C）/);
      assert.match(state, /0 \/ 1 \/ 1/);
    }
    if (code === 'DP' || output === 'E') await shot('S07-' + id, '#code-next');
    await click('#code-run');
    await ready('#code-run');
    assert.match(await text('#code-status'), /运行完成/);
    assert.equal(await value('#code-output'), output);
    assert.ok((await text('#code-result-meta')).startsWith(steps + ' 步'));
    const done = await text('#code-next');
    assert.equal(done, '执行结束。');
    tests.push({ id, code, state, next, output, steps, done });
  }
  return tests;
});
async function solveGrid(rows, columns, rules) {
  const id = '#hunt-constraints-';
  await fill(id + 'rows', rows);
  await fill(id + 'columns', columns);
  await fill(id + 'input', rules);
  await fill(id + 'max-solutions', 20);
  await click(id + 'run');
  await ready(id + 'run');
  const save = await el(id + 'save').isEnabled();
  const result = save ? JSON.parse((await download(id + 'save')).toString()) : null;
  return {
    rows,
    columns,
    rules,
    save,
    result,
    summary: await value(id + 'output'),
    grid: await el(id + 'grid tbody tr').allTextContents(),
    status: (await el('#panel-hunt-constraints [role=status]').allTextContents()).join(' ').trim(),
  };
}

checks.set('S01', async () => {
  await nav('hunt-constraints', '#hunt-constraints-run');
  const tests = [];
  for (const [rows, columns, region, black] of [
    [2, 2, '第2行', [3, 4]],
    [3, 2, '第3行', [5, 6]],
    [2, 2, '第2列', [2, 4]],
  ]) {
    const expected = Array.from({ length: rows * columns }, (_, i) =>
      black.includes(i + 1) ? 'black' : 'white',
    );
    for (const clause of [
      region + '是黑格',
      '第[' + black.join(',') + ']格是黑格',
      black.map((cell) => '第' + cell + '格是黑格').join('\n'),
    ]) {
      const test = await solveGrid(
        rows,
        columns,
        '每一格是黑格或白格\n' + clause + '\n没填的格子默认是"第<格子序号>格是白格"',
      );
      assert.equal(test.save, true, test.status);
      const { result, grid, summary } = test;
      assert.equal(result.complete, true);
      assert.equal(result.solutionCount, 1);
      assert.equal(result.status, 'unique');
      assert.deepEqual(
        result.solutions.map(({ cells }) => cells),
        [expected],
      );
      assert.deepEqual(result.first.cells, expected);
      assert.deepEqual(result.common, expected);
      assert.deepEqual(
        grid,
        Array.from({ length: rows }, (_, i) =>
          expected
            .slice(i * columns, (i + 1) * columns)
            .map((v) => (v === 'white' ? '□' : '■'))
            .join(''),
        ),
      );
      assert.match(summary, /唯一解/);
      if (!tests.length) await shot('S01', '#hunt-constraints-input');
      tests.push(test);
    }
  }
  return tests;
});

checks.set('S02', async () => {
  await nav('hunt-constraints', '#hunt-constraints-run');
  const prefix = '每一格是从1到2的数字\n',
    tests = [];
  for (const [clause, expected] of [
    ['第1格是1\n第2格是2', [[1, 2]]],
    ['第1格是1；第1格是2', /第 2 行.*分号/],
    ['第1格是1\n第1格是2', []],
    ['每一行的和是2.5', /第 2 行.*整数/],
    ['每一行的和是2', [[1, 1]]],
    ['第1格小于1.5', /第 2 行.*整数/],
    ['\n第1列大于', /第 3 行.*缺少/],
    ['第1列的和是', /第 2 行.*缺少/],
    ['每一行互不相同', /第 1 行.*取值范围/],
  ]) {
    const test = await solveGrid(1, 2, clause === '每一行互不相同' ? clause : prefix + clause);
    if (expected instanceof RegExp) {
      assert.equal(test.save, false);
      assert.equal(test.result, null);
      assert.equal(test.summary, '');
      assert.deepEqual(test.grid, []);
      assert.match(test.status, expected);
      assert.doesNotMatch(test.status, /Cannot read|TypeError|已完成枚举/);
      if (clause.endsWith('2.5')) await shot('S02', '#hunt-constraints-input');
    } else {
      assert.equal(test.save, true, test.status);
      assert.equal(test.result.complete, true);
      assert.equal(test.result.solutionCount, expected.length);
      assert.deepEqual(
        test.result.solutions.map(({ cells }) => cells),
        expected,
      );
      assert.match(test.summary, /已完成枚举/);
    }
    tests.push(test);
  }
  return tests;
});
// Regression runner
const selected = process.argv.slice(2);
const ids = selected.length ? selected : [...checks.keys()].sort();
for (const id of ids) assert.ok(checks.has(id), '未知用例 ' + id);
if (evidence) await mkdir(evidence, { recursive: true });
const site = await startBrowserTestSite();
base = site.base;
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: [
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-sync',
      '--enable-unsafe-swiftshader',
    ],
  });
  for (const id of ids) {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 965 },
      acceptDownloads: true,
      serviceWorkers: 'block',
      locale: 'zh-CN',
    });
    const errors = [];
    await context.route('**/*', (route) => {
      const url = route.request().url();
      if (url.startsWith(base + '/') || /^(data|blob):/.test(url)) return route.continue();
      errors.push(url);
      return route.abort();
    });
    page = await context.newPage();
    page.setDefaultTimeout(30000);
    page.on('pageerror', (error) => errors.push(error.message));
    try {
      const result = await checks.get(id)();
      assert.deepEqual(errors, []);
      if (evidence)
        await writeFile(
          join(evidence, id + '.json'),
          JSON.stringify({ id, result, errors, browser: browser.version() }, null, 2),
        );
      console.log(id, 'PASS', JSON.stringify(result).slice(0, 400));
    } catch (error) {
      console.error(id, error, errors);
      await shot(id + '-failure').catch(() => {});
      process.exitCode = 1;
    } finally {
      await context.close();
    }
  }
} finally {
  await browser?.close();
  await site.close();
}
