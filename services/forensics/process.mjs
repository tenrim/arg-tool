import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { stopContainer } from '../sandbox/job-cleanup.mjs';

// A development service admits a single job at a time. Pace SSH connections
// across steps and requests, leaving room for a separate cancellation command.
// Docker on the deployment host does not require this wait.
export function containerExecutor(
  env,
  execute = runContainer,
  now = () => performance.now(),
  sleep = delay,
) {
  if (env.FORENSICS_TRANSPORT !== 'ssh') return execute;
  let next = 0;
  return async (input, context = { env }) => {
    const { signal } = context;
    const wait = next - now();
    if (wait > 0) await sleep(wait, undefined, { signal });
    signal?.throwIfAborted();
    next = now() + 9000;
    return execute(input, context);
  };
}

export function containerCommand(env, args) {
  if (env.FORENSICS_TRANSPORT === 'ssh') {
    const host = env.FORENSICS_SSH_HOST || '';
    if (!/^[a-zA-Z0-9_-]+$/.test(host)) throw Error('Invalid SSH host alias');
    // Only server-generated allowlisted arguments enter the remote shell.
    if (args.some((x) => !/^[a-zA-Z0-9_./:=,-]+$/.test(x)))
      throw Error('Invalid container argument');
    return [
      'ssh',
      [
        '-o',
        'StrictHostKeyChecking=yes',
        '-o',
        'BatchMode=yes',
        '-o',
        'IdentitiesOnly=yes',
        host,
        'sudo',
        '-n',
        'docker',
        ...args,
      ],
    ];
  }
  return ['docker', args];
}
export function runContainer(input, { env = process.env, signal, spawnImpl = spawn } = {}) {
  const name = 'mist-forensics-' + randomUUID();
  const image = env.FORENSICS_IMAGE || 'mist-forensics:20261104-limit20';
  if (!/^[a-zA-Z0-9_./:-]+$/.test(image)) throw Error('Invalid image');
  const args = [
    'run',
    '--rm',
    '--pull=never',
    '-i',
    '--name',
    name,
    '--network=none',
    '--read-only',
    '--cap-drop=ALL',
    '--security-opt=no-new-privileges',
    '--pids-limit=96',
    '--memory=768m',
    '--memory-swap=768m',
    '--cpus=0.75',
    '--tmpfs=/work:rw,noexec,nosuid,size=256m,mode=1777',
    '--entrypoint=/usr/bin/timeout',
    image,
    '240',
    'python3',
    '/opt/runner.py',
  ];
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(Error('已取消'));
    const [command, commandArgs] = containerCommand(env, args);
    const child = spawnImpl(command, commandArgs, {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const chunks = [];
    let size = 0,
      error = '',
      settled = false,
      cancelling = false;
    const finish = (failure, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      failure ? reject(failure) : resolve(value);
    };
    const cancel = async () => {
      if (settled || cancelling) return;
      cancelling = true;
      await stopContainer(child, name, (args, options) => {
        const [cmd, argv] = containerCommand(env, args);
        return spawnImpl(cmd, argv, options);
      });
      finish(Error(signal?.aborted ? '已取消' : '任务超时或输出超过限制；没有返回截断结果'));
    };
    const timer = setTimeout(cancel, 255000);
    signal?.addEventListener('abort', cancel, { once: true });
    child.stdout.on('data', (chunk) => {
      if (cancelling || settled) return;
      size += chunk.length;
      if (size > 92 * 1024 * 1024) void cancel();
      else chunks.push(chunk);
    });
    child.stderr.on('data', (chunk) => {
      if (error.length < 8192) error += chunk.toString();
    });
    child.on('error', () => {
      if (!cancelling)
        finish(
          Object.assign(Error('分析引擎未启动，请稍后重试。'), { code: 'ENGINE_UNAVAILABLE' }),
        );
    });
    child.stdin.on('error', () => {});
    child.once('close', (code) => {
      if (settled || cancelling) return;
      if (code === 255 && env.FORENSICS_TRANSPORT === 'ssh')
        return finish(
          Object.assign(Error('无法连接隔离分析环境，请稍后重试。'), {
            code: 'ENGINE_UNAVAILABLE',
          }),
        );
      if (code === 125 && /No such image/i.test(error))
        return finish(
          Object.assign(Error('服务器分析环境缺失，暂时无法处理文件，请联系维护者恢复服务。'), {
            code: 'ENGINE_UNAVAILABLE',
          }),
        );
      if (code === 125)
        return finish(
          Object.assign(Error('无法启动隔离分析环境，请稍后重试。'), {
            code: 'ENGINE_UNAVAILABLE',
          }),
        );
      if (code !== 0)
        return finish(Error(code === 124 ? '处理超时' : '分析引擎执行失败，请稍后重试。'));
      try {
        const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (value?.complete === false && typeof value.error === 'string' && value.error)
          return finish(null, value);
        if (
          value?.complete !== true ||
          value.engine !== input.engine ||
          !Array.isArray(value.files) ||
          !['ok', 'error'].includes(value.result?.status) ||
          !value.files.every((f) => typeof f?.name === 'string' && typeof f.data === 'string')
        )
          throw Error('分析结果无效');
        finish(null, value);
      } catch {
        finish(Error('引擎未返回完整、可读取的结果'));
      }
    });
    child.stdin.end(JSON.stringify(input));
    if (signal?.aborted) void cancel();
  });
}
