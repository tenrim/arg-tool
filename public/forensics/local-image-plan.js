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

function pngFeatures(bytes) {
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
