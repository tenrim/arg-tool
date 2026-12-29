import { prepareZXingModule, readBarcodes } from './vendor/hunt/zxing/index.js';
const overrides = {
  locateFile: (path) => new URL('./vendor/hunt/zxing/' + path, import.meta.url).href,
};
export async function scanBarcodes(image, options = {}) {
  prepareZXingModule({ overrides });
  const settings = { tryHarder: true, tryInvert: true, ...options };
  let rows = await readBarcodes(image, settings);
  if (rows.length) return rows;
  // ZXing reads luminance from the color channels. A black symbol on a
  // transparent black background has contrast only after compositing.
  const { data, width, height } = image;
  let i = 3;
  while (i < data.length && data[i] === 255) i += 4;
  if (i >= data.length) return rows;
  const composite = new ImageData(width, height);
  for (const background of [255, 0]) {
    for (let p = 0; p < data.length; p += 4) {
      const alpha = data[p + 3];
      for (let c = 0; c < 3; c++)
        composite.data[p + c] = (data[p + c] * alpha + background * (255 - alpha)) / 255;
      composite.data[p + 3] = 255;
    }
    rows = await readBarcodes(composite, settings);
    if (rows.length) break;
  }
  return rows;
}
