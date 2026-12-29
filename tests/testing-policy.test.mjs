import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { changedFiles, planChecks } from '../scripts/affected-plan.mjs';
import {
  browserSuites,
  integrationBrowserSuites,
  browserFile,
  rules,
} from '../scripts/test-map.mjs';
import { sourceFiles } from '../scripts/module-graph.mjs';

const ids = (plan) => plan.checks.map((row) => row.id);
test('the build-time retry component and its generator select the startup contract', async () => {
  for (const file of [
    'public/ui/startup-retry.js',
    'scripts/ui-style-source.mjs',
    'scripts/build-ui-styles.mjs',
  ]) {
    const selected = ids(await planChecks([file]));
    for (const check of ['browser:startup', 'ui-policy', 'unit:tests/ui-policy.test.mjs'])
      assert(selected.includes(check), file + ' missing ' + check);
  }
});
test('sidebar selects its real regression and never unrelated engines or a full build', async () => {
  const plan = await planChecks(['public\\capabilities\\sidebar.js']);
  assert.deepEqual(plan.unknown, []);
  assert(ids(plan).includes('browser:sidebar-routing'));
  assert(
    !ids(plan).some((id) => /browser:(?:science|reference|coderunner|round-)|^build$/.test(id)),
  );
  assert.equal(new Set(ids(plan)).size, plan.checks.length);
});
test('shared motion selects motion behavior without treating every mount as an engine dependency', async () => {
  const plan = await planChecks(['public/ui/motion.js']);
  assert.deepEqual(
    ids(plan).filter((id) => id.startsWith('browser:')),
    ['browser:ui-motion'],
  );
  assert(plan.checks.every((row) => row.reasons.length));
});
test('metadata-only, pure engine, vendor and documentation changes have distinct owners', async () => {
  const [docs, engine, vendor, metadata] = await Promise.all([
    planChecks(['README.md']),
    planChecks(['public/science/core.js']),
    planChecks(['public/vendor/round3/grid-engine.wasm']),
    planChecks(['public/coderunner/catalog.js']),
  ]);
  assert.deepEqual(ids(docs), ['docs']);
  assert(ids(engine).includes('unit:tests/science.test.mjs'));
  assert(!ids(engine).some((id) => id.startsWith('browser:')));
  assert(ids(vendor).includes('integrity'));
  assert(ids(vendor).includes('browser:round-three'));
  assert(!ids(metadata).includes('browser:coderunner'));
  assert(ids(metadata).includes('unit:tests/capabilities.test.mjs'));
});
test('changed test selects itself; unknown files fail closed; paths cannot leave the repository', async () => {
  const testPlan = await planChecks(['scripts/browser-basics.mjs']);
  assert(ids(testPlan).includes('browser:basics'));
  const textCases = await planChecks(['scripts/browser-chef-text.mjs']);
  assert(ids(textCases).includes('browser:chef-compatibility'));
  const unmapped = ['public/capabilities/native/typo.js', 'public/new-tool.js'];
  const unknown = await planChecks(unmapped);
  assert.deepEqual(unknown.unknown, unmapped);
  await assert.rejects(planChecks(['../private.js']), /inside the repository/);
  assert.equal((await planChecks([])).checks.length, 0);
});
test('拆分后的登记、转换会话和笔记模块仍能选中各自的实际检查', async () => {
  const registry = [
    'registry',
    'registry-model',
    'registry-index',
    'registry-discovery',
    'operation-entries',
    'native-catalog',
    'native-entries',
    'native/codec',
    'native/media',
    'native/other',
    'native/reference',
  ].map((name) => 'public/capabilities/' + name + '.js');
  const conversions = ['public/conversion-session.js', 'public/result-session.js'];
  const notebook = ['page', 'session', 'capture-ui', 'files-ui', 'index-ui'].map(
    (name) => 'public/notebook/' + name + '.js',
  );
  const graphics = ['page', 'session', 'picker-ui', 'sources', 'sources-ui'].map(
    (name) => 'public/graphics/' + name + '.js',
  );
  const cases = [
    [
      registry,
      ['browser:tool-mounts', 'browser:sidebar-routing', 'unit:tests/capabilities.test.mjs'],
    ],
    [
      ['public/app.js', 'public/navigation.js', 'public/site-shell.js', 'public/tool-help.js'],
      ['browser:tool-mounts'],
    ],
    [
      conversions,
      ['unit:tests/result-session.test.mjs', 'browser:basics', 'browser:expansion-result-state'],
    ],
    [
      [
        ...conversions,
        'public/basics/session.js',
        'public/expansion/session.js',
        'public/capabilities/input-session.js',
      ],
      ['browser:retained-results'],
    ],
    [
      notebook,
      ['browser:notebook-continuity', 'browser:save-races', 'unit:tests/notebook.test.mjs'],
    ],
    [
      graphics,
      ['browser:notebook-continuity', 'browser:graphic-contracts', 'unit:tests/graphics.test.mjs'],
    ],
    [
      ['public/graphics/mindmap-svg.js', 'public/graphics/page.css'],
      ['browser:notebook-continuity', 'browser:graphics'],
    ],
    [
      ['common', 'audio-page', 'screen-page', 'text-page', 'text-engine'].map(
        (name) => 'public/fun-tools/' + name + '.js',
      ),
      ['browser:fun-tools', 'browser:fun-tools-advanced', 'browser:retained-results'],
    ],
    [
      ['public/puzzle-codecs/workbench.js', 'public/puzzle-codecs/results.js'],
      ['browser:puzzle-codecs', 'browser:retained-results'],
    ],
    [['scripts/architecture-policy.mjs', 'scripts/audit-architecture.mjs'], ['architecture']],
    ...['tool-mounts', 'retained-results', 'notebook-continuity'].map((suite) => [
      [browserFile(suite)],
      ['browser:' + suite],
    ]),
    ...['result-session', 'notebook'].map((name) => [
      ['tests/' + name + '.test.mjs'],
      ['unit:tests/' + name + '.test.mjs'],
    ]),
  ];
  const plan = await planChecks(cases.flatMap(([files]) => files));
  assert.deepEqual(plan.unknown, []);
  const checks = new Map(plan.checks.map(({ id, reasons }) => [id, reasons]));
  for (const [files, expected] of cases)
    for (const file of files)
      for (const check of expected)
        assert.ok(checks.get(check)?.includes(file), file + ' 缺少 ' + check);
  assert(!checks.has('build'));
  for (const suite of integrationBrowserSuites) assert(!checks.has('browser:' + suite));
});
test('Git discovery includes staged, unstaged, untracked, renamed and deleted paths', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'arg-impact-'));
  const git = (args) =>
    execFileSync('git', ['-c', `safe.directory=${cwd.replaceAll('\\', '/')}`, ...args], {
      cwd,
      encoding: 'utf8',
    });
  try {
    git(['init', '--quiet']);
    git(['config', 'user.email', 'test@example.invalid']);
    git(['config', 'user.name', 'Impact test']);
    for (const file of ['old.js', 'deleted.js', 'edit.js', 'staged.js'])
      await writeFile(join(cwd, file), 'initial\n');
    git(['add', '.']);
    git(['commit', '--quiet', '-m', 'fixture']);
    const base = git(['rev-parse', 'HEAD']).trim();
    git(['mv', 'old.js', 'renamed.js']);
    await rm(join(cwd, 'deleted.js'));
    await writeFile(join(cwd, 'edit.js'), 'unstaged\n');
    await writeFile(join(cwd, 'staged.js'), 'staged\n');
    git(['add', 'staged.js']);
    await writeFile(join(cwd, 'new.js'), 'untracked\n');
    assert.deepEqual(changedFiles({ cwd, base }), [
      'deleted.js',
      'edit.js',
      'new.js',
      'old.js',
      'renamed.js',
      'staged.js',
    ]);
  } finally {
    assert(cwd.startsWith(join(tmpdir(), 'arg-impact-')));
    await rm(cwd, { recursive: true, force: true });
  }
});
test('every registered browser suite exists and full verification uses the same catalogue', async () => {
  const allSuites = [...browserSuites, ...integrationBrowserSuites];
  assert.equal(new Set(allSuites).size, allSuites.length);
  for (const name of allSuites) assert((await readFile(browserFile(name), 'utf8')).length);
  const helpers = new Set([
    'scripts/browser-test-site.mjs',
    'scripts/browser-navigation.mjs',
    'scripts/browser-host.mjs',
    'scripts/browser-help-placement.mjs',
    'scripts/browser-chef-worker.mjs',
    'scripts/browser-chef-text.mjs',
    'scripts/browser-online-smoke.mjs',
  ]);
  const registered = new Set(allSuites.map(browserFile));
  assert.deepEqual(
    (await sourceFiles('scripts')).filter(
      (file) => /^scripts\/browser-/.test(file) && !helpers.has(file) && !registered.has(file),
    ),
    [],
    'Every standalone browser regression must be registered; helpers and the metadata alias are explicit',
  );
  assert.match(await readFile('scripts/verify-all.mjs', 'utf8'), /from ['"]\.\/test-map\.mjs/);
  assert.deepEqual(
    (await sourceFiles('public')).filter((file) => !rules.some(([pattern]) => pattern.test(file))),
    [],
    'Every existing first-party module needs a test owner',
  );
});
test('文件、预热、配方与跨页结果都有离线回归，真实图片服务仅按需运行', async () => {
  const cases = [
    ['file-drop', ['ui/file-drop']],
    ['page-preparation', ['page-preparation', 'prepared-worker']],
    [
      'material-tools',
      ['material-tools/pdf', 'material-tools/sheet-selection', 'file-workbench/folder'],
    ],
    [
      'chef-compatibility',
      [
        'cyberchef-client',
        'cyberchef-worker',
        'cyberchef-operation-corrections',
        'chef-tools/worker-crypto',
        'chef-tools/parameter-model',
        'chef-tools/schema',
      ],
    ],
    [
      'retained-results',
      [
        'tool-preferences',
        'basics/session',
        'round4/grid-cutter',
        'video/commands',
        'chef-tools/task-view',
        'media-workspace/audio',
        'parameter-presets',
      ],
    ],
  ];
  const files = cases.flatMap(([, names]) => names.map((name) => 'public/' + name + '.js'));
  const plan = await planChecks(files);
  assert.deepEqual(plan.unknown, []);
  for (const [suite, names] of cases) {
    const check = plan.checks.find((row) => row.id === 'browser:' + suite);
    for (const name of names)
      assert.ok(check?.reasons.includes('public/' + name + '.js'), suite + ': ' + name);
  }
  assert.ok(integrationBrowserSuites.includes('image-survey'));
  const survey = await planChecks(['scripts/browser-image-survey.mjs']);
  assert.deepEqual(survey.unknown, []);
  assert.ok(ids(survey).includes('browser:image-survey-local'));
  assert.ok(!ids(survey).includes('browser:image-survey'));
  for (const [live, local] of [
    ['coderunner-live', 'coderunner-server'],
    ['forensics-live', 'forensics'],
  ]) {
    const selected = await planChecks(['scripts/browser-' + live + '.mjs']);
    assert.deepEqual(selected.unknown, []);
    assert.ok(ids(selected).includes('browser:' + local));
    assert.ok(!ids(selected).includes('browser:' + live));
  }
});
test('vendor license notices still select integrity; UI lifecycle imports retain motion coverage', async () => {
  const [notice, source, component] = await Promise.all([
    planChecks(['public/vendor/round1/LICENSE.md']),
    planChecks(['public/project-sources.js']),
    planChecks(['public/ui/core.js']),
  ]);
  assert(ids(notice).includes('integrity'));
  assert(ids(source).includes('integrity'));
  assert(ids(component).includes('browser:ui-motion'));
  assert(!ids(component).includes('browser:coderunner'));
});
test('explicit JSON file scopes preserve empty scopes and reject malformed path lists', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'arg-explicit-scope-'));
  try {
    const file = join(cwd, 'scope.json');
    await writeFile(file, '[]');
    const empty = execFileSync(
      process.execPath,
      ['scripts/verify-affected.mjs', '--plan', '--files', '@' + file],
      { encoding: 'utf8' },
    );
    assert.match(empty, /0 changed files; 0 selected checks/);
    await writeFile(file, JSON.stringify(['public/expansion/classical-core.js']));
    const scoped = execFileSync(
      process.execPath,
      ['scripts/verify-affected.mjs', '--plan', '--files', '@' + file],
      { encoding: 'utf8' },
    );
    assert.match(scoped, /1 changed files/);
    assert.match(scoped, /expansion-classical/);
    await writeFile(file, '[42]');
    assert.throws(
      () =>
        execFileSync(
          process.execPath,
          ['scripts/verify-affected.mjs', '--plan', '--files', '@' + file],
          { stdio: 'pipe' },
        ),
      /failed/i,
    );
  } finally {
    assert(cwd.startsWith(join(tmpdir(), 'arg-explicit-scope-')));
    await rm(cwd, { recursive: true, force: true });
  }
});
