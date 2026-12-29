import { element as uiElement, Box } from '../ui/index.js';
import { $, field, area, button, status, action, setStatus, download } from '../round1/common.js';
import { surface, source, workerJob } from './common.js';
import { colorValues } from './image-engine.js';
import { resultRecording, canvasRecord } from '../result-recording.js';
export function initComparisons(panel, getImage, decodeImage) {
  const node = uiElement('div');
  node.append(
    surface(
      `<h2>双图比较</h2><div class="r1-controls">${field('图片 A 来源', `<select id="compare-source"><option value="original">原始图片</option><option value="view">当前处理视图</option></select>`)}${field('图片 B（最多 32 MB / 800 万像素）', `<input id="compare-input" type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/tiff,.tif,.tiff">`)}</div><p id="compare-info" class="file-info">尚未选择图片 B</p><div class="r1-controls">${field('比较方式', `<select id="compare-mode"><option value="overlay">半透明叠加</option><option value="difference">逐通道绝对差值</option><option value="xor">逐位异或 XOR</option><option value="perceptual">感知差异标记</option></select>`)}${field('图片 B 占比 / 0–1', `<input id="compare-opacity" type="number" min="0" max="1" step="0.05" value="0.5">`)}${field('感知阈值 / 0–1', `<input id="compare-threshold" type="number" min="0" max="1" step="0.01" value="0.1">`)}${button('compare-run', '比较图片', true)}${button('compare-stop', '停止')}${button('compare-save', '下载比较结果')}</div>${status('compare-status')}<canvas id="compare-canvas" class="r2-canvas" hidden aria-label="双图比较结果"></canvas>`,
    ),
  );
  node.append(
    surface(
      `<h2>像素取色与颜色换算</h2><div class="r1-controls">${field('取色来源', `<select id="color-source"><option value="original">原始图片 A</option><option value="view">当前处理视图 A</option><option value="comparison">比较结果</option></select>`)}${button('color-load', '显示取色图片', true)}${field('X / 从 0 开始', `<input id="color-x" type="number" min="0" value="0">`)}${field('Y / 从 0 开始', `<input id="color-y" type="number" min="0" value="0">`)}${button('color-read', '读取像素')}</div><canvas id="color-canvas" class="r2-canvas" hidden aria-label="点击取色图片"></canvas><div class="r1-controls">${field('也可直接输入颜色', `<input id="color-hex" placeholder="#ff8800" maxlength="9">`)}${button('color-convert', '换算颜色')}${button('color-save', '导出取色记录')}${button('color-clear', '清空记录')}</div>${field('颜色值', area('color-output', '', 7))}<div id="color-swatches" class="r2-colors"></div>${status('color-status')}`,
    ),
  );
  panel.querySelector('.tool-provenance').before(node);
  const comparisonRecording = resultRecording({
      id: 'comparison-result',
      anchor: $('compare-canvas'),
      panel,
      source: 'image',
      onLeave: (reason) => {
        if (reason === 'panel-leave') clear();
        else cancelComparison();
        loading++;
        decoder?.abort();
      },
    }),
    colorRecording = resultRecording({
      id: 'color-result',
      anchor: $('color-save').parentElement,
      panel,
    });
  let second = null,
    decoder = null,
    revision = 0,
    result = null,
    colors = [],
    sample = null,
    loading = 0;
  const job = workerJob(new URL('./image-worker.js', import.meta.url), 'compare-status');
  $('color-output').readOnly = true;
  $('color-save').disabled = true;
  function clearColors(message = '') {
    colorRecording.clear();
    colors = [];
    $('color-swatches').replaceChildren();
    $('color-output').value = '';
    $('color-save').disabled = true;
    setStatus('color-status', message);
  }
  function resetSample() {
    colorRecording.clear();
    sample = null;
    $('color-canvas').hidden = true;
    $('color-output').value = '';
    setStatus('color-status', '');
  }
  function cancelComparison() {
    comparisonRecording.clear();
    revision++;
    job.cancel();
    $('compare-canvas').hidden = true;
    setStatus('compare-status', '');
  }
  function clear() {
    cancelComparison();
    result = null;
    if ($('color-source').value === 'comparison') resetSample();
  }
  document.addEventListener('arg:imagechange', () => {
    clear();
    sample = null;
    $('color-canvas').hidden = true;
    clearColors();
  });
  document.addEventListener('arg:nativetaskchange', ({ detail }) => {
    if (detail.panel !== 'image') return;
    // The route emits leave before it knows which image task will open.
    // Preserve the completed pixels only for the explicit color source.
    if (detail.reason === 'leave' || detail.id === 'native:image-color') cancelComparison();
    else clear();
    resetSample();
  });
  document.addEventListener('arg:imageviewchange', () => {
    if ($('compare-source').value === 'view') clear();
    if ($('color-source').value === 'view') resetSample();
  });
  for (const id of ['compare-source', 'compare-mode', 'compare-opacity', 'compare-threshold'])
    $(id).oninput = clear;
  const secondPreview = Box({ hidden: true });
  $('compare-info').after(secondPreview);
  $('compare-input').onchange = async () => {
    const gen = ++loading;
    decoder?.abort();
    decoder = new AbortController();
    clear();
    second = null;
    secondPreview.hidden = true;
    secondPreview.replaceChildren();
    $('compare-info').textContent = '尚未选择图片 B';
    try {
      const file = $('compare-input').files[0];
      if (!file) return;
      if (file.size > 32 * 1024 * 1024) throw Error('图片 B 超过 32 MB。');
      const decoded = await decodeImage(file, decoder.signal);
      if (gen !== loading) return;
      second = decoded;
      const c = uiElement('canvas');
      draw(c, decoded);
      $('compare-info').textContent = `${file.name} · ${c.width} × ${c.height}`;
      c.classList.add('input-original-canvas');
      c.setAttribute('aria-label', '所选图片 B：' + file.name);
      secondPreview.replaceChildren(c);
      secondPreview.hidden = false;
      setStatus('compare-status', '图片 B 已载入。');
    } catch (e) {
      if (gen === loading) setStatus('compare-status', e?.message || String(e), true);
    }
  };
  function input(kind) {
    const image = getImage(kind);
    if (!image) throw Error('请先在上方选择图片 A。');
    return image;
  }
  function draw(c, image) {
    c.width = image.width;
    c.height = image.height;
    c.getContext('2d').putImageData(new ImageData(image.pixels, image.width, image.height), 0, 0);
    c.hidden = false;
  }
  action('compare-run', 'compare-status', async () => {
    clear();
    const gen = revision,
      a = input($('compare-source').value);
    if (!second) throw Error('请选择图片 B。');
    if (a.width !== second.width || a.height !== second.height)
      throw Error(
        `尺寸不同：A 为 ${a.width} × ${a.height}，B 为 ${second.width} × ${second.height}。请先裁剪到相同尺寸。`,
      );
    setStatus('compare-status', '正在比较…');
    try {
      const r = await job.run({
        a: a.pixels,
        b: second.pixels,
        width: a.width,
        height: a.height,
        mode: $('compare-mode').value,
        opacity: +$('compare-opacity').value,
        threshold: +$('compare-threshold').value,
      });
      if (gen !== revision) return;
      result = { pixels: r.pixels, width: a.width, height: a.height };
      draw($('compare-canvas'), result);
      const captured = result;
      comparisonRecording.publish(() => {
        const canvas = uiElement('canvas');
        draw(canvas, captured);
        return canvasRecord(canvas, '图片比较.png');
      });
      setStatus(
        'compare-status',
        `完成 · 差异 ${r.changed} / ${r.total} 像素（${((r.changed / r.total) * 100).toFixed(3)}%）。`,
      );
    } catch (e) {
      if (gen === revision) throw e;
    }
  });
  $('compare-stop').onclick = () => {
    clear();
    setStatus('compare-status', '已停止。');
  };
  action('compare-save', 'compare-status', () => {
    if (!result) throw Error('请先比较图片。');
    $('compare-canvas').toBlob((b) => b && download(b, '图片比较.png', 'image/png'));
  });
  $('color-source').onchange = resetSample;
  action('color-load', 'color-status', () => {
    sample = $('color-source').value === 'comparison' ? result : input($('color-source').value);
    if (!sample) throw Error('请先生成比较结果。');
    draw($('color-canvas'), sample);
    setStatus('color-status', '点击图像取色，或输入坐标读取像素。');
  });
  function record(rgba, label) {
    const text = label + '\n' + colorValues(rgba);
    $('color-output').value = text;
    colors.push(text);
    if (colors.length > 128) colors.shift();
    $('color-save').disabled = false;
    colorRecording.publish({ text: colors.join('\n\n'), name: '颜色记录.txt' });
    const b = uiElement('button');
    b.className = 'secondary-button';
    const swatch = uiElement('span');
    swatch.className = 'r2-swatch';
    swatch.style.backgroundColor = `rgba(${rgba.slice(0, 3).join(',')},${rgba[3] / 255})`;
    b.append(swatch, document.createTextNode(label));
    b.onclick = () => {
      $('color-output').value = text;
    };
    $('color-swatches').append(b);
    if ($('color-swatches').children.length > 128) $('color-swatches').firstChild.remove();
    setStatus('color-status', `已记录 ${colors.length} 种取色（最多 128 条）。`);
  }
  function read() {
    if (!sample) throw Error('请先显示取色图片。');
    const x = $('color-x').valueAsNumber,
      y = $('color-y').valueAsNumber;
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw Error('请填写 X 和 Y 像素坐标。');
    if (
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      x < 0 ||
      y < 0 ||
      x >= sample.width ||
      y >= sample.height
    )
      throw Error('像素坐标超出图片范围。');
    const i = (y * sample.width + x) * 4;
    record([...sample.pixels.slice(i, i + 4)], `(${x}, ${y})`);
  }
  action('color-read', 'color-status', read);
  // Chromium rounds click coordinates down to CSS pixels even when the
  // canvas is positioned at a fractional offset. Pointer events retain them.
  let release;
  $('color-canvas').onpointerup = (event) => {
    release = event;
  };
  $('color-canvas').onclick = (e) => {
    const point =
      release &&
      release.pointerId === e.pointerId &&
      Math.floor(release.clientX) === e.clientX &&
      Math.floor(release.clientY) === e.clientY
        ? release
        : e;
    release = null;
    if (!sample) return;
    const canvas = e.currentTarget,
      r = canvas.getBoundingClientRect(),
      style = getComputedStyle(canvas),
      inset = (edge) =>
        parseFloat(style['border' + edge + 'Width']) + parseFloat(style['padding' + edge]),
      left = inset('Left'),
      top = inset('Top'),
      width = r.width - left - inset('Right'),
      height = r.height - top - inset('Bottom');
    // .r2-canvas uses object-fit: contain, centered in the content box.
    const scale = Math.min(width / sample.width, height / sample.height);
    if (!(scale > 0)) return;
    const x = Math.floor(
        (point.clientX - r.left - left - (width - sample.width * scale) / 2) / scale,
      ),
      y = Math.floor((point.clientY - r.top - top - (height - sample.height * scale) / 2) / scale);
    if (x < 0 || x >= sample.width || y < 0 || y >= sample.height) return;
    $('color-x').value = x;
    $('color-y').value = y;
    read();
  };
  action('color-convert', 'color-status', () => {
    const h = $('color-hex').value.trim();
    if (!/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(h)) throw Error('请输入 #RRGGBB 或 #RRGGBBAA。');
    const values = h
      .slice(1)
      .match(/../g)
      .map((s) => parseInt(s, 16));
    if (values.length === 3) values.push(255);
    record(values, h.toUpperCase());
  });
  action('color-save', 'color-status', () => {
    if (!colors.length) throw Error('尚未记录颜色。');
    download(colors.join('\n\n'), '颜色记录.txt');
  });
  $('color-clear').onclick = () => clearColors('记录已清空。');
  source(
    panel,
    'Pixelmatch 8.0.0',
    'https://github.com/mapbox/pixelmatch',
    '感知差异检测与标记 · ISC',
  );
  source(
    panel,
    'Chroma.js 3.2.0',
    'https://github.com/gka/chroma.js',
    'RGB、HSL、HSV、Lab、CMYK 颜色换算 · BSD-3-Clause / Apache-2.0',
  );
  return node;
}
