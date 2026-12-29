import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
const exec = promisify(execFile);

// Observe only the random container that this invocation actually started.
// A different user's active task must not change this test's result.
export async function checkCancellation(execute, input, containerCommand, mode) {
  const controller = new AbortController();
  let name,
    finished = false;
  function spawnImpl(command, args, options) {
    if (args.includes('--name')) name = args[args.indexOf('--name') + 1];
    return spawn(command, args, options);
  }
  async function active(all = false) {
    assert.match(name, /^mist-(?:forensics|code)-[a-f0-9-]{36}$/);
    const [cmd, args] = containerCommand(process.env, [
      'ps',
      all ? '-aq' : '-q',
      '--filter=name=' + name,
    ]);
    const { stdout } = await exec(cmd, args, { windowsHide: true, timeout: 15000 });
    return stdout.trim();
  }
  const result = execute(input, { signal: controller.signal, spawnImpl })
    .catch((error) => error)
    .finally(() => {
      finished = true;
    });
  try {
    if (mode === 'running') {
      const ssh = containerCommand(process.env, ['ps'])[0] === 'ssh';
      let observed = false;
      for (let i = 0; i < (ssh ? 2 : 10) && !finished; i++) {
        await delay(ssh ? 750 : 100);
        if (await active()) {
          observed = true;
          break;
        }
      }
      assert.ok(observed && !finished, 'Expected a running container before cancellation');
    }
  } finally {
    controller.abort();
    await result;
  }
  assert.match((await result).message, /已取消/);
  await delay(2500);
  assert.equal(await active(true), '', mode + ' cancellation left a container');
  console.log('PASS cancellation', mode);
}
