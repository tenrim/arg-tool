import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { stopContainer } from '../sandbox/job-cleanup.mjs';
import { validCodeResult } from '../../public/coderunner/server-result.js';

export function containerCommand(env, args) {
  if (env.CODE_RUNNER_TRANSPORT !== 'ssh') return ['docker', args];
  const host = env.CODE_RUNNER_SSH_HOST || '';
  if (!/^[\w-]+$/.test(host) || args.some((a) => !/^[a-zA-Z0-9_./:=,@-]+$/.test(a)))
    throw Error('代码沙箱启动参数无效');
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

export function containerArgs(name, image, language) {
  if (!/^[a-zA-Z0-9_./:@-]+$/.test(image)) throw Error('代码沙箱镜像名称无效');
  return [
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
    '--user=65534:65534',
    '--pids-limit=128',
    '--memory=1024m',
    '--memory-swap=1024m',
    '--cpus=0.75',
    '--ulimit=nofile=256:256',
    '--ulimit=core=0:0',
    '--tmpfs=/work:rw,exec,nosuid,nodev,size=384m,mode=1777',
    '--tmpfs=/tmp:rw,noexec,nosuid,nodev,size=16m,mode=1777',
    // Jansi loads a native helper while compiling Kotlin. Use the existing
    // per-job executable tmpfs, keeping /tmp noexec and the JVM limits intact.
    ...(language === 'kotlin' ? ['--env=JDK_JAVA_OPTIONS=-Djansi.tmpdir=/work'] : []),
    // PowerShell otherwise writes terminal colour sequences to the plain-text
    // error channel, even without a TTY. Do not edit a program's own output.
    ...(language === 'powershell' ? ['--env=TERM=dumb'] : []),
    image,
  ];
}

export function runCode(input, { env = process.env, signal, spawnImpl = spawn } = {}) {
  if (signal?.aborted) return Promise.reject(Error('已取消'));
  const name = 'mist-code-' + randomUUID();
  const image = env.CODE_RUNNER_IMAGE || 'mist-code-runner:20261103';
  const [command, args] = containerCommand(env, containerArgs(name, image, input.language));
  return new Promise((resolve, reject) => {
    const child = spawnImpl(command, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    const chunks = [];
    let size = 0,
      diagnostic = '',
      settled = false,
      cancelling = false;
    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      error ? reject(error) : resolve(result);
    };
    const cancel = async () => {
      if (settled || cancelling) return;
      cancelling = true;
      await stopContainer(child, name, (args, options) => {
        const [cmd, argv] = containerCommand(env, args);
        return spawnImpl(cmd, argv, options);
      });
      finish(Error(signal?.aborted ? '已取消运行' : '编译或执行超过时间或输出限制，已中止请求'));
    };
    const timer = setTimeout(cancel, 90000);
    signal?.addEventListener('abort', cancel, { once: true });
    child.stdout.on('data', (chunk) => {
      if (cancelling || settled) return;
      size += chunk.length;
      if (size > 4 * 1024 * 1024) void cancel();
      else chunks.push(chunk);
    });
    child.stderr.on('data', (chunk) => {
      if (diagnostic.length < 2000) diagnostic += chunk.toString();
    });
    child.stdin.on('error', () => {});
    child.on('error', () => {
      if (!cancelling)
        finish(
          Object.assign(Error('代码运行服务未就绪，请稍后重试。'), { code: 'ENGINE_UNAVAILABLE' }),
        );
    });
    child.once('close', (code) => {
      if (cancelling || settled) return;
      if (code === 125 && /No such image/i.test(diagnostic))
        return finish(
          Object.assign(Error('服务器代码运行环境缺失，请联系维护者恢复；本地运行语言仍可使用。'), {
            code: 'ENGINE_UNAVAILABLE',
          }),
        );
      if (code === 125 || (code === 255 && command === 'ssh'))
        return finish(
          Object.assign(Error('无法启动隔离运行环境，请稍后重试。'), {
            code: 'ENGINE_UNAVAILABLE',
          }),
        );
      if (code !== 0) return finish(Error('代码运行引擎执行失败，请稍后重试。'));
      try {
        const result = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!validCodeResult(result)) throw Error('沙箱结果无效');
        finish(null, result);
      } catch {
        finish(Error('运行引擎没有返回完整结果'));
      }
    });
    child.stdin.end(JSON.stringify(input));
    if (signal?.aborted) void cancel();
  });
}
