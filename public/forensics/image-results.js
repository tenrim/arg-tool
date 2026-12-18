import { Box, Button, Status, Toolbar } from '../ui/index.js';
import { imageResultCard } from './image-result-card.js';
import { imageOutcome, artifactIndex, surveySummary } from './image-outcome.js';
import { runLocalImageCheck } from './local-image-checks.js';

async function* events(response) {
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  const fragments = [];
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      const lines = value.split('\n');
      for (let i = 0; i < lines.length - 1; i++) {
        fragments.push(lines[i]);
        const line = fragments.join('');
        fragments.length = 0;
        yield JSON.parse(line);
      }
      if (lines.at(-1)) fragments.push(lines.at(-1));
    }
    if (fragments.length) throw Error('结果连接中断，已返回的项目仍可查看和下载。');
  } finally {
    reader.releaseLock();
  }
}

export async function showImageSurvey(
  request,
  {
    result,
    link,
    bytes,
    current,
    signal,
    status,
    recording,
    plan,
    localSteps,
    original,
    buffer,
    openStep,
  },
) {
  const files = [],
    reports = [],
    reportFiles = [];
  const groups = Box({ className: 'image-survey-results' });
  const excluded = plan.skipped?.length || 0;
  const total = plan.steps.length + localSteps.length + excluded;
  const counts = {
    ok: 0,
    empty: 0,
    skipped: excluded,
    error: 0,
    partial: 0,
    notice: 0,
    uncertain: 0,
  };
  const rawImage = new Uint8Array(buffer);
  const identify = artifactIndex(rawImage);
  // Mode-specific exclusions have already been resolved by the planner.
  let resolved = excluded;
  const live = () => current() && !signal.aborted;
  const archive = Button({
    text: '打包下载已返回结果',
    disabled: true,
    on: {
      click: async () => {
        try {
          const { zipSync } = await import('../vendor/round2/fflate.js');
          if (!current()) return;
          const entries = [...files, ...reportFiles].map((f) => [f.name, f.bytes]);
          link(
            new Blob([zipSync(Object.fromEntries(entries), { level: 0 })]),
            '图片隐写分析.zip',
          ).click();
        } catch (error) {
          if (current()) status('打包失败：' + error.message, 'error');
        }
      },
    },
  });
  result.replaceChildren(
    Toolbar({ children: [archive] }),
    Status({ text: plan.format.toUpperCase() + ' · ' + total + ' 项检查' }),
    ...(plan.skipped?.length
      ? [
          Status({
            text:
              '原图模式 ' +
              (plan.mode || '未知') +
              ' · 不适用：' +
              plan.skipped.map((s) => s.title + '（' + s.reason + '）').join('、'),
          }),
        ]
      : []),
    groups,
  );
  function publish(step, index, label, report, items) {
    if (!live()) return;
    const outcome = imageOutcome(step, report, items, rawImage);
    const { state } = outcome;
    const indexed = identify(label, items, step.engine);
    const raw = JSON.stringify(report, null, 2);
    const directory = index + 1 + '-' + step.engine + '/';
    const card = imageResultCard({
      engine: step.engine,
      label,
      outcome,
      report,
      items: indexed,
      raw,
      link,
      openTool: () => openStep(step),
      onError: (error) => {
        if (current()) status(error.message, 'error');
      },
    });
    groups.append(card);
    for (const f of items) {
      const path = f.name
        .split('/')
        .map((part) =>
          part === '.' || part === '..'
            ? part.replaceAll('.', '%2E')
            : part.replace(/[%:\\]/g, (ch) => encodeURIComponent(ch)),
        )
        .join('/');
      files.push({ name: directory + 'files/' + path, bytes: f.bytes });
    }
    reportFiles.push({ name: directory + 'report.json', bytes: new TextEncoder().encode(raw) });
    reports.push(label + ' · ' + state + '\n' + raw);
    recording.publish(() => ({
      text: reports.join('\n\n'),
      files: files.map((f) => new File([f.bytes], f.name.replaceAll('/', '_'))),
    }));
    archive.disabled = false;
    resolved++;
    counts[outcome.kind]++;
    status('已处理 ' + resolved + '/' + total + ' 项检查 · ' + label);
  }
  async function local() {
    for (const [i, step] of localSteps.entries()) {
      if (!live()) return;
      let value;
      try {
        value = await runLocalImageCheck(step, original, buffer, signal);
      } catch (error) {
        value = { report: { status: 'error', error: error?.message || String(error) }, items: [] };
      }
      publish(step, plan.steps.length + i, step.title, value.report, value.items);
    }
  }
  async function remote() {
    if (!request) return '';
    try {
      const response = await request();
      let labels,
        finished = 0,
        end;
      for await (const event of events(response)) {
        if (!live()) return;
        if (end) throw Error('服务端在结束事件之后返回了多余数据。');
        if (event.type === 'plan') {
          if (labels || event.format !== plan.format || event.labels?.length !== plan.steps.length)
            throw Error('服务端检查计划不匹配。');
          labels = event.labels;
        } else if (event.type === 'start') {
          if (!labels || event.index !== finished || !plan.steps[event.index])
            throw Error('服务端检查计划顺序不正确。');
          status('已处理 ' + resolved + '/' + total + ' 项 · 正在检查 ' + labels[event.index]);
        } else if (event.type === 'result') {
          if (!labels || event.index !== finished || !plan.steps[event.index])
            throw Error('服务端返回项目顺序不正确。');
          const v = event.value;
          if (v.engine && v.engine !== plan.steps[event.index].engine)
            throw Error('服务端返回项目与原计划不一致。');
          publish(
            plan.steps[event.index],
            event.index,
            labels[event.index],
            v.result || { status: 'error', error: v.error || '分析引擎没有返回结果。' },
            (v.files || []).map((f) => ({ name: f.name, bytes: bytes(f.data) })),
          );
          finished++;
        } else if (event.type === 'end') {
          if (
            !labels ||
            event.finished !== finished ||
            event.total !== labels.length ||
            (finished < labels.length && !event.reason)
          )
            throw Error('服务端结果数量不完整。');
          end = event;
        } else throw Error('服务端返回了未知的检查事件。');
      }
      if (!end) throw Error('结果连接中断，已返回的项目仍可查看和下载。');
      return end.reason || '';
    } catch (error) {
      return error?.message || String(error);
    }
  }
  const [reason] = await Promise.all([remote(), local()]);
  if (live())
    status(
      surveySummary(counts, total - resolved, reason),
      reason || counts.error || counts.partial ? 'error' : counts.uncertain ? 'info' : 'success',
    );
}
