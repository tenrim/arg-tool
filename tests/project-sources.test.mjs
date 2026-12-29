import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { EXPANSION_TASKS } from '../public/expansion/catalog.js';
import {
  TASK_PROJECT_SOURCES,
  OPERATION_PROJECT_SOURCES,
  NOTEBOOK_PROJECT_SOURCES,
} from '../public/project-source-contracts.js';
import { projectLicense } from '../public/project-licenses.js';
import { LANGUAGES } from '../public/coderunner/catalog.js';

test('Multibase 规范、Emoji 字表与 Noita 符文分别指向自己的授权依据', async () => {
  const refs = TASK_PROJECT_SOURCES['native:multibase'].urls;
  assert.deepEqual(refs, [
    'https://github.com/multiformats/multibase',
    'https://github.com/multiformats/js-multiformats',
  ]);
  const [spec, emoji] = refs.map(projectLicense);
  assert.match(spec.license, /CC BY-SA 3\.0.*MIT/);
  assert.equal(emoji.license, 'Apache-2.0');
  const notice = (owner, name) => {
    const path = 'licenses/puzzle-codecs/' + name + '.txt';
    assert.ok(owner.notices.includes(path), path);
    return readFile(resolve('public', path), 'utf8');
  };
  assert.match(await notice(spec, 'multibase'), /multiformats\/multibase/);
  assert.match(await notice(spec, 'CC-BY-SA-3.0'), /Attribution-ShareAlike 3\.0/i);
  assert.match(await notice(emoji, 'Apache-2.0'), /Apache License\s+Version 2\.0/);
  assert.ok(!emoji.notices.some((path) => path.endsWith('ecoji.txt')));
  const runes = projectLicense(TASK_PROJECT_SOURCES['native:noita-runes'].urls[0]);
  assert.ok((await notice(runes, 'runes')).includes('https://creativecommons.org/licenses/by/'));
});
test('each code task declares only its actual language engine', () => {
  for (const language of Object.keys(LANGUAGES)) {
    const id = language === 'brainfuck' ? 'native:code' : 'native:code-' + language,
      spec = TASK_PROJECT_SOURCES[id];
    assert.ok(spec, 'Missing code task sources: ' + id);
    assert.equal(spec.panel, 'code');
    const dependencies = { typescript: 2, kotlin: 2, scala: 2, powershell: 2 };
    assert.equal(
      spec.urls.length,
      dependencies[language] || 1,
      'Only the actual compiler and required runtime belong in the task footer',
    );
    assert.ok(spec.roles[spec.urls[0]], 'The role names actual language use');
  }
  assert.deepEqual(TASK_PROJECT_SOURCES['native:code-python'].urls, [
    'https://github.com/pyodide/pyodide',
  ]);
  assert.deepEqual(TASK_PROJECT_SOURCES['native:code-sql'].urls, [
    'https://github.com/sql-js/sql.js',
  ]);
});

test('every expansion task declares actual sources or explicit original ownership', () => {
  for (const task of EXPANSION_TASKS) {
    const spec = TASK_PROJECT_SOURCES['native:' + task.id];
    assert.ok(spec, 'Missing source declaration for ' + task.id);
    assert.equal(spec.panel, task.panel);
    assert.ok(Object.isFrozen(spec) && Object.isFrozen(spec.urls));
    if (
      task.id.startsWith('classical-') ||
      ['integer-codecs', 'color-codes', 'nato', 'gs8'].includes(task.id)
    )
      assert.deepEqual(spec.urls, [], 'original algorithms must not invent dependencies');
    else assert.ok(spec.urls.length, 'an integrated engine/data task requires sources');
  }
  assert.deepEqual(TASK_PROJECT_SOURCES['native:element-spelling'].urls, [
    'https://github.com/Bowserinator/Periodic-Table-JSON',
  ]);
  assert.equal(
    TASK_PROJECT_SOURCES['native:element-words'].urls.length,
    2,
    'word filtering also owns its dictionary source',
  );
  assert.deepEqual(TASK_PROJECT_SOURCES['native:words-chinese'].urls, [
    'https://github.com/philippica/ChinesePuzzleTool',
  ]);
  assert.equal(
    TASK_PROJECT_SOURCES['native:words-code'].urls.length,
    2,
    'code search owns the isolated VM and dictionary',
  );
  for (const id of [
    'gaussian',
    'quadratic',
    'discreteLog',
    'quadraticMod',
    'squares',
    'cubes',
    'twoSquaresPower',
    'continuedFraction',
    'polynomial',
  ])
    assert.equal(
      TASK_PROJECT_SOURCES['native:number-' + id],
      undefined,
      'retired calculators do not retain active task sources',
    );
});

test('retired SIMBAD and VizieR queries have no current source registration', () => {
  for (const [id, url] of [
    ['simbad', 'https://simbad.cds.unistra.fr/simbad/'],
    ['vizier', 'https://vizier.cds.unistra.fr/'],
  ]) {
    assert.equal(TASK_PROJECT_SOURCES['native:' + id], undefined);
    assert.equal(projectLicense(url), undefined);
  }
  for (const id of ['cod', 'pubchem']) assert.ok(TASK_PROJECT_SOURCES['native:' + id]);
});

test('all declared projects have precise licenses and real bundled notices', async () => {
  assert.equal(NOTEBOOK_PROJECT_SOURCES.length, 13);
  const groups = [
    ...Object.values(TASK_PROJECT_SOURCES).map((spec) => spec.urls),
    ...Object.values(OPERATION_PROJECT_SOURCES).map((spec) => spec.urls),
    NOTEBOOK_PROJECT_SOURCES,
  ];
  for (const urls of groups) {
    assert.equal(new Set(urls).size, urls.length, 'source declarations are unique');
    for (const url of urls) {
      const project = projectLicense(url);
      assert.ok(project, 'Unregistered source ' + url);
      assert.ok(
        project.role && project.license && project.notices.length,
        'source role, license and notices are required',
      );
      for (const path of project.notices) await access(resolve('public', path));
    }
  }
});

test('QR implementations declare their real engines and conditional PNG and TIFF input decoders', () => {
  const png = ['https://github.com/photopea/UPNG.js', 'https://github.com/nodeca/pako'];
  const tiff = 'https://github.com/gchq/CyberChef';
  const scanner = TASK_PROJECT_SOURCES['native:image-barcode'],
    repair = TASK_PROJECT_SOURCES['native:image-qr'];
  assert.deepEqual(OPERATION_PROJECT_SOURCES['Parse QR Code'].urls, [
    'https://github.com/gchq/CyberChef',
    ...png,
  ]);
  assert.deepEqual(TASK_PROJECT_SOURCES['native:image-steg'].urls, [
    'https://github.com/Ge0rg3/StegOnline',
    ...png,
    tiff,
  ]);
  assert.equal(
    OPERATION_PROJECT_SOURCES['Generate QR Code'],
    undefined,
    'text-to-QR generation does not decode a shared PNG',
  );
  assert.deepEqual(scanner.urls, [
    'https://github.com/Sec-ant/zxing-wasm',
    'https://github.com/zxing-cpp/zxing-cpp',
    ...png,
    tiff,
  ]);
  assert.deepEqual(repair.urls, [
    'https://github.com/Merricx/qrazybox',
    'https://github.com/cozmo/jsQR',
    ...png,
    tiff,
  ]);
  for (const spec of [
    scanner,
    repair,
    TASK_PROJECT_SOURCES['native:image-steg'],
    TASK_PROJECT_SOURCES['native:forensics-image-survey'],
  ]) {
    assert.ok(spec.urls.includes(tiff));
    assert.match(spec.roles[tiff], /经典 TIFF.*首图/);
  }
  for (const spec of [scanner, repair, OPERATION_PROJECT_SOURCES['Parse QR Code']]) {
    assert.equal(spec.panel, 'image');
    for (const url of spec.urls) assert.ok(spec.roles[url], url + ' names its actual role');
    assert.match(spec.roles[png[0]], /PNG.*逐行/);
    assert.match(spec.roles[png[1]], /PNG.*有界解压/);
    assert.ok(!spec.urls.includes('https://github.com/Ge0rg3/StegOnline'));
    for (const url of png) assert.match(projectLicense(url).license, /MIT/);
  }
});
