import {
  element as uiElement,
  EmptyState,
  Button,
  Textarea,
  setTextareaValue,
  setState,
} from '../ui/index.js';
import { download } from '../round1/common.js';
import { detectFileKind, isPrintableText, readableUtf8 } from '../handoff/model.js';
import { parseInert } from '../ui/index.js';
import { magicResult, structuredResult } from './structured-result.js';
import { htmlPreview } from './html-preview.js';
const node = uiElement;

// Scale only the generated SVG preview, before the browser decodes it. The
// original vector is kept for download and must not become a large bitmap.
function qrPreview(bytes) {
  const svg = new TextDecoder().decode(bytes);
  const size = /^<svg\b[^>]*?\bwidth="(\d+)" height="(\d+)"/.exec(svg);
  if (!size || Number(size[1]) * Number(size[2]) <= 8_000_000) return;
  return {
    side: Number(size[1]),
    svg: svg.replace(/width="\d+" height="\d+"/, 'width="1024" height="1024"'),
  };
}
export function fileKind(bytes, op = '', args = []) {
  const detected = detectFileKind(bytes);
  if (detected) return detected;
  const head = new TextDecoder().decode(bytes.subarray(0, 150)).trim();
  // A truncated PNG prefix still identifies a download, but cannot be rendered.
  if (bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71)
    return { mime: 'image/png', ext: 'png' };
  if (
    (op === 'Generate QR Code' && args[0] === 'SVG') ||
    (/^<svg\b|^<\?xml/.test(head) && head.includes('<svg'))
  )
    return { mime: 'image/svg+xml', ext: 'svg', image: true };
  if (op === 'Generate QR Code' && args[0] === 'EPS')
    return { mime: 'application/postscript', ext: 'eps' };
  if (op === 'Play Media')
    return {
      mime: head.startsWith('RIFF')
        ? 'audio/wav'
        : head.startsWith('ID3') || bytes[0] === 255
          ? 'audio/mpeg'
          : 'video/mp4',
      ext: 'media',
      media: true,
    };
  return { mime: 'application/octet-stream', ext: 'bin' };
}
export function htmlText(html, op, args) {
  return htmlPreview(html, op, args).text;
}
function chart(values, label) {
  const ns = 'http://www.w3.org/2000/svg',
    svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 640 180');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', label);
  svg.classList.add('ct-chart');
  const title = document.createElementNS(ns, 'title');
  title.textContent = label;
  svg.append(title);
  const max = Math.max(1, ...values);
  for (let i = 0; i < values.length; i++) {
    const r = document.createElementNS(ns, 'rect');
    r.setAttribute('x', (i * 640) / values.length);
    r.setAttribute('y', 170 - (values[i] / max) * 160);
    r.setAttribute('width', Math.max(0.5, 640 / values.length - 1));
    r.setAttribute('height', (values[i] / max) * 160);
    r.setAttribute('fill', '#43bfd0');
    const tip = document.createElementNS(ns, 'title');
    tip.textContent = `${i}：${values[i]}`;
    r.append(tip);
    svg.append(r);
  }
  return svg;
}
// Rebuild only chart geometry. Never run upstream HTML scripts or attach user markup.
function safeChart(html) {
  const t = parseInert(html);
  const original = t.content.querySelector('svg');
  if (!original) return null;
  const tags = new Set([
    'svg',
    'g',
    'path',
    'rect',
    'circle',
    'ellipse',
    'line',
    'polyline',
    'polygon',
    'text',
    'tspan',
    'title',
    'defs',
    'clipPath',
  ]);
  const attrs = new Set([
    'viewBox',
    'd',
    'x',
    'y',
    'x1',
    'x2',
    'y1',
    'y2',
    'width',
    'height',
    'cx',
    'cy',
    'r',
    'rx',
    'ry',
    'points',
    'transform',
    'fill',
    'stroke',
    'stroke-width',
    'opacity',
    'font-size',
    'text-anchor',
    'dominant-baseline',
  ]);
  let count = 0;
  function clone(e) {
    if (++count > 10000 || !tags.has(e.localName)) return null;
    const n = document.createElementNS('http://www.w3.org/2000/svg', e.localName);
    for (const a of e.attributes)
      if (attrs.has(a.name) && !/(url\s*\(|https?:|javascript:|data:)/i.test(a.value))
        n.setAttribute(a.name, a.value);
    for (const key of ['fill', 'stroke', 'stroke-width', 'opacity', 'font-size', 'text-anchor']) {
      const value = e.style?.getPropertyValue(key);
      if (value && !/(url\s*\(|https?:|javascript:|data:)/i.test(value)) n.setAttribute(key, value);
    }
    for (const c of e.childNodes) {
      if (c.nodeType === 3) n.append(document.createTextNode(c.textContent));
      else if (c.nodeType === 1) {
        const v = clone(c);
        if (v) n.append(v);
      }
    }
    return n;
  }
  const result = clone(original);
  result.classList.add('ct-chart');
  if (!result.hasAttribute('viewBox'))
    result.setAttribute(
      'viewBox',
      `0 0 ${+original.getAttribute('width') || 640} ${+original.getAttribute('height') || 360}`,
    );
  result.removeAttribute('width');
  result.removeAttribute('height');
  return result;
}
export function resultView(root) {
  let urls = [],
    revision = 0,
    current = null;
  const clear = () => {
    revision++;
    for (const u of urls) URL.revokeObjectURL(u);
    urls = [];
    current = null;
    setState(root, { state: 'empty' });
    root.replaceChildren(
      EmptyState({ className: 'ui-result-placeholder', text: '运行后在这里查看结果' }),
    );
  };
  function url(blob) {
    const u = URL.createObjectURL(blob);
    urls.push(u);
    return u;
  }
  async function show(response, op, args, options = {}) {
    clear();
    root.replaceChildren();
    setState(root, { state: 'ready' });
    const gen = revision;
    if (response.bytes.length > 32 * 1024 * 1024) throw Error('结果超过 32 MB，请缩小输入。');
    current = { response, op, args };
    if (response.files) {
      const list = node('div');
      list.className = 'ct-files';
      root.append(node('p', `提取到 ${response.files.length} 个文件。`), list);
      for (const file of response.files) {
        const row = node('div');
        row.className = 'ct-file-row';
        const name = node(
            'span',
            `${file.name || '未命名文件'} · ${file.size.toLocaleString()} 字节`,
          ),
          save = node('button', '下载');
        save.className = 'secondary-button';
        save.onclick = () => download(file, file.name || '提取文件.bin');
        row.append(name, save);
        if (
          /^image\/(png|jpeg|gif|webp|bmp)$/.test(file.type) ||
          /\.(png|jpe?g|gif|webp|bmp)$/i.test(file.name)
        ) {
          const img = node('img');
          img.alt = file.name || '提取图片';
          img.className = 'ct-file-preview';
          img.src = url(file);
          row.append(img);
        }
        list.append(row);
      }
      return;
    }
    const raw = response.dish?.value,
      kind = fileKind(response.bytes, op, args);
    if (kind.ext === 'bin' && [1, 2, 6].includes(response.dish?.type)) {
      kind.ext = response.dish.type === 6 ? 'json' : 'txt';
      kind.mime = response.dish.type === 6 ? 'application/json' : 'text/plain;charset=utf-8';
    }
    current.kind = kind;
    if (
      response.dish?.type === 6 &&
      raw !== null &&
      typeof raw === 'object' &&
      !['Frequency distribution', 'Entropy'].includes(op)
    ) {
      current.text = JSON.stringify(raw, null, 2);
      root.append(
        op === 'Magic' && Array.isArray(raw)
          ? magicResult(raw, { ...options, isCurrent: () => gen === revision })
          : structuredResult(raw),
      );
      return;
    }
    if (
      kind.image &&
      !['Hex Density chart', 'Scatter chart', 'Series chart', 'Heatmap chart'].includes(op)
    ) {
      const img = node('img');
      img.alt = '处理结果预览';
      img.className = 'ct-result-image';
      const preview = op === 'Generate QR Code' && args[0] === 'SVG' && qrPreview(response.bytes);
      img.src = url(new Blob([preview ? preview.svg : response.bytes], { type: kind.mime }));
      root.append(img);
      const note = node('p', '正在读取图片尺寸…');
      note.className = 'help';
      root.append(note);
      try {
        await img.decode();
        if (gen !== revision) return;
        if (img.naturalWidth * img.naturalHeight > 8_000_000) throw Error('结果超过 8 百万像素。');
        if (preview) {
          note.textContent = `${preview.side} × ${preview.side} · SVG · 预览已缩小，下载保留原尺寸。原尺寸超过图片分析的 8 百万像素上限。`;
          return;
        }
        note.textContent = `${img.naturalWidth} × ${img.naturalHeight} · ${kind.ext.toUpperCase()} · ${response.bytes.length.toLocaleString()} 字节`;
        current.image = true;
      } catch (e) {
        if (gen !== revision) return;
        img.remove();
        if (e.message.includes('像素')) {
          note.textContent = e.message;
          return;
        }
        note.remove();
        delete kind.image;
        const readable = readableUtf8(response.bytes);
        Object.assign(
          kind,
          readable === null
            ? { mime: 'application/octet-stream', ext: 'bin' }
            : { mime: 'text/plain;charset=utf-8', ext: 'txt' },
        );
        current.binary = readable === null;
      }
      if (current.image) return;
    }
    if (op === 'Play Media') {
      const media = node('video');
      media.controls = true;
      media.preload = 'metadata';
      media.src = url(new Blob([response.bytes], { type: kind.mime }));
      root.append(media);
      media.onerror = () => {
        if (gen === revision)
          root.append(node('p', '浏览器不支持此媒体编码，可下载后使用本地播放器。'));
      };
      return;
    }
    if (op === 'Entropy' && typeof raw === 'number') {
      const value = node('p', `香农熵：${raw.toFixed(6)} / 8`);
      value.className = 'ct-metric';
      const meter = node('meter');
      meter.min = 0;
      meter.max = 8;
      meter.value = raw;
      meter.setAttribute('aria-label', '香农熵');
      root.append(value, meter);
    } else if (op === 'Frequency distribution' && raw?.distribution) {
      root.append(
        node('p', `共 ${raw.dataLength} 字节，出现 ${raw.bytesRepresented} 种字节值。`),
        chart(raw.distribution, '字节频率分布：横轴为 0–255，纵轴为出现次数'),
      );
    } else if (op === 'Entropy' && Array.isArray(raw))
      root.append(chart(raw, '字节频率或分段熵，详细数值见下方文本'));
    else if (['Hex Density chart', 'Scatter chart', 'Series chart', 'Heatmap chart'].includes(op)) {
      const svg = safeChart(response.result);
      if (svg) {
        root.append(svg);
        current.export = {
          bytes: new TextEncoder().encode(new XMLSerializer().serializeToString(svg)),
          kind: { mime: 'image/svg+xml', ext: 'svg' },
        };
      }
    }
    let text;
    if (response.dish?.type === 6) text = JSON.stringify(raw, null, 2);
    else if (response.dish?.type === 1 || response.dish?.type === 2) {
      text = String(raw);
      current.binary = !isPrintableText(text);
    } else if (response.dish?.type === 3) {
      const preview = htmlPreview(raw, op, args);
      current.html = preview;
      text = preview.text;
      if (preview.note) root.append(node('p', preview.note));
      if (!text && !preview.note) root.append(node('p', '没有可显示的文本。'));
    } else {
      text = readableUtf8(response.bytes);
      current.binary = text === null;
      if (!current.binary && kind.ext === 'bin')
        Object.assign(kind, { mime: 'text/plain;charset=utf-8', ext: 'txt' });
    }
    if (kind.mime === 'application/pdf') text = 'PDF 文件';
    // Raw cipher output is a byte string in CyberChef, not decoded Unicode.
    // Show valid UTF-8 without changing the bytes used by download/continue.
    if (/(?:Decrypt|Encrypt)$/.test(op) && args.includes('Raw') && response.dish?.type === 1) {
      text = readableUtf8(response.bytes);
      current.binary = text === null;
    }
    if (current.binary) {
      if (kind.ext === 'txt') {
        kind.ext = 'bin';
        kind.mime = 'application/octet-stream';
      }
      text = [...response.bytes.slice(0, 256)]
        .map((b) => b.toString(16).padStart(2, '0'))
        .join(' ');
      root.append(
        node(
          'p',
          `结果包含非 UTF-8 或不可打印字节，不表示已经得到可读明文。下方为前 ${Math.min(256, response.bytes.length)} 字节的十六进制预览；下载和继续处理保留全部原始字节。`,
        ),
      );
    }
    if (text == null && response.bytes.length)
      text = `二进制结果 · ${response.bytes.length.toLocaleString()} 字节\n${[...response.bytes.slice(0, 256)].map((b) => b.toString(16).padStart(2, '0')).join(' ')}`;
    const full = String(text ?? '');
    const limit = 200000;
    // Keep the full value in the result model, including if the UI limit
    // happens to split a surrogate pair.
    const end = full.length > limit && /[\uD800-\uDBFF]/.test(full[limit - 1]) ? limit - 1 : limit;
    if (full.length > limit) {
      const info = node(
        'p',
        '仅预览前 ' +
          end.toLocaleString() +
          ' 个字符，共 ' +
          full.length.toLocaleString() +
          ' 个（按 UTF-16 计数）。复制文本与下载均保留完整结果。',
      );
      info.className = 'ct-preview-info';
      root.append(info);
    }
    if (
      !current.binary &&
      response.dish?.type === 1 &&
      kind.ext === 'txt' &&
      new TextDecoder('utf-8', { ignoreBOM: true }).decode(response.bytes) !== full
    ) {
      root.append(
        node(
          'p',
          '引擎原始字节与下方文字的 UTF-8 编码不同。下载原始结果或作为输入时会保留原字节。',
        ),
        Button({
          text: '下载 UTF-8 文本',
          className: 'ct-download-utf8',
          variant: 'quiet',
          on: {
            click: () => {
              if (gen === revision)
                download(
                  new TextEncoder().encode(full),
                  'result-utf8.txt',
                  'text/plain;charset=utf-8',
                );
            },
          },
        }),
      );
    }
    const output = Textarea({
      autoSize: true,
      minRows: 4,
      maxRows: 12,
      className: 'ct-output',
      value: full.slice(0, end),
      attrs: { readonly: true, 'aria-label': '处理结果文本' },
    });
    root.append(output);
    current.text = text;
    if (['Generate PGP Key Pair', 'Generate RSA Key Pair'].includes(op)) {
      const keys = [
        ...String(text).matchAll(
          /-----BEGIN ((?:PGP )?(?:RSA )?(?:PUBLIC|PRIVATE) KEY(?: BLOCK)?)-----[\s\S]*?-----END \1-----/g,
        ),
      ];
      if (keys.length > 1) {
        const tabs = node('div');
        tabs.className = 'ct-key-tabs';
        tabs.setAttribute('role', 'tablist');
        tabs.setAttribute('aria-label', '密钥结果预览');
        const choices = [
          ['完整结果', String(text)],
          ...keys.map((key) => [/PRIVATE/.test(key[1]) ? '私钥' : '公钥', key[0]]),
        ];
        let active = 0;
        function select(index) {
          active = index;
          current.previewText = choices[index][1];
          setTextareaValue(output, choices[index][1]);
          [...tabs.children].forEach((b, i) => {
            b.setAttribute('aria-selected', String(i === index));
            b.tabIndex = i === index ? 0 : -1;
          });
        }
        for (const [index, [title]] of choices.entries()) {
          const b = node('button', title);
          b.type = 'button';
          b.setAttribute('role', 'tab');
          b.onclick = () => select(index);
          tabs.append(b);
        }
        tabs.onkeydown = (e) => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
          e.preventDefault();
          const index =
            e.key === 'Home'
              ? 0
              : e.key === 'End'
                ? choices.length - 1
                : (active + (e.key === 'ArrowRight' ? 1 : -1) + choices.length) % choices.length;
          select(index);
          tabs.children[index].focus();
        };
        root.prepend(tabs);
        select(0);
      }
    }
  }
  return { clear, show, get: () => current };
}
