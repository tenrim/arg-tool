import { validCodeResult } from './server-result.js';

function failureMessage({ status, compile, run }) {
  if (status === 'ok') return '';
  // The process may already have exited with code 0 when the sandbox reads
  // the last bytes from the pipe and detects an output limit.
  const phase = run ? '运行' : '编译';
  const reason = (run || compile).reason;
  if (reason === 'timeout') return phase + '达到时间上限，输出可能不完整。';
  if (reason === 'output_limit') return phase + '输出超过 256 KB，仅保留部分内容。';
  return run ? `程序未正常结束（退出码 ${run.exitCode}）` : '编译失败';
}

// Worker-compatible transport; UI keeps its existing revision and result owner.
export function serverRunner() {
  const controller = new AbortController();
  let dead = false;
  const client = {
    onmessage: null,
    onerror: null,
    terminate() {
      dead = true;
      controller.abort();
    },
    async postMessage(job) {
      if (dead || job.kind !== 'init') return;
      try {
        const response = await fetch(new URL('../../api/code/run', import.meta.url), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ language: job.language, code: job.code, input: job.input }),
          signal: controller.signal,
        });
        const result = await response.json().catch(() => null);
        if (dead) return;
        if (typeof result?.error === 'string' && result.error) throw Error(result.error);
        if (response.status === 404 || response.status === 405)
          throw Error('当前站点尚未启用服务器代码运行服务。');
        if (response.status === 429) throw Error('代码运行服务繁忙，请稍后重试。');
        if (response.status >= 500) throw Error('代码运行服务暂不可用，请稍后重试。');
        if (!response.ok) throw Error(`代码运行服务请求失败（HTTP ${response.status}）。`);
        if (!validCodeResult(result)) throw Error('运行结果格式无效，请重试。');
        const execution = result.run,
          compile = result.compile;
        const diagnostics = [
          compile?.stdout && '编译输出：\n' + compile.stdout,
          compile?.stderr && '编译诊断：\n' + compile.stderr,
          execution?.stderr,
        ]
          .filter(Boolean)
          .join('\n');
        client.onmessage?.({
          data: {
            kind: result.status === 'ok' ? 'done' : 'error',
            output: execution?.stdout || '',
            stderr: diagnostics,
            error: failureMessage(result),
            elapsed: (execution?.elapsed || 0) + (compile?.elapsed || 0),
            version: result.version,
          },
        });
      } catch (error) {
        if (!dead)
          client.onmessage?.({ data: { kind: 'error', output: '', error: error.message } });
      }
    },
  };
  return client;
}
