// The pinned AperiSolve adapter splits stdout on LF. zsteg also starts
// each scan combination with a terminal carriage return, even without a hit.
export function zstegDisplayText(value) {
  const text = Array.isArray(value) ? value.join('\n') : value;
  return text
    .replace(/^\r(?!\n)/, '')
    .replace(/\r\n|\n\r|\r/g, '\n')
    .trimEnd();
}

// The pinned adapter flags any stderr as a failure. Its IEND warning may accompany
// a real scan. Keep the upstream status and raw logs; never infer a successful exit.
export function zstegFinding(report, items, original) {
  if (report.status !== 'error' || !original?.byteLength) return null;
  const match =
    /^\[\?\] (\d+) bytes? of extra data after image end \(IEND\), offset = 0x([\da-f]+)$/i.exec(
      String(report.error || '').trim(),
    );
  if (!match) return null;
  const count = Number(match[1]),
    offset = Number.parseInt(match[2], 16);
  const end = [0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130];
  if (
    !count ||
    offset < end.length ||
    offset + count !== original.byteLength ||
    !end.every((byte, i) => original[offset - end.length + i] === byte)
  )
    return null;
  const read = (name) => {
    const file = items.find((f) => f.name === 'logs/01-' + name + '.bin');
    return file ? new TextDecoder().decode(file.bytes) : '';
  };
  if (read('stderr').trim() !== match[0]) return null;
  const text = zstegDisplayText(read('stdout'));
  if (
    !/^extradata:\d+\s*\.\./m.test(text) ||
    /PNG::NotSupported|Traceback \(most recent call last\)/.test(text)
  )
    return null;
  return {
    message:
      'PNG 结束块后还有 ' +
      count +
      ' 字节，起点 0x' +
      match[2] +
      '。扫描已返回内容，原始提示保留在日志中。',
    text,
  };
}
