import { rasterFormat } from '../forensics/image-format.js';
import { webpPixels } from '../image-bitmap.js';
import {
  encodedTiffStrip,
  hasAssociatedAlpha,
  markStraightAlpha,
  storedTiffInput,
  tiffDirectory,
  unassociateTiffPixels,
} from '../image-tiff.js';
import { checkImageSize } from './limits.js';

// GCHQ/CyberChef 11b86fec src/core/lib/QRCode.mjs:75–106. Let the
// pinned qr-image encoder choose the actual version and data mode, including
// error correction and margin. The probe is at most 305 x 305 pixels.
async function generateCode(input, args, original) {
  const [format, size, margin, correction] = args;
  const bytes = new TextEncoder().encode(input).byteLength;
  checkImageSize('Generate QR Code', args, bytes);
  if (format === 'PNG' && size > 1) {
    const probe = await original(input, ['PNG', 1, margin, correction]);
    if (rasterFormat(new Uint8Array(probe)) !== 'png' || probe.byteLength < 24)
      throw Error('无法确认二维码矩阵尺寸。');
    const header = new DataView(probe);
    const width = header.getUint32(16),
      height = header.getUint32(20);
    if (width !== height) throw Error('二维码矩阵尺寸无效。');
    checkImageSize('Generate QR Code', args, bytes, [width * size, height * size]);
  }
  return original(input, args);
}

// The bundled Jimp TIFF plug-in does not declare hasAlpha. Its getBuffer()
// composites transparent pixels onto black before handing the array to UTIF.
// Read Jimp's lossless RGBA output for the same operation to preserve those
// colors, including any hidden by alpha zero. Do not touch the original file.
const lossless = ['PNG', 80, 'None', 1];
async function decodedRGBA(input, original, width, height, maxPixels = 8_000_000) {
  const { pngSamples } = await import('../animation/core.js');
  const png = await original(input, lossless);
  const decoded = pngSamples(new Uint8Array(png), 1, 1, { maxPixels });
  if (
    decoded.depth !== 8 ||
    decoded.colorType !== 6 ||
    decoded.width !== width ||
    decoded.height !== height
  )
    throw Error('TIFF 与原始 RGBA 像素尺寸不一致。');
  return decoded.raw;
}

async function encodeTiff(input, args, original) {
  const output = markStraightAlpha(await original(input, args));
  const { width, height, pixels } = encodedTiffStrip(output);
  for (let i = 3; i < pixels.length; i += 4) {
    if (pixels[i] === 255) continue;
    pixels.set(await decodedRGBA(input, original, width, height));
    break;
  }
  return output;
}

// The bundled Jimp has no WebP decoder. Decode the source frame locally;
// never substitute a modified shared view or re-encode a metadata operation.
export async function runImageOperation(image, name, input, args, original) {
  if (name === 'Generate QR Code') return generateCode(input, args, original);
  const format = input instanceof ArrayBuffer && rasterFormat(new Uint8Array(input));
  if (format === 'webp') {
    const { pixels, width, height } = await webpPixels(new Blob([input], { type: 'image/webp' }));
    checkImageSize(name, args, input.byteLength, [width, height]);
    // Use the original Generate Image RGBA -> PNG path (scale 1). No new
    // image library, user-visible recipe step or replacement of original bytes.
    input = await new image['Generate Image']().run(pixels.buffer, ['RGBA', 1, width]);
  }
  if (name === 'Convert Image Format') {
    if (format === 'tiff') {
      const directory = tiffDirectory(new Uint8Array(input));
      if (hasAssociatedAlpha(directory)) {
        const { width, height } = directory;
        // Keep the larger first-frame budget used by local barcode checks.
        const { encodePNG } = await import('../animation/core.js');
        const rgba = await decodedRGBA(input, original, width, height, 16_000_000);
        input = encodePNG(unassociateTiffPixels(rgba), width, height).buffer;
      }
    }
    if (args[0] === 'TIFF') return encodeTiff(input, args, original);
  } else if (
    format === 'tiff' &&
    !['Extract LSB', 'Extract RGBA', 'Parse QR Code', 'Split Colour Channels'].includes(name)
  ) {
    // Transforms normally re-encode in the input format. Use PNG for the
    // intermediate so Jimp cannot pre-composite the transformed colors.
    const converter = new image['Convert Image Format']();
    const source = name === 'View Bit Plane' ? storedTiffInput(input) : input;
    const png = await converter.run(source, lossless);
    const transformed = await original(png, args);
    return converter.run(transformed, ['TIFF', 80, 'Auto', 1]);
  }
  return original(input, args);
}
