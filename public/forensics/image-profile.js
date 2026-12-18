// Read the original container. A canvas would turn every mode, including indexed
// and grayscale inputs, into RGBA. Unknown modes must not be assumed to be RGB.
function jpegMode(bytes, view) {
  let at = 2;
  while (at < bytes.length && bytes[at] === 255) {
    while (bytes[at] === 255) at++;
    const tag = bytes[at++];
    if (tag === 0xda || tag === 0xd9 || at + 2 > bytes.length) break;
    if (tag === 1 || (tag >= 0xd0 && tag <= 0xd8)) continue;
    const size = view.getUint16(at);
    if (size < 2 || at + size > bytes.length) break;
    if (tag >= 0xc0 && tag <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(tag) && size >= 8) {
      return { 1: 'L', 3: 'RGB', 4: 'CMYK' }[bytes[at + 7]];
    }
    at += size;
  }
}

// Pillow treats a GIF palette mapping every index i to (i,i,i) as
// grayscale. The first frame may have a local table overriding the global one.
function gifMode(bytes) {
  if (bytes.length < 13) return;
  let at = 13;
  function table(flags) {
    if (!(flags & 128)) return 'L';
    const length = 3 * (2 << (flags & 7)),
      start = at;
    at += length;
    if (at > bytes.length) return;
    for (let i = 0; i < length; i++) if (bytes[start + i] !== Math.floor(i / 3)) return 'P';
    return 'L';
  }
  const global = table(bytes[10]);
  while (bytes[at] === 0x21) {
    at += 2;
    while (bytes[at]) at += 1 + bytes[at];
    at++;
  }
  if (bytes[at] !== 0x2c || at + 10 > bytes.length) return;
  at += 10;
  const flags = bytes[at - 1];
  return flags & 128 ? table(flags) : global;
}

function tiffMode(bytes, view) {
  if (bytes.length < 8) return;
  const little = bytes[0] === 73;
  const head = view.getUint32(4, little);
  if (head < 8 || head + 2 > bytes.length) return;
  const count = view.getUint16(head, little);
  if (head + 2 + count * 12 > bytes.length) return;
  let colour, channels, sampleDepth;
  for (let i = 0; i < count; i++) {
    const pos = head + 2 + i * 12;
    const tag = view.getUint16(pos, little);
    if (view.getUint16(pos + 2, little) !== 3 || view.getUint32(pos + 4, little) !== 1) continue;
    if (tag === 258) sampleDepth = view.getUint16(pos + 8, little);
    if (tag === 262) colour = view.getUint16(pos + 8, little);
    if (tag === 277) channels = view.getUint16(pos + 8, little);
  }
  if (colour === 3) return 'P';
  if (colour === 0 || colour === 1) {
    if (channels === 2) return 'LA';
    if (sampleDepth === 1 || sampleDepth === undefined) return '1';
    if (sampleDepth > 8) return sampleDepth + ' 位灰度';
    return 'L';
  }
  if (colour === 2) return channels === 4 ? 'RGBA' : channels === 3 ? 'RGB' : undefined;
  if (colour === 5) return 'CMYK';
}

function bmpMode(bytes, view) {
  if (bytes.length < 26) return;
  const info = view.getUint32(14, true);
  if (info !== 12 && (info < 40 || bytes.length < 30)) return;
  const depth = view.getUint16(info === 12 ? 24 : 28, true);
  if ([16, 24, 32].includes(depth)) return 'RGB';
  if (![1, 4, 8].includes(depth)) return;
  const colours = (info >= 40 && bytes.length >= 50 && view.getUint32(46, true)) || 2 ** depth;
  const stride = info === 12 ? 3 : 4;
  if (colours > 256 || 14 + info + colours * stride > bytes.length) return;
  for (let i = 0; i < colours; i++) {
    const offset = 14 + info + i * stride;
    const value = colours === 2 ? i * 255 : i;
    if (bytes[offset] !== value || bytes[offset + 1] !== value || bytes[offset + 2] !== value)
      return 'P';
  }
  return colours === 2 ? '1' : 'L';
}

export function imageMode(format, bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (format === 'png') {
    if (bytes[25] === 0 && bytes[24] === 1) return '1';
    if (bytes[25] === 0 && bytes[24] === 16) return '16 位灰度';
    return { 0: 'L', 2: 'RGB', 3: 'P', 4: 'LA', 6: 'RGBA' }[bytes[25]];
  }
  if (format === 'gif') return gifMode(bytes);
  if (format === 'jpeg') return jpegMode(bytes, view);
  if (format === 'tiff') return tiffMode(bytes, view);
  if (format === 'bmp') return bmpMode(bytes, view);
  if (format === 'webp' && bytes.length >= 21) {
    const chunk = view.getUint32(12);
    if (chunk === 0x56503858 && bytes[20] & 16) return 'RGBA';
    if (chunk === 0x5650384c && bytes.length >= 25 && bytes[24] & 16) return 'RGBA';
    return 'RGB';
  }
}
