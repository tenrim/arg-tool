// Classic TIFF IFD entries are 12 bytes. Width/height may be SHORT or LONG.
// Read the first directory only, before asking a decoder to allocate pixels.
export function tiffDirectory(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const little = bytes[0] === 73;
  const invalid = () => {
    throw Error('经典 TIFF 图片目录或尺寸无效。');
  };
  if (
    bytes.length < 8 ||
    (!little && bytes[0] !== 77) ||
    bytes[0] !== bytes[1] ||
    view.getUint16(2, little) !== 42
  )
    invalid();
  const directory = view.getUint32(4, little);
  if (directory < 8 || directory + 2 > bytes.length) invalid();
  const count = view.getUint16(directory, little);
  if (directory + 2 + count * 12 + 4 > bytes.length) invalid();
  const tags = new Map();
  for (let i = 0; i < count; i++) {
    const entry = directory + 2 + i * 12;
    const id = view.getUint16(entry, little);
    if (![256, 257, 259, 262, 273, 277, 279, 284, 338].includes(id)) continue;
    const type = view.getUint16(entry + 2, little);
    if ((type !== 3 && type !== 4) || view.getUint32(entry + 4, little) !== 1) continue;
    if (tags.has(id)) invalid();
    const offset = entry + 8;
    const value = type === 3 ? view.getUint16(offset, little) : view.getUint32(offset, little);
    tags.set(id, { value, offset, type });
  }
  const width = tags.get(256)?.value,
    height = tags.get(257)?.value;
  if (!width || !height || !Number.isSafeInteger(width * height)) invalid();
  return { width, height, little, tags };
}

// ExtraSamples=1 stores RGB multiplied by alpha. UTIF.toRGBA8 copies those
// bytes directly, even for LZW/Deflate. Only RGB + a single alpha qualifies.
export function hasAssociatedAlpha({ tags }) {
  return (
    tags.get(262)?.value === 2 &&
    tags.get(277)?.value === 4 &&
    tags.get(338)?.type === 3 &&
    tags.get(338).value === 1
  );
}

// A sample reader needs the stored values, even if a subsequent display
// conversion also needs straight RGB. Bypass normalization on a private
// decoder copy only. The caller keeps the original TIFF and its metadata.
export function storedTiffInput(buffer) {
  const directory = tiffDirectory(new Uint8Array(buffer));
  if (!hasAssociatedAlpha(directory)) return buffer;
  const copy = buffer.slice(0);
  new DataView(copy).setUint16(directory.tags.get(338).offset, 2, directory.little);
  return copy;
}

// Work on a decoded RGBA8 buffer owned by the caller. Use the same integer
// quotient as Pillow. No color can be inferred at alpha zero.
export function unassociateTiffPixels(pixels) {
  for (let i = 0; i < pixels.length; i += 4) {
    const alpha = pixels[i + 3];
    if (!alpha || alpha === 255) continue;
    for (let c = i; c < i + 3; c++)
      pixels[c] = Math.min(255, Math.floor((pixels[c] * 255) / alpha));
  }
  return pixels;
}

// Only for UTIF's newly encoded straight RGBA output. A user-supplied TIFF
// may legitimately carry associated alpha and must never be rewritten.
export function markStraightAlpha(buffer) {
  const bytes = new Uint8Array(buffer);
  const { little, tags } = tiffDirectory(bytes);
  const tag = tags.get(338);
  if (
    tags.get(262)?.value !== 2 ||
    tags.get(277)?.value !== 4 ||
    tag?.type !== 3 ||
    ![1, 2].includes(tag.value)
  )
    throw Error('TIFF 输出缺少有效的 RGBA 透明度标记。');
  new DataView(buffer).setUint16(tag.offset, 2, little);
  return buffer;
}

// UTIF.encodeImage writes one uncompressed interleaved RGBA8 strip. Verify
// the storage layout and read its recorded bounds instead of assuming the
// encoder's current byte offset. Only used on freshly encoded image data.
export function encodedTiffStrip(buffer) {
  const { width, height, tags } = tiffDirectory(new Uint8Array(buffer));
  const offset = tags.get(273)?.value,
    length = tags.get(279)?.value;
  if (
    tags.get(259)?.value !== 1 ||
    tags.get(284)?.value !== 1 ||
    !offset ||
    length !== width * height * 4 ||
    offset + length > buffer.byteLength
  )
    throw Error('TIFF 输出像素布局无效。');
  return { width, height, pixels: new Uint8Array(buffer, offset, length) };
}

// Chrome cannot read TIFF as an ImageBitmap. Reuse the local decoder used by
// Convert Image Format. Only the first image goes to pixel consumers. Keep the
// caller's File and bytes for subsequent metadata inspection and handoff.
export async function tiffToPng(buffer, maxPixels, signal) {
  signal?.throwIfAborted();
  const { width, height } = tiffDirectory(new Uint8Array(buffer));
  if (width * height > maxPixels)
    throw Error('TIFF 首图超过 ' + maxPixels / 1_000_000 + ' 百万像素。');
  const { acquireCyberChef, releaseCyberChef } = await import('./cyberchef-client.js');
  signal?.throwIfAborted();
  const client = acquireCyberChef();
  const abort = () => client.close(signal.reason);
  const timer = setTimeout(() => client.close(Error('TIFF 解码超时，请使用较小图片。')), 45000);
  signal?.addEventListener('abort', abort, { once: true });
  try {
    const { bytes } = await client.bake(buffer, [
      { op: 'Convert Image Format', args: ['PNG', 80, 'Auto', 1] },
    ]);
    signal?.throwIfAborted();
    return bytes;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
    releaseCyberChef(client);
  }
}
