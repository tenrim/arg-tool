import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { startBrowserTestSite } from './browser-test-site.mjs';
import { chooseNativeTask } from './browser-navigation.mjs';
import { SERVER_LANGUAGES } from '../public/coderunner/server-catalog.js';
const { chromium } = createRequire(import.meta.url)('playwright');
const site = await startBrowserTestSite({ env: { ...process.env, CODE_RUNNER_ENABLED: '1' } });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
try {
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(site.base + '/?layout=chronicle#home');
  // Keep the real API rate limit and leave room for SSH cancellation on development hosts.
  const interval = process.env.CODE_RUNNER_TRANSPORT === 'ssh' ? 9200 : 1100;
  let next = 0;
  for (const [id, language] of Object.entries(SERVER_LANGUAGES)) {
    await chooseNativeTask(page, 'native:code-' + id);
    assert.equal(await page.locator('#code-language').inputValue(), id);
    await page.locator('#code-source').fill(language.example);
    await page.locator('#code-input').fill('迷雾\n');
    if (next > Date.now()) await delay(next - Date.now());
    const response = page.waitForResponse(site.base + '/api/code/run', { timeout: 120000 });
    const start = Date.now();
    await page.locator('#code-run').click();
    const reply = await response;
    next = reply.request().timing().startTime + interval;
    assert.equal(reply.status(), 200, id + ' ' + (await reply.text()).slice(0, 180));
    assert.equal(reply.request().postDataJSON().language, id);
    const result = await reply.json();
    assert.equal(result.status, 'ok', id + ' ' + JSON.stringify(result).slice(0, 450));
    assert.equal(result.run.exitCode, 0);
    assert.equal(result.run.stdout, '你好，迷雾\n');
    assert.ok(result.version, id);
    await page.waitForFunction(
      () => /运行完成|执行失败/.test(document.getElementById('code-status').textContent),
      null,
      { timeout: 120000 },
    );
    assert.match(
      await page.locator('#code-status').textContent(),
      /运行完成/,
      await page.locator('#code-error').textContent(),
    );
    assert.equal(await page.locator('#code-output').inputValue(), '你好，迷雾\n');
    const diagnostics = await page.textContent('#code-error');
    if (diagnostics) {
      assert.equal(await page.textContent('#code-error-wrap h3'), '运行信息与诊断');
      assert.equal(await page.locator('#code-error.code-error').count(), 0);
    }
    if (id === 'kotlin')
      assert.doesNotMatch(diagnostics, /UnsatisfiedLinkError|Failed to load native library/i);
    console.log(
      'PASS real browser upload and compiler',
      id,
      JSON.stringify({
        version: result.version.split('\n')[0],
        compileMs: result.compile?.elapsed ?? null,
        runMs: result.run.elapsed,
        totalMs: Date.now() - start,
      }),
    );
  }
  // A valid program cannot reveal the terminal styling emitted by the
  // PowerShell parser. Check both the raw diagnostic and its presentation.
  await chooseNativeTask(page, 'native:code-powershell');
  await page.locator('#code-source').fill(')\n');
  await page.locator('#code-input').fill('');
  if (next > Date.now()) await delay(next - Date.now());
  const failure = page.waitForResponse(site.base + '/api/code/run', { timeout: 120000 });
  await page.locator('#code-run').click();
  const result = await (await failure).json();
  assert.equal(result.status, 'runtime_error');
  assert.match(result.run.stderr, /ParserError/);
  assert.doesNotMatch(result.run.stderr, /\x1b\[/);
  await page.waitForFunction(() =>
    document.getElementById('code-status').textContent.includes('执行失败'),
  );
  assert.ok((await page.textContent('#code-error')).includes(result.run.stderr));
  assert.equal(await page.textContent('#code-error-wrap h3'), '错误与诊断');
  assert.equal(await page.locator('#code-output').inputValue(), '');
  console.log('PASS PowerShell parser output without terminal colours');
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await site.close();
}
