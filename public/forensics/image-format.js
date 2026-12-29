export function rasterFormat(bytes) {
  const starts = (...prefix) => prefix.every((value, i) => bytes[i] === value);
  const ascii = (offset, length) => String.fromCharCode(...bytes.subarray(offset, offset + length));
  if (starts(137, 80, 78, 71, 13, 10, 26, 10)) return 'png';
  if (starts(255, 216, 255)) return 'jpeg';
  if (['GIF87a', 'GIF89a'].includes(ascii(0, 6))) return 'gif';
  if (ascii(0, 2) === 'BM') return 'bmp';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return 'webp';
  if (starts(73, 73, 42, 0) || starts(77, 77, 0, 42)) return 'tiff';
  return '';
}

// Stop at the first actual IEND chunk. Its byte sequence can also occur inside
// a data block, or again in an appended file.
export function pngFeatures(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const features = { end: bytes.byteLength };
  for (let i = 8; i + 12 <= bytes.length;) {
    const size = view.getUint32(i);
    if (size > bytes.length - i - 12) break;
    const type = view.getUint32(i + 4);
    if (type === 0x6163544c && size === 8 && !features.pixels) features.animation = true;
    if (type === 0x504c5445) features.palette = true;
    if (type === 0x74524e53) features.transparency = true;
    if (type === 0x49444154) features.pixels = true;
    i += size + 12;
    if (type === 0x49454e44) {
      features.end = i;
      break;
    }
  }
  return features;
}
