import { zstegDisplayText, zstegFinding } from './zsteg-output.js';
import { xmpTrailerWarning } from './exiftool-output.js';

const states = {
  ok: ['检查完成', 'success'],
  notice: ['有提示', 'info'],
  empty: ['未检出', 'info'],
  uncertain: ['未能判定', 'info'],
  skipped: ['不适用', 'info'],
  error: ['检查失败', 'error'],
  partial: ['部分失败', 'error'],
};

// Steghide may print the passphrase rejection on stdout only. In that case
// the adapter's error field is empty. Never interpret silence as a negative.
function noSteghideData(error, items) {
  if (error) return error === 'steghide: could not extract any data with that passphrase!';
  const logs = items.filter(
    (f) => /^logs\/\d+-std(?:out|err)\.bin$/.test(f.name) && f.bytes.length,
  );
  const rejection =
    /^"input\.[a-z0-9]+":\r?\n[ \t]+format: (?:jpeg|bmp|wav|au)\r?\n[ \t]+capacity: \d+(?:\.\d+)? (?:Byte|KB|MB|GB)\r?\ncould not extract any data with that passphrase!$/i;
  return (
    logs.length > 0 &&
    logs.every(
      (f) =>
        f.name.endsWith('-stdout.bin') &&
        f.bytes.length < 1024 &&
        rejection.test(new TextDecoder().decode(f.bytes).trim()),
    )
  );
}

// The pinned OpenStego adapter tries AES128 and AES256. Its final error
// conflates several causes. Only distinguish this case when both attempts
// agree and there are no other diagnostics or extracted payloads.
function ambiguousOpenStego(error, items) {
  const diagnostic =
    'Embedded data is corrupt OR invalid password has been provided OR no algorithm found which can handle the given stego file';
  if (error.replace(/^Picked up JAVA_TOOL_OPTIONS: [^\r\n]*\r?\n/, '') !== diagnostic) return false;
  const attempts = new Set();
  for (const item of items) {
    if (item.name === 'results.json' || !item.bytes.length) continue;
    if (
      !/^logs\/0[12]-stderr\.bin$/.test(item.name) ||
      item.bytes.length > 1024 ||
      new TextDecoder().decode(item.bytes).trim() !== error
    )
      return false;
    attempts.add(item.name);
  }
  return attempts.size === 2;
}

export function imageOutcome(step, report, items = [], original) {
  if (step.engine === 'exiftool') {
    const message = step.options?.mode === 'xmp' ? xmpTrailerWarning(report, items, original) : '';
    // The combined card already renders its note alongside the full metadata.
    const summary = message || (report.status === 'ok' && report.note);
    if (summary)
      return { kind: 'notice', state: states.notice[0], tone: states.notice[1], summary, message };
  }
  const finding =
    step.engine === 'zsteg' &&
    step.options?.mode !== 'extract' &&
    zstegFinding(report, items, original);
  if (finding)
    return {
      kind: 'notice',
      state: states.notice[0],
      tone: states.notice[1],
      summary: finding.message,
      message: finding.message + '\n' + finding.text,
    };
  const error = String(report.error || '').trim();
  let kind = report.status === 'ok' ? 'ok' : 'error';
  let message = '';
  if (report.status === 'not_applicable') kind = 'skipped';
  else if (report.status === 'partial') kind = 'partial';
  else if (kind === 'error') {
    // Only known, explicit negative diagnostics may be reclassified.
    if (step.engine === 'jsteg' && error === 'jpeg does not contain hidden data') {
      kind = 'empty';
      message = '没有检测到 JSteg 数据。';
    } else if (step.engine === 'steghide' && noSteghideData(error, items)) {
      kind = 'empty';
      message = '使用当前口令未能提取数据，不能排除口令不匹配。';
    } else if (
      step.engine === 'outguess' &&
      /^(?:Reading \.\.\/input\.jpg\.{4}\r?\n)?(?:Extracting usable bits:\s+\d+ bits\r?\nSteg retrieve: seed: \d+, len: \d+\r?\n)?Extracted datalen is too long: \d+ > \d+$/.test(
        error,
      )
    ) {
      kind = 'empty';
      message = '当前参数下读出的长度超过可用容量，未提取到有效数据。';
    } else if (step.engine === 'openstego' && error === 'OpenStego needs a password to work.') {
      kind = 'skipped';
      message = '此检查需要提供口令。';
    } else if (
      step.engine === 'openstego' &&
      report.status === 'error' &&
      ambiguousOpenStego(error, items)
    ) {
      kind = 'uncertain';
      message = '两种模式均未能提取。可能是口令不匹配、数据损坏，或图片未使用支持的隐写方式。';
    } else if (
      step.engine === 'stegoveritas' &&
      /^(?:索引图请使用调色板索引分析|此位序算法需要 RGB／RGBA 原始图片)/.test(error)
    ) {
      kind = 'skipped';
      message = error;
    }
  } else if (
    step.engine === 'jpseek' &&
    typeof report.output === 'string' &&
    /^File not completely recovered\.?$/.test(report.output.trim())
  ) {
    // The pinned adapter intentionally keeps the partial file and reports "ok".
    // A JPEG with no JPHide payload can produce the same diagnostic and bytes.
    const length = items.find((f) => f.name === 'jpseek/jpseek.out')?.bytes.length;
    kind = 'uncertain';
    message = length
      ? `JPSeek 未能完整还原文件。已保留 ${length} 字节供核对，无法确认图片中是否有 JPHide 隐藏内容。`
      : 'JPSeek 未能完整还原文件，无法确认图片中是否有 JPHide 隐藏内容。';
  } else if (
    report.empty ||
    (step.engine === 'stegoveritas' && report['尾随字节数'] === 0) ||
    (step.engine === 'strings' && report.empty === undefined && report.output?.length === 0) ||
    (step.engine === 'jpseek' && report.output === 'Nothing done') ||
    (step.engine === 'zsteg' && /\[=\] nothing :\(\s*$/.test(zstegDisplayText(report.output || '')))
  ) {
    kind = 'empty';
    if (step.engine === 'jpseek') message = '未提取到有效文件。';
    if (step.engine === 'zsteg') message = '没有检测到匹配的位组合。';
  }
  const [state, tone] = states[kind];
  return { kind, state, tone, message };
}

export function surveySummary(counts, remaining, reason) {
  return (
    [
      '检查完成 ' + counts.ok + ' 项',
      '未检出 ' + counts.empty + ' 项',
      '不适用 ' + counts.skipped + ' 项',
      '检查失败 ' + counts.error + ' 项',
      ...(counts.uncertain ? ['未能判定 ' + counts.uncertain + ' 项'] : []),
      ...(counts.notice ? ['有提示 ' + counts.notice + ' 项'] : []),
      ...(counts.partial ? ['部分失败 ' + counts.partial + ' 项'] : []),
      '未执行 ' + remaining + ' 项',
    ].join('，') +
    '。' +
    (reason || '')
  );
}

// Group byte-identical artifacts only in the display. Preserve every original path,
// frame, report and diagnostic in downloads, ZIP files and notebook attachments.
function equalBytes(a, b) {
  if (a.byteLength !== b.byteLength) return false;
  for (let i = 0; i < a.byteLength; i++) if (a[i] !== b[i]) return false;
  return true;
}
export function artifactIndex(original) {
  const seen = new Map();
  const key = (bytes) =>
    bytes.length + ':' + bytes[0] + ':' + bytes[bytes.length >> 1] + ':' + bytes.at(-1);
  if (original?.length) seen.set(key(original), [{ bytes: original, label: '原图' }]);
  return (label, items, engine) =>
    items.map((item) => {
      const { name, bytes } = item;
      if (!bytes.length || /^(logs\/|results?\.json$|report\.json$)/.test(name)) return item;
      const id = key(bytes);
      const group = seen.get(id) || [];
      const source = group.find(
        (f) =>
          (f.label !== '原图' || ['foremost', 'pcrt', 'binwalk'].includes(engine)) &&
          equalBytes(f.bytes, bytes),
      );
      if (source) return { ...item, duplicate: source.label };
      group.push({ bytes, label: label + ' · ' + name });
      seen.set(id, group);
      return item;
    });
}
