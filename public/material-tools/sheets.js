import { canvas, png } from './panel.js';
export async function contactSheet(files, labels, columns, check = () => {}) {
  if (!files.length) throw Error('请先选择图片或提取视频帧。');
  if (!Number.isInteger(columns) || columns < 1 || columns > 12) throw Error('列数应为 1–12。');
  columns = Math.min(columns, files.length);
  const w = 220,
    h = 160,
    sheet = canvas(w * columns, h * Math.ceil(files.length / columns));
  const ctx = sheet.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, sheet.width, sheet.height);
  ctx.font = '14px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#111';
  for (const [i, file] of files.entries()) {
    check();
    let bitmap;
    try {
      bitmap = await createImageBitmap(file);
      check();
      const x = (i % columns) * w,
        y = Math.floor(i / columns) * h,
        s = Math.min((w - 8) / bitmap.width, (h - 30) / bitmap.height);
      ctx.drawImage(
        bitmap,
        x + (w - bitmap.width * s) / 2,
        y + (h - 24 - bitmap.height * s) / 2,
        bitmap.width * s,
        bitmap.height * s,
      );
      ctx.fillText(labels[i], x + w / 2, y + h - 8, w - 6);
    } finally {
      bitmap?.close();
    }
  }
  return { sheet, blob: await png(sheet), columns };
}
