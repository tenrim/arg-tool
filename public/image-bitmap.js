// A Canvas round trip and even VideoFrame.copyTo({ format: 'RGBA' }) can
// premultiply semi-transparent colors and erase RGB under alpha zero. Keep
// unassociated pixels by copying the native layout and swizzling it ourselves.
async function straightPixels(bitmap) {
  if (typeof VideoFrame === 'undefined') return null;
  let frame;
  try {
    frame = new VideoFrame(bitmap, { timestamp: 0 });
    const format = frame.format;
    if (!['BGRA', 'RGBA', 'BGRX', 'RGBX'].includes(format)) return null;
    const pixels = new Uint8ClampedArray(bitmap.width * bitmap.height * 4);
    if (frame.allocationSize() !== pixels.byteLength) return null;
    await frame.copyTo(pixels);
    if (format.startsWith('B')) {
      for (let i = 0; i < pixels.length; i += 4) {
        const blue = pixels[i];
        pixels[i] = pixels[i + 2];
        pixels[i + 2] = blue;
      }
    }
    if (format.endsWith('X')) for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255;
    return pixels;
  } catch (error) {
    if (!['TypeError', 'NotSupportedError'].includes(error.name)) throw error;
    return null;
  } finally {
    frame?.close();
  }
}

export async function webpPixels(file, { signal, maxPixels = 8_000_000 } = {}) {
  const bitmap = await createImageBitmap(file, {
    imageOrientation: 'none',
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  });
  try {
    signal?.throwIfAborted();
    const { width, height } = bitmap;
    if (width * height > maxPixels) throw Error('图片超过 ' + maxPixels / 1_000_000 + ' 百万像素');
    const raw = await straightPixels(bitmap);
    if (raw) return { pixels: raw, width, height };
    // Browsers without WebCodecs still have their native WebP decoder.
    const context = new OffscreenCanvas(width, height).getContext('2d');
    context.drawImage(bitmap, 0, 0);
    return { pixels: context.getImageData(0, 0, width, height).data, width, height };
  } finally {
    bitmap.close();
  }
}
