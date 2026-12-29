import pixelmatch from '../vendor/round2/pixelmatch.js';
import chroma from '../vendor/round2/chroma.js';
export function compareImages(a, b, width, height, mode, opacity = 0.5, threshold = 0.1) {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width * height > 8000000 ||
    a.length !== width * height * 4 ||
    b.length !== a.length
  )
    throw Error('两张图必须尺寸一致，且各不超过 800 万像素。');
  if (!['overlay', 'difference', 'xor', 'perceptual'].includes(mode)) throw Error('未知比较方式。');
  if (
    !Number.isFinite(opacity) ||
    opacity < 0 ||
    opacity > 1 ||
    !Number.isFinite(threshold) ||
    threshold < 0 ||
    threshold > 1
  )
    throw Error('比例与阈值需在 0–1 之间。');
  const pixels = new Uint8ClampedArray(a.length);
  let changed = 0;
  if (mode === 'perceptual')
    changed = pixelmatch(a, b, pixels, width, height, { threshold, includeAA: true });
  else
    for (let i = 0; i < a.length; i += 4) {
      let diff = false;
      for (let c = 0; c < 3; c++) {
        const av = Math.round((a[i + c] * a[i + 3]) / 255 + 255 - a[i + 3]),
          bv = Math.round((b[i + c] * b[i + 3]) / 255 + 255 - b[i + 3]);
        pixels[i + c] =
          mode === 'overlay'
            ? av * (1 - opacity) + bv * opacity
            : mode === 'xor'
              ? av ^ bv
              : Math.abs(av - bv);
        if (av !== bv) diff = true;
      }
      pixels[i + 3] = 255;
      if (diff) changed++;
    }
  return { pixels, changed, total: width * height };
}
export function colorValues(rgba) {
  if (rgba.length !== 4 || rgba.some((n) => !Number.isInteger(n) || n < 0 || n > 255))
    throw Error('颜色通道需为 0–255。');
  const color = chroma(rgba.slice(0, 3)),
    fmt = (values) => values.map((n) => (Number.isFinite(n) ? n.toFixed(2) : '无定义')).join(', ');
  return `HEX ${color.hex()}\nRGB ${rgba.slice(0, 3).join(', ')} · Alpha ${(rgba[3] / 255).toFixed(3)}\nHSL ${fmt(color.hsl().slice(0, 3))}\nHSV ${fmt(color.hsv())}\nLab ${fmt(color.lab())}\nCMYK ${fmt(color.cmyk())}`;
}
