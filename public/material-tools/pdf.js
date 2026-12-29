import {
  canvas,
  node,
  png,
  action,
  download,
  section,
  input,
  field,
  select,
  archive,
} from './panel.js';
const base = new URL('../vendor/document-tools/', import.meta.url);
async function open(file, ctx, password = '') {
  if (!file || file.size > 64 * 1024 * 1024) throw Error('请选择 64 MB 以内的 PDF。');
  const lib = await import('../vendor/document-tools/pdf.min.mjs');
  lib.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', base).href;
  ctx.check();
  const data = new Uint8Array(await file.arrayBuffer());
  ctx.check();
  const job = lib.getDocument({
    data: data.slice(),
    password,
    isEvalSupported: false,
    useSystemFonts: false,
    cMapUrl: new URL('cmaps/', base).href,
    cMapPacked: true,
    standardFontDataUrl: new URL('standard_fonts/', base).href,
  });
  ctx.keep(() => {
    void job.destroy().catch(() => {});
  });
  return { doc: await job.promise, data, lib };
}
async function render(page, maxEdge = 1400) {
  const original = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({
    scale: Math.min(2, maxEdge / Math.max(original.width, original.height)),
  });
  const image = canvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  await page.render({ canvasContext: image.getContext('2d'), viewport }).promise;
  return image;
}
export async function readPdfInfo(file, mode, password, signal) {
  let dispose;
  const releaseDocument = () => {
    dispose?.();
    dispose = undefined;
  };
  const abort = releaseDocument;
  signal.addEventListener('abort', abort, { once: true });
  try {
    const { doc, data } = await open(
      file,
      {
        check: () => signal.throwIfAborted(),
        keep: (release) => {
          dispose = release;
          if (signal.aborted) releaseDocument();
        },
      },
      password,
    );
    const { info, metadata } = await doc.getMetadata();
    signal.throwIfAborted();
    if (mode === 'meta') return metadata?.getRaw() || '此文档没有 XMP 元数据。';
    if (mode === 'box') {
      if (info.EncryptFilterName)
        throw Error('此 PDF 已加密。完整页面框请切换到 Poppler 服务器读取。');
      const { PDFDocument } = await import('../vendor/document-tools/pdf-lib.mjs');
      const raw = await PDFDocument.load(data, { updateMetadata: false });
      return raw
        .getPages()
        .map((page, i) => {
          const lines = ['第 ' + (i + 1) + ' 页（页面坐标，左下角至右上角）'];
          for (const name of ['MediaBox', 'CropBox', 'BleedBox', 'TrimBox', 'ArtBox']) {
            const { x, y, width, height } = page['get' + name]();
            lines.push(name + '  ' + [x, y, x + width, y + height].join('  '));
          }
          return lines.join('\n');
        })
        .join('\n\n');
    }
    if (mode === 'url') {
      const links = [];
      for (let i = 1; i <= doc.numPages; i++) {
        signal.throwIfAborted();
        const page = await doc.getPage(i);
        for (const a of await page.getAnnotations())
          if (a.subtype === 'Link' && (a.unsafeUrl || a.url))
            links.push('第 ' + i + ' 页  ' + (a.unsafeUrl || a.url));
        page.cleanup();
      }
      return links.join('\n') || '没有找到带 URL 的链接注释。';
    }
    const first = await doc.getPage(1),
      view = first.getViewport({ scale: 1 });
    return [
      '文件名：' + file.name,
      '文件大小：' + file.size + ' 字节',
      '页数：' + doc.numPages,
      '首页尺寸：' + view.width + ' × ' + view.height + ' pt',
      'PDF 版本：' + info.PDFFormatVersion,
      '加密：' + (info.EncryptFilterName || '否'),
      ...Object.entries({
        Title: '标题',
        Author: '作者',
        Subject: '主题',
        Keywords: '关键词',
        Creator: '创建工具',
        Producer: '生成工具',
        CreationDate: '创建时间',
        ModDate: '修改时间',
      })
        .filter(([key]) => info[key])
        .map(([key, label]) => label + '：' + info[key]),
    ].join('\n');
  } catch (error) {
    if (error.name === 'PasswordException')
      throw Error(password ? 'PDF 打开密码不正确。' : '此 PDF 需要打开密码。');
    throw error;
  } finally {
    signal.removeEventListener('abort', abort);
    releaseDocument();
  }
}
function imageResources(page, lib) {
  const result = [],
    seen = new Set(),
    context = page.doc.context;
  const key = (s) => lib.PDFName.of(s);
  function visit(resources, path) {
    const dict = resources?.lookup(key('XObject'));
    for (const [name, ref] of dict?.entries?.() || []) {
      const obj = context.lookup(ref);
      if (!obj?.dict || seen.has(obj)) continue;
      seen.add(obj);
      const type = obj.dict.get(key('Subtype'))?.toString(),
        namePath = path + name.decodeText();
      if (type === '/Form') visit(obj.dict.lookup(key('Resources')) || resources, namePath + '-');
      if (type === '/Image') {
        const filter = String(obj.dict.get(key('Filter')) || '');
        result.push({ name: namePath, bytes: obj.getContents(), filter });
        for (const mask of ['SMask', 'Mask']) {
          const item = obj.dict.lookup(key(mask));
          if (item?.getContents)
            result.push({
              name: namePath + '-' + mask,
              bytes: item.getContents(),
              filter: String(item.dict.get(key('Filter')) || ''),
            });
        }
      }
    }
  }
  visit(page.node.Resources(), '');
  return result;
}
function safe(name) {
  return (
    String(name)
      .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
      .slice(0, 150) || '文件'
  );
}
function decodedImage(image) {
  const out = canvas(image.width, image.height),
    ctx = out.getContext('2d');
  if (image.bitmap) {
    ctx.drawImage(image.bitmap, 0, 0);
    return out;
  }
  const data = image.data;
  if (!data) throw Error('无法读取嵌入图像的像素。');
  const rgba = ctx.createImageData(out.width, out.height);
  if (image.kind === 3) {
    rgba.data.set(data);
    ctx.putImageData(rgba, 0, 0);
    return out;
  }
  for (let i = 0; i < out.width * out.height; i++) {
    const p = i * 4;
    if (image.kind === 2) {
      rgba.data[p] = data[i * 3];
      rgba.data[p + 1] = data[i * 3 + 1];
      rgba.data[p + 2] = data[i * 3 + 2];
    } else {
      const x = i % out.width,
        y = Math.floor(i / out.width);
      rgba.data[p] =
        rgba.data[p + 1] =
        rgba.data[p + 2] =
          ((data[y * Math.ceil(out.width / 8) + (x >> 3)] >> (7 - (x % 8))) & 1) * 255;
    }
    rgba.data[p + 3] = 255;
  }
  ctx.putImageData(rgba, 0, 0);
  return out;
}
export async function extractPdf(file, password, ctx) {
  const { doc, data, lib } = await open(file, ctx, password);
  const rawLib = await import('../vendor/document-tools/pdf-lib.mjs');
  const rawDoc = await rawLib.PDFDocument.load(data, {
    ignoreEncryption: true,
    updateMetadata: false,
  });
  const entries = [],
    texts = [];
  let total = 0;
  function add(container, path, blob) {
    total += blob.size;
    if (total > 128 * 1024 * 1024) throw Error('提取结果超过 128 MB。');
    entries.push([path, blob]);
    container.append(action(path.split('/').pop(), () => download(blob, path.split('/').pop())));
  }
  const attachments = await doc.getAttachments();
  for (const [i, v] of Object.values(attachments || {}).entries())
    add(ctx.out, '附件/' + (i + 1) + '-' + safe(v.filename), new Blob([v.content]));
  const rawPages = rawDoc.getPages();
  for (let n = 1; n <= doc.numPages; n++) {
    ctx.check();
    ctx.message('正在提取第 ' + n + ' / ' + doc.numPages + ' 页…');
    const page = await doc.getPage(n),
      content = await page.getTextContent();
    const text = content.items
      .filter((x) => 'str' in x)
      .map((x) => x.str + (x.hasEOL ? '\n' : ''))
      .join('');
    const row = node('div'),
      dir = '第' + n + '页/';
    row.append(
      node('h3', '第 ' + n + ' 页'),
      node('pre', text.trim() ? text : '没有可提取的文字层（可能是扫描页）。'),
    );
    texts.push('第 ' + n + ' 页\n' + text);
    add(row, dir + '文字.txt', new Blob([text], { type: 'text/plain' }));
    if (!rawDoc.isEncrypted)
      for (const [i, img] of imageResources(rawPages[n - 1], rawLib).entries()) {
        const suffix =
          img.filter === '/DCTDecode' ? '.jpg' : img.filter === '/JPXDecode' ? '.jp2' : '.bin';
        add(
          row,
          dir + '原始图像流-' + (i + 1) + '-' + safe(img.name) + suffix,
          new Blob([img.bytes]),
        );
        row.append(node('small', '编码：' + (img.filter || '未压缩')));
      }
    else row.append(node('p', '加密 PDF 仅导出已解密的图像像素。'));
    const ops = await page.getOperatorList(),
      seen = new Set();
    let imageNo = 0;
    for (let i = 0; i < ops.fnArray.length; i++) {
      const op = ops.fnArray[i],
        args = ops.argsArray[i];
      let img;
      if ([lib.OPS.paintImageXObject, lib.OPS.paintImageXObjectRepeat].includes(op)) {
        const id = args[0];
        if (seen.has(id)) continue;
        seen.add(id);
        img = await new Promise((resolve) =>
          (id.startsWith('g_') ? page.commonObjs : page.objs).get(id, resolve),
        );
      } else if (op === lib.OPS.paintInlineImageXObject) img = args[0];
      else if (op === lib.OPS.paintInlineImageXObjectGroup) {
        const atlas = decodedImage(args[0]);
        for (const { x, y, w, h } of args[1]) {
          ctx.check();
          const cropped = canvas(w, h);
          cropped.getContext('2d').drawImage(atlas, x, y, w, h, 0, 0, w, h);
          add(row, dir + '解码图像-' + ++imageNo + '.png', await png(cropped));
        }
      } else if (
        [
          lib.OPS.paintImageMaskXObject,
          lib.OPS.paintImageMaskXObjectRepeat,
          lib.OPS.paintImageMaskXObjectGroup,
        ].includes(op)
      ) {
        for (const mask of op === lib.OPS.paintImageMaskXObjectGroup ? args[0] : [args[0]]) {
          ctx.check();
          const id = mask.data;
          const resolved =
            typeof id === 'string'
              ? await new Promise((resolve) =>
                  (id.startsWith('g_') ? page.commonObjs : page.objs).get(id, resolve),
                )
              : mask;
          if (resolved)
            add(row, dir + '图像蒙版-' + ++imageNo + '.png', await png(decodedImage(resolved)));
        }
      }
      if (img) {
        ctx.check();
        add(row, dir + '解码图像-' + ++imageNo + '.png', await png(decodedImage(img)));
      }
    }
    for (const [i, a] of (await page.getAnnotations()).entries())
      if (a.file?.content)
        add(row, dir + '附件-' + (i + 1) + '-' + safe(a.file.filename), new Blob([a.file.content]));
    ctx.check();
    row.append(
      action('下载整页渲染 PNG', async () => {
        try {
          const blob = await png(await render(await doc.getPage(n)));
          ctx.check();
          download(blob, '第' + n + '页.png');
        } catch (err) {
          if (!ctx.signal.aborted) row.append(node('p', '页面渲染失败：' + err.message));
        }
      }),
    );
    ctx.out.append(row);
    page.cleanup();
  }
  const all = new Blob([texts.join('\n\n')]);
  add(ctx.out, '全部文字.txt', all);
  const zip = await archive(entries);
  ctx.check();
  ctx.out.prepend(action('下载全部提取结果 ZIP', () => download(zip, 'PDF提取.zip')));
  return zip;
}
export function pdfCompare(getFiles) {
  const before = input('number', 1, { min: 1 }),
    after = input('number', 1, { min: 1 });
  const passwords = [input('password', ''), input('password', '')];
  const mode = select([
    ['side', '并排'],
    ['overlay', '半透明叠加'],
    ['difference', '像素差异'],
    ['blink', '交替闪烁'],
  ]);
  const s = section('PDF 页面视觉比较', '比较选定页面', async (ctx) => {
    const pair = getFiles();
    if (pair.some((x) => x.length !== 1)) throw Error('旧版和新版各选一份 PDF。');
    const docs = await Promise.all(pair.map((x, i) => open(x[0].file, ctx, passwords[i].value)));
    const pages = [before, after].map((v, i) => {
      const n = Number(v.value);
      if (!Number.isInteger(n) || n < 1 || n > docs[i].doc.numPages)
        throw Error('页码超出范围，第 ' + (i + 1) + ' 份共有 ' + docs[i].doc.numPages + ' 页。');
      return n;
    });
    const [pa, pb] = await Promise.all(docs.map((d, i) => d.doc.getPage(pages[i])));
    // Both pages must have the same physical scale, including differently sized page boxes.
    const edge = Math.max(
      ...[pa, pb].flatMap((p) => {
        const v = p.getViewport({ scale: 1 });
        return [v.width, v.height];
      }),
    );
    const scale = Math.min(2, 1400 / edge);
    const [a, b] = await Promise.all(
      [pa, pb].map((p) => {
        const v = p.getViewport({ scale: 1 });
        return render(p, scale * Math.max(v.width, v.height));
      }),
    );
    ctx.check();
    const width = Math.max(a.width, b.width),
      height = Math.max(a.height, b.height);
    const sheet = canvas(mode.value === 'side' ? width * 2 : width, height),
      g = sheet.getContext('2d');
    const baseFrame = (image) => {
      g.globalCompositeOperation = 'source-over';
      g.fillStyle = 'white';
      g.fillRect(0, 0, sheet.width, height);
      g.drawImage(image, 0, 0);
    };
    baseFrame(a);
    if (mode.value === 'side') g.drawImage(b, width, 0);
    else if (mode.value === 'overlay') {
      g.globalAlpha = 0.5;
      g.drawImage(b, 0, 0);
      g.globalAlpha = 1;
    } else if (mode.value === 'difference') {
      const first = g.getImageData(0, 0, width, height);
      baseFrame(b);
      const second = g.getImageData(0, 0, width, height);
      for (let i = 0; i < first.data.length; i += 4)
        for (let j = 0; j < 3; j++)
          first.data[i + j] = Math.abs(first.data[i + j] - second.data[i + j]);
      g.putImageData(first, 0, 0);
    } else {
      let alternate = false;
      const timer = setInterval(() => baseFrame((alternate = !alternate) ? b : a), 650);
      ctx.keep(() => clearInterval(timer));
    }
    ctx.out.append(
      node(
        'p',
        '旧版 ' +
          pages[0] +
          '/' +
          docs[0].doc.numPages +
          ' 页 · 新版 ' +
          pages[1] +
          '/' +
          docs[1].doc.numPages +
          ' 页',
      ),
      sheet,
      action('下载当前视图 PNG', async () => {
        try {
          const blob = await png(sheet);
          ctx.check();
          download(blob, 'PDF页面比较.png');
        } catch (err) {
          if (!ctx.signal.aborted) ctx.out.append(node('p', '视图导出失败：' + err.message));
        }
      }),
    );
  });
  s.sources([['PDF.js', 'https://mozilla.github.io/pdf.js/']]);
  s.controls.append(
    field('旧版页码', before),
    field('新版页码', after),
    field('旧版密码（可选）', passwords[0]),
    field('新版密码（可选）', passwords[1]),
    field('显示方式', mode),
  );
  return s;
}
