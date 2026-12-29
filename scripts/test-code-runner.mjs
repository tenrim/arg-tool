// Real installed compiler/interpreter acceptance. Never replace engines with mocks.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { SERVER_LANGUAGES } from '../public/coderunner/server-catalog.js';
import { runCode as execute, containerCommand } from '../services/code-runner/process.mjs';
import { setTimeout as delay } from 'node:timers/promises';
import { checkCancellation } from './test-sandbox-cancel.mjs';

const ssh = process.env.CODE_RUNNER_TRANSPORT === 'ssh';
let next = 0;
async function runCode(job) {
  if (next > Date.now()) await delay(next - Date.now());
  if (ssh) next = Date.now() + 9200;
  return execute(job);
}
const path = 'outputs/code-runner/engines.json';
const only = process.argv.slice(2);
for (const id of only) assert.ok(Object.hasOwn(SERVER_LANGUAGES, id), 'Unknown language: ' + id);
await fs.mkdir('outputs/code-runner', { recursive: true });
const image = process.env.CODE_RUNNER_IMAGE || 'mist-code-runner:20261103';
// A complete acceptance must always run every language, even for an unchanged image.
const previous = only.length ? JSON.parse(await fs.readFile(path, 'utf8').catch(() => '[]')) : [];
const report = previous.filter((row) => row.image === image);
for (const [language, spec] of Object.entries(SERVER_LANGUAGES)) {
  if (only.length && !only.includes(language)) continue;
  const result = await runCode({ language, code: spec.example, input: '迷雾\n' });
  const passed =
    result.status === 'ok' &&
    result.run.stdout === '你好，迷雾\n' &&
    !(
      language === 'kotlin' &&
      /UnsatisfiedLinkError|Failed to load native library/i.test(result.compile?.stderr)
    );
  const row = { language, image, passed, ...result };
  const index = report.findIndex((r) => r.language === language);
  if (index < 0) report.push(row);
  else report[index] = row;
  await fs.writeFile(path, JSON.stringify(report, null, 2));
  console.log(
    passed ? 'PASS' : 'FAIL',
    language,
    passed ? result.version.split('\n')[0] : JSON.stringify(result),
  );
}
if (only.length)
  process.exit(report.filter((r) => only.includes(r.language)).every((r) => r.passed) ? 0 : 1);
assert.equal(report.length, Object.keys(SERVER_LANGUAGES).length);
assert.ok(
  report.every((r) => r.passed),
  'Every language must actually execute',
);
const compile = await runCode({ language: 'c', code: 'int main( {', input: '' });
const nativeStdin = await runCode({
  language: 'typescript',
  code: "import {readFileSync} from 'node:fs'; process.stdout.write(readFileSync(0, 'utf8'));",
  input: '原生标准输入\n',
});
assert.equal(nativeStdin.status, 'ok');
assert.equal(nativeStdin.run.stdout, '原生标准输入\n');
assert.equal(compile.status, 'compile_error');
assert.equal(compile.run, null);
const error = await runCode({
  language: 'bash',
  code: 'printf partial; printf problem >&2; exit 7',
  input: '',
});
assert.equal(error.status, 'runtime_error');
assert.equal(error.run.exitCode, 7);
assert.equal(error.run.stdout, 'partial');
assert.equal(error.run.stderr, 'problem');
const loop = await runCode({ language: 'bash', code: 'sleep 12', input: '' });
assert.equal(loop.run.reason, 'timeout');
const large = await runCode({ language: 'bash', code: "printf '%262145s' x", input: '' });
assert.equal(large.run.reason, 'output_limit');
assert.equal(Buffer.byteLength(large.run.stdout), 256 * 1024);
const fullInput = '迷'.repeat(87381) + '\n';
assert.equal(Buffer.byteLength(fullInput), 256 * 1024);
const full = await runCode({ language: 'bash', code: 'cat', input: fullInput });
assert.equal(full.status, 'ok');
assert.equal(full.run.stdout, fullInput);
const privateFile = await runCode({
  language: 'bash',
  code: 'echo test > secret.txt; echo saved',
  input: '',
});
assert.equal(privateFile.status, 'ok');
assert.equal(privateFile.run.stdout, 'saved\n');
assert.equal(privateFile.run.stderr, '');
const isolated = await runCode({
  language: 'bash',
  code: 'test ! -f secret.txt && test "$(id -u)" = 65534 && test ! -S /var/run/docker.sock && echo isolated',
  input: '',
});
assert.equal(isolated.run.stdout, 'isolated\n');
const net = await runCode({
  language: 'bash',
  code: 'set -- /sys/class/net/*; test "$#" = 1 && test "$1" = /sys/class/net/lo && echo blocked',
  input: '',
});
assert.equal(net.run.stdout, 'blocked\n');
if (ssh) await delay(35000);
await checkCancellation(
  execute,
  { language: 'bash', code: 'sleep 30', input: '' },
  containerCommand,
  'running',
);
if (ssh) await delay(25000);
const recovered = await runCode({ language: 'bash', code: 'echo recovered', input: '' });
assert.equal(recovered.run.stdout, 'recovered\n');
await fs.writeFile(
  'outputs/code-runner/boundaries.json',
  JSON.stringify(
    {
      passed: true,
      cases: [
        'compile_error',
        'typescript_native_stdin',
        'nonzero_exit',
        'stdout_stderr',
        'timeout',
        'output_limit',
        'exact_utf8_input_output_limit',
        'fresh_environment',
        'nonroot',
        'no_host_socket',
        'no_network',
        'cancel_cleanup',
        'after_cancel',
      ],
    },
    null,
    2,
  ),
);
console.log(
  'PASS real compiler errors, runtime errors, output/time limits, isolation, network denial and cancellation',
);
