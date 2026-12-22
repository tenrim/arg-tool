import { byteCodec } from './byte-engine.js';
import { encodeText, decodeText } from './charset.js';
import { requireCodec, utf8, strictText, hexOf, printable, parseHex } from './bits.js';
import { multiFormats } from './multibase.js';
import { bitString } from './byte-io.js';
import { variants128 } from './options.js';
import { embedPadding, paddingReport } from './padding.js';
import { variationRuns } from './emoji.js';
import { inferredStride, rpuntaieFile, read128Input } from './blocks128.js';

function decimalBytes(s) {
  requireCodec(/^\d{1,4096}$/.test(s), '请输入不超过 4096 位的十进制非负整数。');
  const hex = BigInt(s).toString(16);
  return parseHex(hex.padStart(Math.ceil(hex.length / 4) * 4, '0'));
}
function addressBytes(s) {
  const parts = s.split('.');
  requireCodec(
    parts.length === 4 && parts.every((p) => /^(?:0|[1-9]\d{0,2})$/.test(p) && Number(p) < 256),
    'IPv4 需要 4 个 0～255 的十进制数。',
  );
  return Uint8Array.from(parts, Number);
}
function optionsFor(id, options) {
  const o = { ...options };
  if (id === 'custom-base' && o.padType) {
    if (o.padType === 'custom') requireCodec(o.padding, '请填写自定义填充符。');
    else o.padding = o.padType === 'auto' ? '=' : '';
  }
  return o;
}
function decodeOutput(id, bytes, o) {
  requireCodec(bytes.length, '当前材料只读到 0 字节，请检查是否只粘贴了前缀、换行或长度标记。');
  let text;
  if (id === 'proquint' && o.quantity === 'ip') {
    requireCodec(bytes.length === 4, 'IPv4 地址需要两个 Proquint 词。');
    text = bytes.join('.');
  } else if (id === 'proquint' && o.quantity === 'number') {
    requireCodec(bytes.length > 0 && bytes.length <= 1702, '十进制转换最多 851 个词。');
    text = String(BigInt('0x' + hexOf(bytes).replaceAll(' ', '')));
  } else {
    try {
      text = decodeText(
        bytes,
        id === 'family-names' || (id === 'ccc-cipher' && o.cccMode === 'digits')
          ? 'utf-8'
          : o.charset,
      );
    } catch (e) {
      if (e.code !== 'INPUT_INVALID') throw e;
    }
  }
  const binary =
    text === undefined || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u.test(text);
  return {
    text: binary ? hexOf(bytes) : text,
    bytes,
    binary,
    note:
      bytes.length +
      ' 字节' +
      (binary ? ' · 非可打印文本，已按十六进制显示，下载保留原字节。' : ''),
  };
}
async function compare128(text, o) {
  const matches = [];
  for (const [variant, label] of variants128) {
    if (variant === 'custom' && !o.alphabet) continue;
    try {
      const chunk = inferredStride(text, variant, o.chunk);
      if (!chunk) continue;
      const bytes = await byteCodec('base128', text, true, { ...o, chunk, variant });
      if (!bytes.length) continue;
      const description =
        label +
        (['latin', 'greek', 'cyrillic', 'raw', 'custom'].includes(variant)
          ? '（块长 ' + chunk + '）'
          : '');
      const same = matches.find(
        (x) => x.bytes.length === bytes.length && x.bytes.every((b, i) => b === bytes[i]),
      );
      if (same) same.labels.push(description);
      else matches.push({ bytes, variant, chunk, labels: [description] });
    } catch (e) {
      if (e.code !== 'INPUT_INVALID') throw e;
    }
  }
  requireCodec(matches.length, '没有符合格式的结果，请检查块长、字表及文件是否被改写。');
  const details = matches
    .map(
      ({ bytes, labels }) =>
        labels.join('、') +
        ' · ' +
        bytes.length +
        ' 字节\n' +
        (printable(bytes.slice(0, 256)) ?? hexOf(bytes, 128)) +
        (bytes.length > 256 ? '…' : ''),
    )
    .join('\n\n');
  if (matches.length === 1)
    return {
      ...decodeOutput('base128', matches[0].bytes, o),
      details,
      variant: matches[0].variant,
      chunk: matches[0].chunk,
    };
  return {
    text: details,
    note: '找到 ' + matches.length + ' 种不同的字节结果。请点选一种，核对原文后再保存。',
    alternatives: matches.map((m) => [m.variant, m.labels.join('、'), m.chunk]),
  };
}
function pad(text, decode, o) {
  if (decode) return paddingReport(text, o);
  const secret = o.secret || '';
  const bits =
    o.secretMode === 'bits'
      ? secret.replace(/\s/g, '')
      : bitString(o.secretMode === 'hex' ? parseHex(secret) : utf8(secret));
  return embedPadding(text, bits, o.format);
}

export async function convertBytes(id, input, decode = false, options = {}) {
  const o = optionsFor(id, options);
  if (id === 'base-padding')
    return pad(typeof input === 'string' ? input : strictText(input), decode, o);
  if (decode) {
    const file = id === 'base128' ? read128Input(input, o) : null;
    let text = file?.text ?? (typeof input === 'string' ? input : strictText(input));
    // Interior spaces are significant Base45 digits. Only trim the envelope.
    if (id === 'multibase' || id === 'proquint') text = text.trim();
    if (file?.iso) {
      const bytes = await byteCodec(id, text, true, { variant: file.variant, chunk: file.chunk });
      const result = decodeOutput(id, bytes, o);
      return {
        ...result,
        variant: file.variant,
        chunk: file.chunk,
        note: '按文件头读取 ISO-8859-' + file.iso + ' · ' + result.note,
      };
    }
    if (id === 'base128' && o.variant === 'auto') return compare128(text, o);
    const bytes = await byteCodec(id, text, true, o);
    const result = decodeOutput(id, bytes, o);
    if (id === 'emoji-variation') {
      const runs = variationRuns(text);
      result.details =
        '选择符段（序号、起始码点位置、字节数）\n' +
        runs.map((s, i) => [i + 1, s.offset + 1, s.bytes.length].join('\t')).join('\n');
    }
    if (id === 'multibase') {
      const match = multiFormats.find(([p]) => text.startsWith(p));
      result.prefix = match[0];
      result.note = match[1] + ' · ' + result.note;
    }
    return result;
  }
  let bytes = input;
  if (typeof input === 'string') {
    if (id === 'proquint' && o.quantity === 'number') bytes = decimalBytes(input.trim());
    else if (id === 'proquint' && o.quantity === 'ip') bytes = addressBytes(input.trim());
    else
      bytes = encodeText(
        input,
        id === 'family-names' || (id === 'ccc-cipher' && o.cccMode === 'digits')
          ? 'utf-8'
          : o.charset,
      );
  }
  requireCodec(
    !(id === 'proquint' && o.quantity && o.quantity !== 'bytes' && typeof input !== 'string'),
    '整数及 IPv4 模式需要直接输入文字。',
  );
  requireCodec(bytes.length, '输入未包含有效数据字节。');
  const text = await byteCodec(id, bytes, false, o);
  requireCodec(text.length, '当前输入未包含可编码的符号。');
  const raw = utf8(text);
  const controls = /[\u0000-\u001f\u007f]/.test(text);
  const blocks = id === 'base128' ? rpuntaieFile(text, o.variant || 'latin', o.chunk) : undefined;
  return {
    text,
    bytes: raw,
    blocks,
    inputLength: bytes.length,
    note:
      bytes.length +
      ' 原始字节 · ' +
      raw.length +
      ' 编码字节（UTF-8）' +
      (controls ? ' · 有换行或控制字符，建议下载保存。' : ''),
    details: controls ? '转义预览（下载文件不含额外引号）\n' + JSON.stringify(text) : '',
  };
}
