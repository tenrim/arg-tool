import { encodePNG, pngSamples } from '../animation/core.js';
import { pngPalette } from '../png-palette.js';

const rgbHex = (rgba) =>
  '#' +
  rgba
    .slice(0, 3)
    .map((c) => c.toString(16).padStart(2, '0'))
    .join('');

function indexAt({ raw, stride, depth }, x, y) {
  const bit = x * depth;
  return (raw[y * stride + (bit >> 3)] >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
}

export function inspectPalette(bytes) {
  const palette = pngPalette(bytes);
  const { entries, transparency } = palette;
  const image = pngSamples(bytes);
  const indexed = image.colorType === 3;
  if (!entries.length)
    return { report: { status: 'ok', empty: true, output: palette.note }, items: [] };
  if ([0, 4].includes(image.colorType)) throw Error('灰度 PNG 不应含 PLTE 调色板。');
  if (indexed) {
    if (transparency?.length > entries.length || entries.length > 2 ** image.depth)
      throw Error('调色板与透明度表或索引位深不符。');
    for (const entry of entries) entry.pixels = 0;
    for (let y = 0; y < image.height; y++)
      for (let x = 0; x < image.width; x++) {
        const entry = entries[indexAt(image, x, y)];
        if (!entry) throw Error('像素索引超出原始 PLTE 范围。');
        entry.pixels++;
      }
  }
  const groups = new Map();
  const width = Math.min(16, entries.length) * 20,
    height = Math.ceil(entries.length / 16) * 20;
  const swatches = new Uint8Array(width * height * 4);
  for (const { index, rgba } of entries) {
    const key = rgbHex(rgba);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(index);
    for (let j = 0; j < 20; j++)
      for (let i = 0; i < 20; i++) {
        const pos = ((Math.floor(index / 16) * 20 + j) * width + (index % 16) * 20 + i) * 4;
        swatches.set(rgba, pos);
        swatches[pos + 3] = 255;
      }
  }
  const rows = entries.map(
    ({ index, rgba, pixels }) =>
      index + '  ' + rgbHex(rgba) + '  α=' + rgba[3] + (indexed ? '  ' + pixels + ' 像素' : ''),
  );
  const list = (predicate) =>
    entries
      .filter(predicate)
      .map((e) => e.index)
      .join('、') || '无';
  const items = [
    { name: 'palette.png', bytes: encodePNG(swatches, width, height) },
    { name: 'PLTE.bin', bytes: Uint8Array.from(entries.flatMap((e) => e.rgba.slice(0, 3))) },
  ];
  if (transparency) items.push({ name: 'tRNS.bin', bytes: Uint8Array.from(transparency) });
  return {
    report: {
      status: 'ok',
      output: rows.join('\n'),
      颜色数: entries.length,
      ...(indexed
        ? {
            全透明索引: list((e) => e.rgba[3] === 0),
            半透明索引: list((e) => e.rgba[3] > 0 && e.rgba[3] < 255),
            默认图未使用的索引: list((e) => !e.pixels),
          }
        : {}),
      同色索引:
        [...groups.values()]
          .filter((g) => g.length > 1)
          .map((g) => g.join('、'))
          .join(' / ') || '无',
      note:
        (indexed ? '按默认图像统计，含透明像素。' : '真彩色 PNG 的建议调色板，不代表像素索引。') +
        '色卡按原始索引排列，显示不透明 RGB。重复和未使用的颜色也可能来自正常导出。',
      palette,
    },
    items,
  };
}

// Read the original samples, including alpha's low byte in 16-bit PNGs.
// Canvas conversion can irreversibly zero the colour channels at alpha=0.
export function inspectTransparentPixels(bytes) {
  const image = pngSamples(bytes);
  const { width, height, colorType, depth, raw, stride, bits } = image;
  const { entries, transparency } = pngPalette(bytes);
  const indexed = colorType === 3,
    gray = colorType === 0 || colorType === 4;
  const step = depth === 16 ? 2 : 1;
  const key = transparency && !indexed ? new DataView(Uint8Array.from(transparency).buffer) : null;
  if (
    (indexed && transparency?.length > entries.length) ||
    (key && (key.byteLength !== (gray ? 2 : 6) || ![0, 2].includes(colorType)))
  )
    throw Error('PNG 的 tRNS 长度或颜色类型无效。');
  const preview = new Uint8Array(width * height * 4);
  const colours = new Uint8Array(width * height * 3 * step);
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const sample = (p) => (step === 2 ? view.getUint16(p) : raw[p]);
  let count = 0,
    nonzero = 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const pos = y * stride + Math.floor((x * bits) / 8);
      let r, g, b;
      if (indexed) {
        const entry = entries[indexAt(image, x, y)];
        if (!entry) throw Error('像素索引超出原始 PLTE 范围。');
        if (entry.rgba[3] !== 0) continue;
        [r, g, b] = entry.rgba;
      } else {
        if ((colorType === 4 || colorType === 6) && sample(pos + (gray ? 1 : 3) * step) !== 0)
          continue;
        r = depth < 8 ? indexAt(image, x, y) : sample(pos);
        g = gray ? r : sample(pos + step);
        b = gray ? r : sample(pos + step * 2);
        if (colorType === 0 || colorType === 2) {
          if (
            !key ||
            r !== key.getUint16(0) ||
            (!gray && (g !== key.getUint16(2) || b !== key.getUint16(4)))
          )
            continue;
        }
        if (depth < 8) r = g = b = (r * 255) / ((1 << depth) - 1);
      }
      if (r || g || b) nonzero++;
      const dst = (y * width + x) * 4;
      for (const [j, c] of [r, g, b].entries()) {
        const at = (count * 3 + j) * step;
        if (step === 2) colours[at] = c >> 8;
        colours[at + step - 1] = c;
        preview[dst + j] = colours[at];
      }
      preview[dst + 3] = 255;
      count++;
    }
  const report = {
    status: 'ok',
    empty: !nonzero,
    output: nonzero ? '已显现全透明像素中的颜色。' : '未发现带非零颜色的全透明像素。',
    全透明像素: count,
    非零颜色像素: nonzero,
    note:
      '仅检查原始 PNG 默认图，不含半透明像素。' +
      (nonzero
        ? '按从上到下、从左到右的顺序导出 RGB，' +
          (step === 2 ? '每通道 16 位大端，预览取高 8 位。' : '每通道 8 位。') +
          '残留颜色也可能来自正常抠图。'
        : ''),
  };
  return {
    report,
    items: nonzero
      ? [
          { name: 'transparent-rgb.png', bytes: encodePNG(preview, width, height) },
          {
            name: step === 2 ? 'transparent-rgb16be.bin' : 'transparent-rgb.bin',
            bytes: colours.slice(0, count * 3 * step),
          },
        ]
      : [],
  };
}
