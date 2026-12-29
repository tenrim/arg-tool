import {
  Box,
  Button,
  Toolbar,
  Select,
  Option,
  Field,
  element,
  setTextareaValue,
  updateStatus,
} from '../ui/index.js';
import { copy, download } from '../round1/common.js';
import { bytesView } from './byte-io.js';
import { fold, imageZoom } from './panel-parts.js';
import { utf8 } from './bits.js';

const maxPreview = 65536;
function preview(text) {
  return text.length <= maxPreview
    ? text
    : text.slice(0, maxPreview) + '\n… 仅显示前 65,536 个字符。复制或下载获取完整结果。';
}
async function png(img, width, height) {
  await img.decode();
  const scale = Math.min(1, 8192 / Math.max(width, height), Math.sqrt(16000000 / (width * height)));
  const canvas = element('canvas');
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  // The in-page SVG is transparent. Export dark ink on opaque white in every theme.
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw Error('图片太大，请导出 SVG 或分段处理。');
  return new Uint8Array(await blob.arrayBuffer());
}
export function resultPanel({ view, id, recording, action, error, choose, continueWith, drawing }) {
  let completed,
    player,
    shown,
    displayRevision = 0,
    files = [],
    urls = [];
  const extra = Box({ className: 'codec-extras' });
  const note = Box({ tag: 'p', className: 'codec-note' });
  const display = Select({
    id: id + '-format',
    children: [
      Option('原结果', 'primary'),
      Option('十六进制', 'hex'),
      Option('二进制', 'bits'),
      Option('Base64', 'base64'),
    ],
  });
  const displayField = Field({ label: '字节查看', control: display, hidden: true });
  view.resultCard.append(extra);
  view.resultCard.append(note);
  const more = Box({ className: 'codec-extras' });
  view.resultCard.append(more);
  view.output.closest('[data-ui=field]').after(displayField);
  function stopMedia() {
    player?.pause();
  }
  function clear() {
    stopMedia();
    if (player) {
      player.removeAttribute('src');
      player.load();
      player = null;
    }
    for (const url of urls) URL.revokeObjectURL(url);
    urls = [];
    files = [];
    completed = null;
    shown = '';
    displayField.hidden = true;
    setTextareaValue(view.output, '', { feedback: false });
    view.copy.disabled = view.save.disabled = view.use.disabled = true;
    view.root.querySelector('.ui-result-jump').hidden = true;
    extra.replaceChildren();
    more.replaceChildren();
    note.textContent = '';
  }
  function url(data, type) {
    const address = URL.createObjectURL(new Blob([data], { type }));
    urls.push(address);
    return address;
  }
  function show() {
    displayRevision++;
    const { bytes, text } = completed;
    const format = display.value;
    shown = format === 'primary' ? text : bytesView(bytes.subarray(0, maxPreview), format);
    setTextareaValue(view.output, preview(shown), { feedback: false });
    view.copy.disabled = !shown;
  }
  display.addEventListener('change', () => {
    if (completed) show();
  });
  view.copy.onclick = async () => {
    const previous = completed,
      revision = displayRevision,
      current = action();
    const live = () => current() && revision === displayRevision;
    try {
      const all =
        display.value === 'primary' || previous.bytes.length <= maxPreview
          ? shown
          : bytesView(previous.bytes, display.value);
      if ((await copy(all, live)) && live()) updateStatus(view.status, '已复制。', 'success');
    } catch (e) {
      if (live()) error(e.message);
    }
  };
  view.save.onclick = () => {
    if (!completed) return;
    const { bytes, text, filename } = completed;
    download(
      bytes || text,
      filename,
      filename.endsWith('.bin') ? 'application/octet-stream' : 'text/plain;charset=utf-8',
    );
  };
  view.use.onclick = () => {
    if (completed) continueWith(completed);
  };
  function fileButton(text, name, bytes, mime) {
    files.push({ name, bytes });
    return Button({ text, variant: 'quiet', on: { click: () => download(bytes, name, mime) } });
  }
  function illustration(current) {
    const { width, height, svg, preview } = drawing(current.diagram);
    const src = url(preview, 'image/svg+xml');
    const img = element('img', { attrs: { src, alt: '转换后的符号图案' } });
    const savePng = Button({
      text: '下载 PNG',
      variant: 'quiet',
      id: id + '-png',
      on: {
        click: async () => {
          const live = action();
          savePng.disabled = true;
          try {
            const bytes = await png(img, width, height);
            if (!live()) return;
            if (!files.some((x) => x.name.endsWith('.png')))
              files.push({ name: id + '.png', bytes });
            download(bytes, id + '.png', 'image/png');
          } catch (e) {
            if (live()) error(e.message);
          } finally {
            savePng.disabled = false;
          }
        },
      },
    });
    const picture = Box({ className: 'codec-array', children: img });
    const actions = [savePng, fileButton('下载 SVG', id + '.svg', utf8(svg), 'image/svg+xml')];
    actions.unshift(imageZoom(id + '-zoom', picture));
    extra.append(picture, Toolbar({ children: actions }));
  }
  function publish(current, { decode }) {
    completed = current;
    const {
      text,
      bytes,
      binary,
      note: info,
      details,
      wav,
      diagram,
      alternatives,
      normalized,
      payload,
    } = current;
    const name = id + (decode ? '-decoded' : '-encoded') + (decode && bytes ? '.bin' : '.txt');
    files = [bytes ? { name, bytes } : { name, text }];
    if (decode && bytes && !binary) files.unshift({ name: id + '-decoded.txt', text });
    if (bytes && decode) view.save.textContent = '下载原字节';
    else view.save.textContent = '下载文本';
    // Raw output is the default download. Readable views can still be copied or recorded.
    current.filename = name;
    view.save.disabled = false;
    view.use.textContent = normalized ? '采用规范编码' : decode ? '转为编码输入' : '转为解码输入';
    view.use.disabled = !!alternatives;
    view.root.querySelector('.ui-result-jump').hidden = false;
    displayField.hidden = !bytes;
    display.value = 'primary';
    show();
    note.textContent = info || '';
    if (alternatives)
      extra.append(
        Toolbar({
          children: alternatives.map(([v, label, chunk]) =>
            Button({ text: label, on: { click: () => choose(v, chunk) } }),
          ),
        }),
      );
    if (current.blocks)
      extra.append(
        fileButton(
          '下载 rpuntaie 分块文件',
          id + '.b128',
          current.blocks,
          'application/octet-stream',
        ),
      );
    if (diagram) illustration(current);
    if (wav) {
      player = element('audio', {
        attrs: {
          controls: true,
          src: url(wav, 'audio/wav'),
          'aria-label': '试听旋律',
          preload: 'metadata',
        },
      });
      extra.append(player, fileButton('下载 WAV', id + '.wav', wav, 'audio/wav'));
    }
    if (details) {
      const body = Box({
        children: [
          element('pre', { className: 'codec-report', text: preview(details) }),
          fileButton('下载完整记录', id + '-steps.txt', utf8(details), 'text/plain;charset=utf-8'),
        ],
      });
      more.append(fold(id === 'noita-eyes' ? '三角形与字符逐步记录' : '查看转换明细', body));
    }
    if (normalized) {
      const buttons = [
        fileButton(
          '下载规范编码',
          id + '-standard.txt',
          utf8(normalized),
          'text/plain;charset=utf-8',
        ),
      ];
      if (payload.length)
        buttons.push(
          fileButton('下载提取字节', id + '-tail.bin', payload, 'application/octet-stream'),
        );
      extra.append(Toolbar({ children: buttons }));
    }
    recording.publish(() => (files.length === 1 ? files[0] : { files: [...files] }));
  }
  return { publish, clear, stopMedia };
}
