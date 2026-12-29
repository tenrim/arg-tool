import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { startBrowserTestSite } from './browser-test-site.mjs';
import { chooseNativeTask } from './browser-navigation.mjs';
import { SERVER_LANGUAGES } from '../public/coderunner/server-catalog.js';
const { chromium } = createRequire(import.meta.url)('playwright');
const site = await startBrowserTestSite();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
    reducedMotion: 'reduce',
  });
  const requests = [],
    errors = [];
  let responseMode = 'success',
    finishSlow;
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/api/code/run', async (route) => {
    const data = route.request().postDataJSON();
    requests.push(data);
    if (responseMode === 'slow')
      await new Promise((resolve) => {
        finishSlow = resolve;
      });
    if (responseMode === 'unavailable')
      return route.fulfill({ status: 502, contentType: 'text/html', body: '<h1>Bad Gateway</h1>' });
    if (responseMode === 'incomplete') return route.fulfill({ json: { status: 'ok' } });
    if (['partial', 'output_limit', 'timeout'].includes(responseMode))
      return route.fulfill({
        json: {
          status: 'runtime_error',
          compile: null,
          run: {
            stdout: responseMode === 'timeout' ? '' : '已输出一行\n',
            stderr: 'problem',
            exitCode: { partial: 7, output_limit: 0, timeout: -9 }[responseMode],
            elapsed: 1,
            reason: responseMode === 'partial' ? null : responseMode,
          },
          version: 'fixture',
        },
      });
    const result =
      responseMode === 'error' || responseMode === 'compile_timeout'
        ? {
            status: 'compile_error',
            compile: {
              stdout: '',
              stderr: responseMode === 'error' ? 'syntax error at Main.java:1' : 'javac',
              exitCode: responseMode === 'error' ? 1 : -9,
              elapsed: 1,
              reason: responseMode === 'error' ? null : 'timeout',
            },
            run: null,
            version: 'fixture',
          }
        : {
            status: 'ok',
            compile: null,
            run: {
              stdout: '你好，迷雾\n',
              stderr: 'diagnostic',
              exitCode: 0,
              elapsed: 10,
              reason: null,
            },
            version: 'fixture',
          };
    await route.fulfill({ json: result }).catch(() => {});
  });
  await page.goto(site.base + '/?layout=chronicle#home');
  for (const id of Object.keys(SERVER_LANGUAGES)) {
    await chooseNativeTask(page, 'native:code-' + id);
    assert.match(
      await page.locator('#code-runtime-status').textContent(),
      /主流／常用.*服务器运行/,
    );
    assert.equal(await page.locator('#code-run').textContent(), '发送并运行');
    assert.ok(await page.locator('#code-step').isHidden());
    const footer = page.locator('#panel-code>.tool-provenance');
    assert.ok(await footer.isVisible());
    assert.ok((await footer.textContent()).includes(SERVER_LANGUAGES[id].name));
  }
  assert.equal(requests.length, 0, 'selecting a server language must not send code');
  const chooser = page.locator('#panel-code .capability-topic-settings select');
  assert.deepEqual(
    await chooser.locator('optgroup').evaluateAll((nodes) => nodes.map((n) => n.label)),
    ['主流／常用', '冷门／解谜'],
  );
  assert.equal(await chooser.locator('optgroup').first().locator('option').count(), 21);
  assert.equal(await chooser.locator('optgroup').last().locator('option').count(), 6);
  await chooseNativeTask(page, 'native:code-java');
  await page.locator('#code-source').fill(SERVER_LANGUAGES.java.example);
  await page.locator('#code-input').fill('迷雾\n');
  await page.locator('#code-run').click();
  await page.waitForFunction(() =>
    document.getElementById('code-status').textContent.includes('运行完成'),
  );
  assert.equal(await page.locator('#code-output').inputValue(), '你好，迷雾\n');
  assert.equal(requests[0].code, SERVER_LANGUAGES.java.example);
  assert.equal(requests[0].input, '迷雾\n');
  assert.equal(await page.locator('#code-result-notebook').isEnabled(), true);
  assert.match(await page.locator('#code-error').textContent(), /diagnostic/);
  assert.equal(await page.textContent('#code-error-wrap h3'), '运行信息与诊断');
  assert.equal(await page.locator('#code-error.code-error').count(), 0);
  await page.locator('#code-input').fill('changed');
  assert.equal(await page.locator('#code-output').inputValue(), '');
  assert.equal(await page.locator('#code-result-notebook').isEnabled(), false);
  responseMode = 'error';
  await page.locator('#code-run').click();
  await page.waitForFunction(() =>
    document.getElementById('code-status').textContent.includes('执行失败'),
  );
  assert.match(await page.locator('#code-error').textContent(), /编译失败.*syntax error/s);
  assert.equal(await page.textContent('#code-error-wrap h3'), '错误与诊断');
  assert.equal(await page.locator('#code-error.code-error').count(), 1);
  assert.equal(await page.locator('#code-result-notebook').isEnabled(), false);
  assert.equal(await page.locator('#code-output').inputValue(), '');
  assert.match(await page.textContent('#code-result-meta'), /没有标准输出/);
  for (const [mode, diagnostic] of [
    ['partial', /退出码 7.*problem/s],
    ['output_limit', /运行输出超过 256 KB.*problem/s],
    ['timeout', /运行达到时间上限.*problem/s],
    ['compile_timeout', /编译达到时间上限.*javac/s],
    ['unavailable', /运行服务暂不可用/],
    ['incomplete', /运行结果.*无效/],
  ]) {
    responseMode = mode;
    await page.locator('#code-source').fill('diagnostic ' + mode);
    await page.locator('#code-run').click();
    await page.waitForFunction(() =>
      /执行失败|运行完成/.test(document.getElementById('code-status').textContent),
    );
    assert.match(await page.textContent('#code-status'), /执行失败/);
    assert.match(await page.textContent('#code-error'), diagnostic);
    if (mode === 'output_limit' || mode === 'timeout')
      assert.doesNotMatch(await page.textContent('#code-error'), /退出码/);
    const partial = mode === 'partial' || mode === 'output_limit';
    assert.equal(await page.locator('#code-output').inputValue(), partial ? '已输出一行\n' : '');
    assert.match(
      await page.textContent('#code-result-meta'),
      partial ? /部分输出/ : /没有标准输出/,
    );
    assert.equal(await page.locator('#code-save-output').isEnabled(), partial);
    assert.equal(await page.locator('#code-result-notebook').isEnabled(), false);
  }
  responseMode = 'slow';
  await page.locator('#code-run').click();
  await page.waitForFunction(() => !document.getElementById('code-stop').disabled);
  while (!finishSlow) await new Promise((resolve) => setTimeout(resolve, 20));
  await page.locator('#code-source').fill('new draft');
  responseMode = 'success';
  finishSlow();
  await chooseNativeTask(page, 'native:code-python');
  assert.match(await page.locator('#code-runtime-status').textContent(), /本地运行/);
  await chooseNativeTask(page, 'native:code-java');
  assert.equal(await page.locator('#code-source').inputValue(), 'new draft');
  assert.equal(await page.locator('#code-output').inputValue(), '');
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    assert.ok(await chooser.isVisible());
  }
  assert.deepEqual(errors, []);
  console.log(
    'PASS 27 grouped languages, 17 server source footers, explicit upload, diagnostics, cancellation, drafts and mobile; HTTP responses are fixtures, not compiler acceptance',
  );
} finally {
  await browser.close();
  await site.close();
}
