export function pngPalette(bytes) {
  if (bytes[0] !== 137 || bytes[1] !== 80 || bytes[2] !== 78 || bytes[3] !== 71)
    throw Error('原文件不是 PNG');
  let rgb, alpha;
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let at = 8; at + 12 <= bytes.length;) {
    const n = d.getUint32(at);
    if (n > bytes.length - at - 12) throw Error('PNG 数据块越界');
    const name = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    if (name === 'PLTE') {
      if (rgb || !n || n % 3 || n > 768) throw Error('无效 PNG 调色板');
      rgb = bytes.subarray(at + 8, at + 8 + n);
    }
    if (name === 'tRNS') {
      if (alpha || !n || n > 256) throw Error('无效 PNG 透明度表');
      alpha = bytes.subarray(at + 8, at + 8 + n);
    }
    if (name === 'IEND') break;
    at += 12 + n;
  }
  if (!rgb)
    return {
      entries: [],
      transparency: alpha ? Array.from(alpha) : null,
      note: '原始 PNG 没有 PLTE 调色板，不从解码后颜色猜造调色板。',
    };
  return {
    colourType: bytes[25],
    transparency: alpha ? Array.from(alpha) : null,
    entries: Array.from({ length: rgb.length / 3 }, (_, i) => ({
      index: i,
      rgba: [...rgb.subarray(i * 3, i * 3 + 3), bytes[25] === 3 ? (alpha?.[i] ?? 255) : 255],
    })),
  };
}
