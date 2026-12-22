import { CODEC_TASKS } from '../puzzle-codecs/catalog.js';
import { detectCodecs } from '../puzzle-codecs/recognition.js';
import { workerJob } from './worker-job.js';

const url = new URL('../puzzle-codecs/worker.js', import.meta.url);
const manual = new Set(['custom-base', 'base36-bytes']);

// One syntax pass per node. Never retain the whole graph or any worker results here.
export function codecAdapters(runJob = workerJob) {
  let previous, proposals;
  function inspect({ text }, id) {
    if (previous !== text) {
      proposals = detectCodecs(text);
      previous = text;
    }
    return proposals.get(id);
  }
  return CODEC_TASKS.map(({ id, title }) => ({
    id: 'codec/' + id,
    title,
    capabilityId: 'native:' + id,
    mode: 'local',
    accepts: ['text'],
    ...(manual.has(id)
      ? {
          condition:
            id === 'custom-base'
              ? '请在已知编码中填写题目的字表与转换规则。'
              : '请在已知编码中选择 Base36 字节编码，避免把普通字词当作数据。',
          suggest: () => [],
        }
      : {
          matches: (input) => !!inspect(input, id),
          suggest: (input) => inspect(input, id) || [],
        }),
    async run({ text }, params, ctx) {
      const value = await runJob(url, { kind: 'clue', id, text, params }, ctx);
      return {
        artifact:
          value.binary && value.bytes
            ? { type: 'bytes', bytes: value.bytes }
            : { type: 'text', text: value.text },
        eligible: value.eligible !== false,
        observation: !!value.observation,
        hypothesis: !!params.weak,
        evidence: {
          kind: 'executed',
          message: value.message || title + '已按所选规则读取。',
          options: value.options || params.options || {},
        },
      };
    },
  }));
}
