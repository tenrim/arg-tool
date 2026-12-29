import { pngFeatures } from './image-format.js';

const barcode = { engine: 'barcode', title: '二维码与条形码识别', target: 'native:image-barcode' };
const animation = {
  engine: 'animation',
  title: '动图拆帧与帧延迟',
  target: 'native:video-animation',
};
const hideInfo = { engine: 'hideinfo', title: '化物为图隐藏文件', target: 'native:file-image' };

const transparent = {
  engine: 'transparent',
  title: '全透明像素的原始 RGB',
  target: 'native:image-planes',
};
const palette = {
  engine: 'palette',
  title: 'PNG 原始调色板与透明索引',
  target: 'native:image-steg',
};
const svg = { engine: 'svg', title: 'SVG 图层与结构检查', target: 'native:image' };

export function isSvg(bytes) {
  // Recognition only. The actual inspector requires a well-formed SVG namespace and no DTD.
  const head = new TextDecoder().decode(bytes.subarray(0, 8192));
  return /^\s*(?:<\?[^>]*\?>\s*|<!--[\s\S]*?-->\s*)*<(?:[\w.-]+:)?svg(?=[\s/>])/i.test(head);
}

export function localImagePlan(format, bytes) {
  if (format === 'svg') return [svg];
  const steps = [barcode];
  if (format === 'gif') steps.push(animation);
  if (format === 'png') {
    const info = pngFeatures(bytes);
    const end = info.end;
    if (info.animation) steps.push({ ...animation, end });
    steps.push(hideInfo);
    if (info.transparency || [4, 6].includes(bytes[25])) steps.push({ ...transparent, end });
    if (info.palette || bytes[25] === 3) steps.push({ ...palette, end });
  } else if (format === 'bmp') steps.push(hideInfo);
  return steps;
}
