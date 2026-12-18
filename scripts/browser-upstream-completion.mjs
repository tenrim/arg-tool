import { createRequire } from 'node:module';
import { readFile, writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createServer } from 'node:http';
import { resolve, extname, sep } from 'node:path';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright'),
  root = resolve('public');
const artifacts = await mkdtemp(resolve(tmpdir(), 'mist-upstream-completion-'));
const server = createServer(async (req, res) => {
  try {
    const p = new URL(req.url, 'http://local').pathname;
    if (p === '/test') {
      res.setHeader('Content-Type', 'text/html');
      return res.end('<!doctype html><html><body><main id="host"></main></body></html>');
    }
    const file = resolve(root, '.' + decodeURIComponent(p));
    if (!file.startsWith(root + sep)) throw Error('path');
    res.setHeader(
      'Content-Type',
      {
        '.html': 'text/html',
        '.js': 'text/javascript',
        '.mjs': 'text/javascript',
        '.css': 'text/css',
        '.json': 'application/json',
        '.wasm': 'application/wasm',
        '.woff2': 'font/woff2',
      }[extname(file)] || 'application/octet-stream',
    );
    res.end(await readFile(file));
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`,
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ['--no-sandbox', '--enable-unsafe-swiftshader'],
  }),
  results = [];
try {
  const page = await browser.newPage();
  await page.goto(base + '/test');
  const worker = async (path, data, type) =>
    page.evaluate(
      async ({ path, data, type }) =>
        new Promise((resolve, reject) => {
          const w = new Worker(path, type ? { type } : undefined),
            timer = setTimeout(() => {
              w.terminate();
              reject(Error('worker timeout'));
            }, 60000);
          w.onerror = (e) => {
            clearTimeout(timer);
            w.terminate();
            reject(Error(e.message));
          };
          w.onmessage = ({ data }) => {
            clearTimeout(timer);
            w.terminate();
            resolve(data);
          };
          w.postMessage(data);
        }),
      { path, data, type },
    );
  const rd = await worker('/science/worker.js', {
    kind: 'chemistry',
    params: { mode: 'molecule-full', input: 'CCO', query: 'CO' },
    resourceBase: base + '/',
  });
  assert.ok(!rd.error, rd.error);
  assert.match(JSON.stringify(rd.result), /Morgan/);
  assert.match(JSON.stringify(rd.result), /子结构匹配/);
  results.push('RDKit real WASM descriptors/formats/fingerprints/substructure');
  const native = await worker('/science/worker.js', {
    kind: 'native',
    params: {
      engine: 'chemistry',
      program: [
        { call: 'get_mol', args: ['CCO'], id: 'm' },
        { on: 'm', call: 'get_molblock' },
        { on: 'm', call: 'get_inchi' },
      ],
    },
    resourceBase: base + '/',
  });
  assert.ok(!native.error, native.error);
  assert.match(native.result.rows[0][1], /InChI/);
  results.push('RDKit native workbook with managed handles');
  const cube = await worker(
    '/round1/cubing-worker.js',
    { puzzle: '2x2x2', input: "R U R' U'", action: 'inverse' },
    'module',
  );
  assert.ok(!cube.error, cube.error);
  assert.ok(cube.result.pattern);
  assert.equal(cube.result.output, "U R U' R'");
  results.push('cubing real 2x2 state and original Alg inverse');
  const geometry = await worker(
    '/round1/cubing-worker.js',
    { puzzle: 'geometry', geometry: 'c f 0', input: 'R', action: 'inspect' },
    'module',
  );
  assert.ok(!geometry.error, geometry.error);
  assert.ok(geometry.result.pattern);
  const custom = await worker(
    '/round1/cubing-worker.js',
    {
      puzzle: 'custom',
      definition: JSON.stringify({
        name: 'two-pieces',
        orbits: [{ orbitName: 'pieces', numPieces: 2, numOrientations: 1 }],
        defaultPattern: { pieces: { pieces: [0, 1], orientation: [0, 0] } },
        moves: { S: { pieces: { permutation: [1, 0], orientationDelta: [0, 0] } } },
      }),
      input: 'S',
      action: 'inspect',
    },
    'module',
  );
  assert.ok(!custom.error, custom.error);
  assert.deepEqual(custom.result.pattern.patternData.pieces.pieces, [1, 0]);
  results.push('cubing native geometry and custom KPuzzle definitions');
  await page.evaluate(async () => {
    const s = await import('/vendor/science/seqviz/viewer.js');
    window.viewer = s.mountSequenceViewer(document.getElementById('host'), {
      seq: 'ATGCGTACGTTAGC',
      seqType: 'dna',
      viewer: 'both',
      annotations: [{ name: 'test-promoter', start: 0, end: 5, direction: 1 }],
      translations: [{ start: 0, end: 12, direction: 1 }],
      disableExternalFonts: true,
      style: { height: '500px', width: '800px' },
    });
  });
  await page.waitForSelector('svg');
  assert.match(await page.locator('#host').innerText(), /test-promoter/);
  const parsed = await page.evaluate(async () => {
    const m = await import('/vendor/science/seqviz/viewer.js');
    return m.parseSequenceFile(
      new TextEncoder().encode('>first\nATGC\n>second\nGGCC\n').buffer,
      'multi.fasta',
    );
  });
  assert.equal(parsed.length, 2);
  assert.equal(parsed[1].seq.toUpperCase(), 'GGCC');
  await page.evaluate(() => window.viewer.destroy());
  assert.equal(await page.locator('#host svg').count(), 0);
  results.push('SeqViz real circular/linear renderer, annotation, translation, destroy');
  await page.addScriptTag({ url: base + '/vendor/hanzi-full/cnchar-all.js' });
  const cn = await page.evaluate(async (base) => {
    cnchar.setResourceBase(base + '/vendor/hanzi-full/data/');
    const list = ['draw', 'poly', 'words', 'explain', 'voice', 'random', 'info', 'name'];
    return {
      plugins: list.map((k) => [k, typeof cnchar[k]]),
      sorted: cnchar.sortSpell('你好中国'),
      explain: await cnchar.explain('永远'),
    };
  }, base);
  for (const [n, t] of cn.plugins)
    assert.equal(t, n === 'poly' || n === 'random' ? 'object' : 'function', n);
  assert.match(String(cn.explain), /长远|永久/);
  results.push('cnchar all plugins with actual local definition resources');
  const chef = await page.evaluate(async () => {
    const { CyberChefClient } = await import('/cyberchef-client.js'),
      c = new CyberChefClient();
    try {
      const recipe = [
          { op: 'From Base64', args: ['A-Za-z0-9+/=', true, false] },
          { op: 'To Hex', args: ['Space', 0], breakpoint: true },
        ],
        r = await c.bake('SGk=', recipe);
      const h = await c.highlight(
        recipe.slice(0, r.progress).map(({ breakpoint, ...op }) => op),
        'forward',
        [{ start: 0, end: 4 }],
      );
      return { text: new TextDecoder().decode(r.bytes), progress: r.progress, highlight: h };
    } finally {
      c.close();
    }
  });
  assert.equal(chef.text, 'Hi');
  assert.equal(chef.progress, 1);
  assert.ok(chef.highlight?.pos?.length, JSON.stringify(chef));
  results.push('official CyberChef breakpoint and original highlight protocol');
  page.on('requestfailed', (request) =>
    console.log('FAILED RESOURCE', request.url(), request.failure()?.errorText),
  );
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base + '/index.html#cyberchef?task=native%3Acyberchef');
  await page.waitForSelector('#cyberchef-stage[data-ready="true"]');
  await page.locator('#chef-input').fill('SGVsbG8gd29ybGQ=');
  await page.getByRole('button', { name: 'Magic 自动识别', exact: true }).click();
  await page.locator('#chef-run').click();
  await page.locator('[data-chef-result=magic]').waitFor();
  assert.ok((await page.locator('[data-chef-result=magic] [data-ui=card]').count()) >= 2);
  assert.match(
    await page.locator('[data-chef-result=magic]').getByLabel('原始 JSON 数据').inputValue(),
    /languageScores/,
  );
  await page.getByRole('button', { name: '采用此候选配方', exact: true }).first().click();
  assert.equal(await page.locator('#chef-input').inputValue(), 'SGVsbG8gd29ybGQ=');
  await page.locator('#chef-run').click();
  await page.waitForFunction(() => document.getElementById('chef-output').value === 'Hello world');
  await page.getByRole('button', { name: '新增输入', exact: true }).click();
  await page.locator('#chef-input').fill('SGk=');
  await page.locator('#chef-input-tabs').selectOption('0');
  assert.equal(await page.locator('#chef-input').inputValue(), 'SGVsbG8gd29ybGQ=');
  assert.equal(await page.locator('#chef-output').inputValue(), '');
  results.push('CyberChef real Magic candidate adoption and independent input drafts');
  await page.evaluate(() => {
    location.hash = 'cube?task=native%3Acube';
  });
  await page.waitForSelector('#cubing-puzzle');
  assert.ok((await page.locator('#cubing-puzzle option').count()) >= 20);
  assert.equal(
    await page.locator('#cube-solve,#cube-random,#cubing-event,#cubing-definition').count(),
    0,
  );
  for (const shape of ['2x2x2', '4x4x4', 'pyraminx', 'megaminx', 'fto', 'redi_cube']) {
    console.log('Cube shape ' + shape);
    await page.locator('#cubing-puzzle').selectOption(shape);
    await page.locator('#cubing-view').selectOption('2D');
    await page.locator('#cubing-setup').fill('');
    await page.locator('#cubing-alg').fill('R');
    await page.locator('#cube-apply').click();
    await page.waitForFunction(() =>
      document.getElementById('cubing-status').textContent.includes('载入。'),
    );
    await page.locator('twisty-player').scrollIntoViewIfNeeded();
    await page
      .waitForFunction(() => {
        const walk = (root) =>
          root &&
          [...root.querySelectorAll('*')].some(
            (n) => (n.localName === 'svg' && n.getBoundingClientRect().width > 0) || walk(n.shadow),
          );
        return walk(document.querySelector('#cubing-native twisty-player')?.shadow);
      })
      .catch(async (e) => {
        console.log(
          'Cube render diagnostics',
          shape,
          errors,
          await page.locator('#cubing-native').innerText(),
          await page.locator('twisty-player').evaluate(async (p) => ({
            html: p.shadow.innerHTML,
            strategy: await p.experimentalModel.visualizationStrategy.get(),
            issues: await p.experimentalModel.userVisibleErrorTracker.get(),
          })),
        );
        await page.screenshot({ path: resolve(artifacts, 'cube-failure.png'), fullPage: true });
        throw e;
      });
    await page.locator('#cube-next').click();
    await page.waitForFunction(() =>
      document.getElementById('cube-position').textContent.startsWith('1 / 1'),
    );
    assert.equal(
      await page
        .locator('#panel-cube>.tool-provenance a[href="https://github.com/ldez/cubejs"]')
        .count(),
      0,
    );
    assert.equal(
      await page
        .locator('#panel-cube>.tool-provenance')
        .evaluate((n) => n === n.parentElement.lastElementChild),
      true,
    );
  }
  const cubeDownload = page.waitForEvent('download');
  await page.locator('#cube-save').click();
  const cubeFile = await cubeDownload,
    cubeRecord = JSON.parse(await readFile(await cubeFile.path(), 'utf8'));
  assert.equal(cubeRecord.puzzle, 'redi_cube');
  assert.equal(cubeRecord.position, 1);
  await page.locator('#cube-reset').click();
  await page.waitForFunction(() =>
    document.getElementById('cube-position').textContent.startsWith('0 / 0'),
  );
  await page.locator('#cubing-import').setInputFiles({
    name: 'observation.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(cubeRecord)),
  });
  await page.waitForFunction(() =>
    document.getElementById('cube-position').textContent.startsWith('1 / 1'),
  );
  results.push(
    'all fixed shapes exposed; actual non-3x3 SVGs, steps and record restoration; retired solvers absent',
  );
  assert.equal(errors.length, 0, errors.join('\n'));
  await page.evaluate(() => {
    location.hash = 'hanzi?task=native%3Ahanzi';
  });
  await page.waitForSelector('#hanzi-full:visible');
  await page.getByRole('button', { name: '查看汉字', exact: true }).click();
  await page
    .waitForFunction(() => document.getElementById('hanzi-full-output').value.includes('medians'))
    .catch(async (e) => {
      console.log(
        'Hanzi complete record diagnostics',
        errors,
        await page.locator('#hanzi-full').innerText(),
        await page.locator('#hanzi-full-input').inputValue(),
      );
      throw e;
    });
  assert.ok((await page.locator('#hanzi-full svg path').count()) >= 5);
  assert.equal(await page.locator('#hanzi-native-method,#hanzi-native-args').count(), 0);
  await page.locator('#hanzi-full-mode').selectOption('explain');
  await page.locator('#hanzi-full-input').fill('永远');
  await page.getByRole('button', { name: '查看汉字', exact: true }).click();
  await page.waitForFunction(
    () =>
      document.getElementById('hanzi-full-output').value.includes('长远') ||
      document.getElementById('hanzi-full-output').value.includes('永久'),
  );
  await page.locator('#hanzi-full-input').fill('永');
  await page.locator('#hanzi-full-mode').selectOption('draw');
  await page.locator('#hanzi-draw-mode').selectOption('normal');
  await page.getByRole('button', { name: '查看汉字', exact: true }).click();
  await page.waitForSelector('#hanzi-full .hanzi-native-drawing svg');
  assert.ok(
    await page
      .locator('#hanzi-full .hanzi-native-drawing svg path')
      .evaluateAll((paths) =>
        paths.some((p) => !p.closest('defs,clipPath') && getComputedStyle(p).opacity !== '0'),
      ),
    'native draw must paint a stroke outside SVG definitions',
  );
  results.push('Make Me a Hanzi actual complete glyph and cnchar native draw with local resources');
  await page.evaluate(() => {
    location.hash = 'hanzi?task=native%3Ahanzi-code';
  });
  await page.waitForFunction(() => document.getElementById('hanzi-mode').value === 'four');
  assert.equal(await page.locator('#hanzi-full').isVisible(), false);
  await page.evaluate(() => {
    location.hash = 'audio?task=native%3Aaudio-music';
  });
  await page.waitForSelector('#tonal-native:visible');
  assert.equal(await page.locator('#tonal-module,#tonal-method,#tonal-args').count(), 0);
  await page.getByRole('button', { name: '计算音程／移调', exact: true }).click();
  await page.waitForFunction(() =>
    document.getElementById('tonal-output').value.includes('半音数：7'),
  );
  assert.match(await page.locator('#tonal-output').inputValue(), /半音数：7/);
  await page.locator('#tonal-operation').selectOption('transpose');
  await page.locator('#tonal-second').fill('-1');
  await page.getByRole('button', { name: '计算音程／移调', exact: true }).click();
  await page.waitForFunction(() => document.getElementById('tonal-output').value !== '');
  assert.match(await page.locator('#tonal-output').inputValue(), /B3/);
  await page.evaluate(() => {
    location.hash = 'audio?task=native%3Aaudio-play';
  });
  await page.waitForSelector('#music-sequence:visible');
  assert.equal(await page.locator('#tonal-native').isVisible(), false);
  results.push('new Hanzi and Tonal controls belong only to their actual task');
  for (const scenario of [
    { width: 1440, height: 950, motion: 'no-preference' },
    { width: 390, height: 844, motion: 'reduce' },
  ]) {
    await page.setViewportSize({ width: scenario.width, height: scenario.height });
    await page.emulateMedia({ reducedMotion: scenario.motion });
    await page.evaluate(() => {
      location.hash = 'sequence?task=native%3Asequence-processing';
    });
    await page.waitForSelector('#seq-input:visible').catch(async (e) => {
      console.log(
        'sequence diagnostics',
        page.url(),
        errors,
        await page.locator('#panel-sequence').innerText(),
        await page.locator('#seq-input').evaluate((n) => {
          const a = [];
          for (let p = n; p; p = p.parentElement) if (p.hidden) a.push(p.id || p.className);
          return a;
        }),
      );
      throw e;
    });
    await page.locator('#seq-type').selectOption('dna');
    await page.locator('#seq-input').fill('ATGCGTACGTAG');
    await page.getByRole('button', { name: '打开序列查看器', exact: true }).click();
    await page.waitForSelector('#sequence-native svg');
    assert.equal(await page.locator('#seq-view-options').count(), 0);
    await page.locator('#seq-view-frame').selectOption('1');
    await page.locator('#seq-view-start').fill('2');
    await page.locator('#seq-view-end').fill('9');
    await page.getByRole('button', { name: '打开序列查看器', exact: true }).click();
    await page.waitForSelector('#sequence-native svg');
    const recordDownload = page.waitForEvent('download');
    await page.getByRole('button', { name: '下载完整查看记录', exact: true }).click();
    const recordFile = await recordDownload,
      record = JSON.parse(await readFile(await recordFile.path(), 'utf8'));
    assert.equal(record.options.annotations[0].start, 1);
    assert.equal(record.options.translations[0].end, 12);
    await page.locator('#seq-input').fill('ATG');
    await page.locator('#seq-view-end').fill('');
    assert.equal(await page.locator('#sequence-native svg').count(), 0);
    assert.ok(await page.locator('#panel-sequence>.tool-provenance').isVisible());
    results.push(
      'app sequence real view, invalidation, sources ' + scenario.width + '/' + scenario.motion,
    );
  }
  await page.evaluate(() => {
    location.hash = 'video?task=native%3Avideo-native';
  });
  await page.waitForSelector('#video-format:visible');
  await page.evaluate(async () =>
    (await import('./preferences.js')).setPreferences({ showAdvancedParameters: true }),
  );
  await page.locator('#video-advanced>summary').click();
  await page.locator('#video-use-command').check();
  await page.waitForFunction(() => document.getElementById('video-mode').value === 'native');
  await page.locator('#video-file').setInputFiles([
    { name: 'original.mp4', mimeType: 'video/mp4', buffer: Buffer.from('fixture') },
    { name: 'duplicate.srt', mimeType: 'text/plain', buffer: Buffer.from('first') },
    { name: 'duplicate.srt', mimeType: 'text/plain', buffer: Buffer.from('second') },
  ]);
  await page.locator('#video-run').click();
  await page.waitForFunction(() =>
    document.getElementById('video-status').textContent.includes('不重复'),
  );
  await page.locator('#video-file').setInputFiles([]);
  await page.evaluate(() => {
    location.hash = 'video?task=native%3Avideo-capabilities';
  });
  await page.waitForFunction(() => document.getElementById('video-mode').value === 'capabilities');
  await page.locator('#video-run').click();
  await page
    .waitForFunction(
      () => {
        const s = document.getElementById('video-status').textContent;
        return /处理完成|处理失败/.test(s);
      },
      null,
      { timeout: 120000 },
    )
    .catch(async (e) => {
      console.log(
        'FFmpeg failure',
        errors,
        await page.locator('#video-status').textContent(),
        (await page.locator('#video-log').textContent()).slice(-2500),
      );
      throw e;
    });
  assert.match(await page.locator('#video-status').textContent(), /处理完成/);
  const dl = page.waitForEvent('download');
  await page.locator('a[download="ffmpeg-capabilities.txt"]').click();
  const downloaded = await dl,
    capabilityText = await readFile(await downloaded.path(), 'utf8');
  assert.match(capabilityText, /libavcodec/);
  assert.match(capabilityText, /transpose/);
  assert.ok(capabilityText.length > 20000, 'full log must survive bounded preview');
  results.push('FFmpeg actual fixed codecs/filters/protocols/full help, without media upload');
  assert.equal(errors.length, 0, errors.join('\n'));
  console.log('PASS ' + results.length + ' upstream completion groups: ' + results.join('; '));
  await writeFile(
    resolve(artifacts, 'browser-results.json'),
    JSON.stringify({ passed: true, results }, null, 2),
  );
} finally {
  await browser.close();
  server.close();
}
