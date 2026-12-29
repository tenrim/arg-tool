import { pngFeatures, rasterFormat } from './image-format.js';

// The pinned adapter treats every stderr message as an error. runner.py writes
// metadata.xmp only on exit 0. Cross-check it against stdout and the source PNG
// before accepting this one advisory. Leave the original report and logs intact.
export function xmpTrailerWarning(report, items, original) {
  if (
    report?.status !== 'error' ||
    !/^Warning: \[minor\] Trailer data after PNG IEND chunk - \.\.\/input\.[a-zA-Z0-9]{1,11}(?:\r?\n)?$/.test(
      report.error,
    ) ||
    !original?.length ||
    rasterFormat(original) !== 'png'
  )
    return '';
  const { end, pixels } = pngFeatures(original);
  const iend = [0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130];
  if (
    !pixels ||
    end >= original.length ||
    !iend.every((byte, i) => original[end - iend.length + i] === byte)
  )
    return '';
  const bytes = (name) => items.find((item) => item.name === name)?.bytes;
  const packet = bytes('metadata.xmp');
  const out = bytes('logs/01-stdout.bin');
  const err = bytes('logs/01-stderr.bin');
  if (
    !packet?.length ||
    packet.length !== out?.length ||
    !err?.length ||
    err.length > 256 ||
    new TextDecoder().decode(err) !== report.error ||
    !packet.every((byte, i) => byte === out[i])
  )
    return '';
  return (
    '原始 XMP 已保留（' +
    packet.length +
    ' 字节）。PNG 结束块后还有 ' +
    (original.length - end) +
    ' 字节，详见原始日志。'
  );
}
