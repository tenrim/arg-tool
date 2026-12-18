import { supplementImageReport } from './image-supplements.mjs';
import { surveyOptions, surveyPlan } from '../../public/forensics/image-plan.js';
import { FORENSICS_TASKS } from '../../public/forensics/catalog.js';

const titles = new Map(FORENSICS_TASKS.map((task) => [task.engine, task.title]));
const maxTransfer = 88 * 1024 * 1024;
export async function streamImageSurvey(job, { res, env, signal, execute }) {
  const original = Buffer.from(job.data, 'base64');
  const { format, steps: plan } = surveyPlan(original, job.options.depth);
  const timeout = AbortSignal.timeout(240000);
  const executionSignal = AbortSignal.any([signal, timeout]);
  res.writeHead(200, {
    'Content-Type': 'application/x-ndjson;charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Accel-Buffering': 'no',
  });
  const send = (event) =>
    new Promise((resolve, reject) => {
      if (signal.aborted || res.destroyed) return reject(Error('连接已关闭'));
      res.write(JSON.stringify(event) + '\n', (error) => (error ? reject(error) : resolve()));
    });
  const labels = plan.map((step) => step.title || titles.get(step.engine));
  await send({ type: 'plan', format, labels });
  let delivered = 0,
    finished = 0,
    successful = 0,
    reason = '';
  for (const [index, step] of plan.entries()) {
    if (executionSignal.aborted || reason) break;
    await send({ type: 'start', index });
    let value;
    try {
      async function run(options) {
        const pass = await execute(
          {
            engine: step.engine,
            options,
            // OutGuess selects its JPEG reader by suffix and rejects ".jpeg".
            filename: 'input.' + (step.engine === 'outguess' ? 'jpg' : format),
            data: job.data,
            password: step.password ? job.password : '',
          },
          { env, signal: executionSignal },
        );
        if (!pass.complete || !Array.isArray(pass.files) || !pass.result?.status)
          throw Error(pass.error || '引擎未返回完整结果');
        return pass;
      }
      if (step.engine === 'openstego' && !job.password) {
        value = {
          engine: step.engine,
          complete: true,
          files: [],
          result: { status: 'not_applicable', output: '未提供 OpenStego 所需的口令。' },
        };
      } else {
        value = await run(surveyOptions(step, job.options.depth));
        if (job.options.depth === 'deep') {
          const supplement = (options) =>
            run(options).catch((error) => {
              if (error?.code === 'ENGINE_UNAVAILABLE') reason = error.message;
              throw error;
            });
          try {
            value = await supplementImageReport(
              value,
              supplement,
              maxTransfer - delivered,
              executionSignal,
              original,
            );
          } catch (error) {
            if (signal.aborted || !timeout.aborted) throw error;
            value = {
              ...value,
              result: {
                ...value.result,
                status: 'partial',
                error: '追加检查达到整批时间上限，保留原始报告。',
              },
            };
          }
        }
      }
      const size = Buffer.byteLength(JSON.stringify(value));
      if (delivered + size > maxTransfer)
        throw Error('本项完整输出超出本次汇总容量。可在单项工具中重新运行。');
      delivered += size;
      if (value.result.status === 'ok') successful++;
    } catch (error) {
      if (signal.aborted) throw error;
      value = { error: timeout.aborted ? '已达到总时间上限' : error?.message || String(error) };
      if (error?.code === 'ENGINE_UNAVAILABLE') reason = value.error;
    }
    await send({ type: 'result', index, value });
    finished++;
  }
  if (timeout.aborted) reason = '已达到 4 分钟总时限';
  await send({ type: 'end', finished, successful, total: plan.length, reason });
  res.end();
}
