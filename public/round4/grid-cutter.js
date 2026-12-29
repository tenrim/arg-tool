import {
  section,
  input,
  field,
  canvas,
  png,
  archive,
  action,
  download,
  node,
} from '../material-tools/panel.js';
import { animationClient } from '../animation/client.js';
export function gridCutter(adopt) {
  const file = input('file', '', { accept: 'image/png,image/jpeg,image/webp,image/gif' }),
    rows = input('number', 3, { min: 1, max: 40 }),
    columns = input('number', 3, { min: 1, max: 40 });
  const s = section('按网格切分图片', '预览并切分', async (ctx) => {
    const f = file.files[0],
      r = Number(rows.value),
      c = Number(columns.value);
    if (!f || f.size > 32 * 1024 * 1024) throw Error('请选择 32 MB 以内的图片。');
    if (![r, c].every((v) => Number.isInteger(v) && v > 0) || r * c > 40)
      throw Error('请使用正整数行列数，最多 40 张碎片。');
    const header = new Uint8Array(await f.slice(0, 8).arrayBuffer());
    const isPNG = [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => header[i] === v);
    let grid;
    if (isPNG) {
      const bytes = await f.arrayBuffer();
      ctx.check();
      const client = animationClient();
      const cancel = () => client.cancel();
      ctx.signal.addEventListener('abort', cancel, { once: true });
      try {
        grid = await client.run('png-grid', { bytes, rows: r, columns: c });
      } finally {
        ctx.signal.removeEventListener('abort', cancel);
        cancel();
      }
    }
    ctx.check();
    const image = await createImageBitmap(f);
    let tiles = [];
    try {
      if (grid && (grid.width !== image.width || grid.height !== image.height))
        throw Error('PNG 预览方向与原始像素尺寸不一致，请先确认图片方向。');
      if (r > image.height || c > image.width || image.width * image.height > 8000000)
        throw Error('网格不能超过原图尺寸；原图最多 800 万像素。');
      // Give small source tiles room for labels without changing cut coordinates.
      const minWidth = Math.floor(image.width / c),
        minHeight = Math.floor(image.height / r),
        scale = Math.min(
          Math.max(1, 80 / minWidth, 40 / minHeight),
          900 / image.width,
          700 / image.height,
        ),
        preview = canvas(
          Math.max(1, Math.round(image.width * scale)),
          Math.max(1, Math.round(image.height * scale)),
        ),
        g = preview.getContext('2d'),
        sx = preview.width / image.width,
        sy = preview.height / image.height;
      g.imageSmoothingEnabled = scale <= 1;
      g.drawImage(image, 0, 0, preview.width, preview.height);
      g.font = '12px sans-serif';
      const labelWidth = Math.ceil(g.measureText('R00-C00').width) + 6,
        labelsFit = minWidth * sx >= labelWidth + 2 && minHeight * sy >= 32;
      for (let y = 0; y < r; y++)
        for (let x = 0; x < c; x++) {
          ctx.check();
          const left = Math.floor((x * image.width) / c),
            top = Math.floor((y * image.height) / r),
            w = Math.floor(((x + 1) * image.width) / c) - left,
            h = Math.floor(((y + 1) * image.height) / r) - top;
          let data = grid?.tiles[y * c + x];
          if (!grid) {
            const cut = canvas(w, h);
            cut.getContext('2d').drawImage(image, left, top, w, h, 0, 0, w, h);
            data = await png(cut);
          }
          const name = 'R' + String(y + 1).padStart(2, '0') + '-C' + String(x + 1).padStart(2, '0');
          tiles.push(new File([data], name + '.png', { type: 'image/png' }));
          g.strokeStyle = '#ff9900';
          g.strokeRect(left * sx, top * sy, w * sx, h * sy);
          if (labelsFit) {
            g.fillStyle = '#111';
            g.fillRect(left * sx + 1, top * sy + 1, labelWidth, 16);
            g.fillStyle = '#fff';
            g.fillText(name, left * sx + 4, top * sy + 13);
          }
        }
      const zip = await archive(tiles.map((f) => [f.name, f]));
      ctx.check();
      ctx.out.append(preview);
      if (!labelsFit)
        ctx.out.append(
          node(
            'p',
            '碎片编号（逐行从左到右） ' + tiles.map((tile) => tile.name.slice(0, -4)).join(' '),
          ),
        );
      ctx.out.append(
        node(
          'p',
          '已切分 ' +
            tiles.length +
            ' 张。' +
            (grid
              ? 'ZIP 内按 PNG 默认图像的原始像素切分，保留位深与透明度。'
              : '按浏览器解码的画面导出 PNG，透明像素的颜色可能改变。'),
        ),
        action('下载网格碎片 ZIP', () => download(zip, '网格切图.zip')),
        action('添加到当前拼接台', () => adopt(tiles)),
      );
    } finally {
      image.close();
    }
  });
  s.controls.append(field('待切图片', file), field('行数', rows), field('列数', columns));
  return s;
}
