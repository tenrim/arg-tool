import { FORENSICS_OPTIONS } from '../../public/forensics/catalog.js';
import { rasterFormat } from '../../public/forensics/image-format.js';
import { xmpTrailerWarning } from '../../public/forensics/exiftool-output.js';

// Reuse the single-tool sandbox modes. Only inspect the originally submitted
// bytes. Never schedule a second inspection of any extracted file.
const encodings = FORENSICS_OPTIONS.strings.find((field) => field.key === 'encoding').choices;
const sizeOf = (value) => Buffer.byteLength(JSON.stringify(value));

function attachments(output) {
  const files = [];
  const walk = (node, depth = 0) => {
    if (!node || typeof node !== 'object' || depth > 12) return;
    for (const [tag, value] of Object.entries(node)) {
      if (typeof value === 'object') walk(value, depth + 1);
      if (typeof value !== 'string' || !value.startsWith('base64:')) continue;
      const bytes = Buffer.from(value.slice(7), 'base64');
      if (!bytes.length || bytes.toString('base64') !== value.slice(7)) continue;
      const extension = rasterFormat(bytes) || 'bin';
      const safe = tag.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 70);
      files.push({
        name: 'metadata/' + (files.length + 1) + '-' + safe + '.' + extension,
        data: value.slice(7),
      });
    }
  };
  const rows = JSON.parse(output);
  if (!Array.isArray(rows) || !rows.length) throw Error('元数据引擎未返回标签列表。');
  walk(rows);
  return files;
}

function extraFiles(value, mode, exported) {
  return value.files
    .filter((file) => !exported.includes(file))
    .map((file) => ({ ...file, name: 'logs/' + mode + '/' + file.name }));
}

function lines(output) {
  return (Array.isArray(output) ? output : String(output || '').split(/\r?\n/)).filter(Boolean);
}

// A GNU strings wide character must have a printable low byte and zero
// high bytes. Test all byte alignments before starting an additional sandbox.
const wide = {
  l: /(?:[\t -~]\0){4}/,
  b: /(?:\0[\t -~]){4}/,
  L: /(?:[\t -~]\0\0\0){4}/,
  B: /(?:\0\0\0[\t -~]){4}/,
};
export async function supplementImageReport(base, run, budget, signal, original) {
  if (!['exiftool', 'strings'].includes(base.engine) || base.result.status !== 'ok') return base;
  const result = { ...base.result };
  const value = { ...base, result, files: [...base.files] };
  const errors = [];
  // Keep the first pass even if an additional mode fails or its raw logs are too large.
  let remaining = budget - sizeOf(base) - 4096;
  let halted = false;
  async function mode(label, options, convert) {
    if (halted) return;
    signal.throwIfAborted();
    try {
      if (remaining <= 0) throw Error('汇总容量不足，可在单项工具中提取。');
      const extra = await run(options);
      if (!extra?.complete || !Array.isArray(extra.files))
        throw Error(extra?.error || '引擎未返回完整结果。');
      const note =
        options.mode === 'xmp' &&
        extra.result?.status === 'error' &&
        xmpTrailerWarning(
          extra.result,
          extra.files.map(({ name, data }) => ({ name, bytes: Buffer.from(data, 'base64') })),
          original,
        );
      if (extra.result?.status !== 'ok' && !note)
        throw Error(extra?.error || extra?.result?.error || '引擎未返回完整结果。');
      const extraData = convert(extra);
      const files = [
        ...extraFiles(extra, options.mode || options.encoding, extraData.items),
        ...extraData.items,
      ];
      const size = sizeOf(files) + sizeOf(extraData.text) + (note ? sizeOf(note) : 0);
      if (size > remaining) throw Error('完整输出超出剩余汇总容量，可在单项工具中提取。');
      remaining -= size;
      if (note) result.note = [result.note, note].filter(Boolean).join('\n');
      value.files.push(...files);
      return extraData.text;
    } catch (error) {
      if (signal.aborted) throw error;
      if (error?.code === 'ENGINE_UNAVAILABLE') halted = true;
      errors.push(label + '：' + (error?.message || String(error)));
    }
  }
  if (base.engine === 'exiftool') {
    const text = String(result.output || '');
    const names = [];
    // A plain metadata listing tells us whether there are binary values and/or XMP.
    if (/Binary data|ThumbnailImage|PreviewImage|JpgFromRaw|EmbeddedImage/i.test(text)) {
      const binary = await mode('二进制标签', { mode: 'binary' }, (extra) => {
        const items = attachments(extra.result.output);
        return { items, text: items.map((f) => f.name) };
      });
      if (binary) names.push(...binary);
    }
    if (
      /\bXMP\b|XMPToolkit/i.test(text) ||
      original.includes('<?xpacket') ||
      original.includes('<x:xmpmeta')
    ) {
      const raw = await mode('原始 XMP', { mode: 'xmp' }, (extra) => {
        const packet = extra.files.find((f) => f.name === 'metadata.xmp');
        if (!packet) throw Error('缺少原始 XMP 数据包。');
        const items = packet.data ? [packet] : [];
        return { items, text: items.map((f) => f.name) };
      });
      if (raw) names.push(...raw);
    }
    result['元数据附件'] = names.length
      ? names
      : errors.length
        ? '部分检查未完成。'
        : '未检出二进制附件或原始 XMP。';
  } else {
    const seen = new Set(lines(result.output).map((line) => line.trimStart()));
    const variants = [];
    const bytes = original.toString('latin1');
    for (const [encoding, label] of encodings) {
      if (encoding === 's' || (wide[encoding] && !wide[encoding].test(bytes))) continue;
      const rows = await mode(label, { encoding, minimum: 4, radix: 'x' }, (extra) => {
        const items = [];
        const found = lines(extra.result.output).filter((line) => {
          const key = line.trimStart();
          // The single-byte view can contain arbitrary non-UTF-8 bytes. Its
          // complete stdout is kept, even when omitted from the readable view.
          return !seen.has(key) && !line.includes('\ufffd');
        });
        return { items, text: found };
      });
      if (rows) {
        for (const row of rows) seen.add(row.trimStart());
        if (rows.length) variants.push('【' + label + '】\n' + rows.join('\n'));
      }
    }
    result['多编码字符串'] = variants.length
      ? variants
      : errors.length
        ? '部分检查未完成。'
        : '未检出其他可读字符串。';
    result.note =
      '十六进制偏移。单字节、16 位和 32 位大小端使用 GNU strings，宽字符模式提取以零字节补齐的可打印字符。相同偏移和内容只显示一次，完整输出见原始日志。';
    result.empty = !seen.size;
  }
  if (errors.length) {
    result.status = 'partial';
    result.error = errors.join('\n');
  }
  return value;
}
