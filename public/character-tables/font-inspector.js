import {
  canvas,
  section,
  node,
  action,
  input,
  field,
  select,
  download,
} from '../material-tools/panel.js';
import { Button } from '../ui/index.js';
function glyphPreview(font, text, size, browserFace) {
  if (browserFace) {
    const span = node('span', text);
    span.style.fontFamily = '"' + browserFace + '"';
    span.style.fontSize = size + 'px';
    span.style.display = 'block';
    return span;
  }

  const run = font.layout(text),
    width = Math.max(
      1,
      run.positions.reduce((s, p) => s + p.xAdvance, 0),
    ),
    scale = Math.min(size / font.unitsPerEm, 4000 / width);
  const image = canvas(
    Math.ceil(width * scale) + 12,
    Math.max(1, Math.ceil((font.ascent - font.descent) * scale) + 12),
  );
  image.style.maxWidth = '100%';
  const g = image.getContext('2d');
  g.fillStyle = 'white';
  g.fillRect(0, 0, image.width, image.height);
  g.fillStyle = 'black';
  g.translate(6, 6 + font.ascent * scale);
  g.scale(scale, -scale);
  run.glyphs.forEach((glyph, i) => {
    const p = run.positions[i];
    g.save();
    g.translate(p.xOffset, p.yOffset);
    g.fill(new Path2D(glyph.path.toSVG()));
    g.restore();
    g.translate(p.xAdvance, p.yAdvance);
  });
  return image;
}
export function fontInspector() {
  const file = input('file', '', { accept: '.ttf,.otf,.woff,.woff2,.ttc,.dfont' });
  const s = section('自定义字体与字形表', '读取字体', async (ctx) => {
    const f = file.files[0];
    if (!f || f.size > 32 * 1024 * 1024) throw Error('请选择 32 MB 以内的字体。');
    const lib = await import('../vendor/document-tools/fontkit.mjs');
    const parsed = lib.create(new Uint8Array(await f.arrayBuffer()));
    ctx.check();
    const fonts = parsed.fonts || [parsed],
      faces = select(fonts.map((f, i) => [String(i), f.fullName || '字体 ' + (i + 1)]));
    let browserFace = '';
    if (!parsed.fonts) {
      try {
        const loaded = await new FontFace(
          'MistGlyph' + crypto.randomUUID().replaceAll('-', ''),
          await f.arrayBuffer(),
        ).load();
        ctx.check();
        document.fonts.add(loaded);
        ctx.keep(() => document.fonts.delete(loaded));
        browserFace = loaded.family;
      } catch {
        ctx.check();
      }
    }
    const body = node('div');
    ctx.out.append(field('字体', faces), body);
    function face() {
      const font = fonts[Number(faces.value)],
        points = [...new Set(font.characterSet)].sort((a, b) => a - b);
      const text = input('text', 'Mist 迷雾 0123'),
        query = input('search', '', { placeholder: '字符或 U+0041' }),
        sample = node('div'),
        grid = node('div'),
        detail = node('p'),
        info = node('p');
      const prev = action('上一页', () => {
          page--;
          draw();
        }),
        next = action('下一页', () => {
          page++;
          draw();
        });
      let page = 0;
      function draw() {
        const q = query.value.trim();
        const filtered = q
          ? points.filter((n) =>
              /^U\+/i.test(q)
                ? n.toString(16).toUpperCase().padStart(4, '0').startsWith(q.slice(2).toUpperCase())
                : q.includes(String.fromCodePoint(n)),
            )
          : points;
        const pageSize = 36;
        prev.disabled = !page;
        next.disabled = (page + 1) * pageSize >= filtered.length;
        info.textContent =
          font.fullName +
          ' · ' +
          points.length +
          ' 个已映射字符 · ' +
          filtered.length +
          ' 个匹配 · 第 ' +
          (page + 1) +
          ' 页';
        grid.replaceChildren(
          ...filtered.slice(page * pageSize, (page + 1) * pageSize).map((n) => {
            const c = String.fromCodePoint(n),
              label = 'U+' + n.toString(16).toUpperCase().padStart(4, '0'),
              b = Button({
                text: label,
                on: {
                  click: () => {
                    text.value += c;
                    preview();
                    detail.textContent = label + ' · glyph ' + font.glyphForCodePoint(n).id;
                  },
                },
              });
            b.prepend(glyphPreview(font, c, 26, browserFace));
            return b;
          }),
        );
      }
      function preview() {
        const value = text.value.slice(0, 256) || ' ';
        const missing = [
          ...new Set([...value].filter((c) => !font.hasGlyphForCodePoint(c.codePointAt(0)))),
        ];
        sample.replaceChildren(glyphPreview(font, value, 52, browserFace));
        if (missing.length) sample.append(node('p', '此字体缺少：' + missing.join(' ')));
      }
      text.maxLength = 256;
      text.oninput = preview;
      query.oninput = () => {
        page = 0;
        draw();
      };
      body.replaceChildren(
        field('试排文字', text),
        sample,
        field('查找字形', query),
        info,
        grid,
        prev,
        next,
        detail,
        action('下载完整码点表', () =>
          download(
            new Blob([
              points
                .map(
                  (n) =>
                    'U+' +
                    n.toString(16).toUpperCase().padStart(4, '0') +
                    '\t' +
                    font.glyphForCodePoint(n).id,
                )
                .join('\n'),
            ]),
            '字体码点.tsv',
          ),
        ),
      );
      preview();
      draw();
    }
    faces.onchange = face;
    face();
  });
  s.sources([['Fontkit', 'https://github.com/foliojs/fontkit']]);
  s.controls.append(field('本机字体文件', file));
  return s;
}
