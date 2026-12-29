import { decodeImage, imageTask } from './image-io.js';
import { captureFailure } from './feedback/model.js';
import { element as uiElement, Option, tabsController, onDisconnect } from './ui/index.js';
import { rgbaPreview } from './image-png.js';
import { hexDump } from './media.js';
import { ImageInspector } from './image-inspect.js';
import { resultRecording } from './result-recording.js';
import { mountStegExtras } from './image-steg-view.js';
const $ = (id) => document.getElementById(id);
const channels = { rgb: 'RGB 叠加', r: '红色', g: '绿色', b: '蓝色', a: '透明度' };
function download(data, name, type) {
  const url = URL.createObjectURL(new Blob([data], { type })),
    link = uiElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
import { svgInspector } from './material-tools/svg.js';
export function initImageTools() {
  let image = null,
    bytes = null,
    activeJob = null,
    loading = null,
    exporting = null,
    currentView = null,
    generation = 0,
    engine = 'basic';
  let resultKind = null,
    analysisRevision = 0,
    analysisBusy = false,
    analysisTimer,
    viewRevision = 0,
    renderEngine = true;
  const inspector = new ImageInspector(),
    canvas = $('image-canvas');
  let reportText = '';
  const recording = resultRecording({
      id: 'image-result',
      anchor: $('image-copy'),
      source: 'image',
    }),
    imageRecording = resultRecording({
      id: 'image-view',
      anchor: $('image-download'),
      source: 'image',
    });
  imageRecording.buttons[0].textContent = '将当前图片加入笔记本';
  imageRecording.buttons[1].textContent = '将当前图片加入白板 / 脑图';
  // Canvas is display-only. Reading it back would premultiply transparent
  // RGB and irreversibly round low bits used by extraction and comparison.
  function cancelExport() {
    exporting?.controller.abort();
    exporting = null;
  }
  async function readViewPNG() {
    if (!currentView) throw Error('请先选择图片。');
    if (!exporting) {
      const { pixels, samples, width, height } = currentView;
      const controller = new AbortController();
      const operation = imageTask(
        { action: 'png-write', pixels: samples ?? pixels, width, height },
        controller.signal,
      )
        .then((bytes) => new Blob([bytes], { type: 'image/png' }))
        .finally(() => {
          if (exporting?.controller === controller) exporting = null;
        });
      exporting = { controller, operation };
    }
    return exporting.operation;
  }
  const publishImage = () => {
    if (!image || !currentView) {
      imageRecording.clear();
      return;
    }
    const original = image.file,
      snapshot = currentView;
    imageRecording.publish(async () => {
      const blob = await readViewPNG();
      if (snapshot !== currentView) throw Error('图片视图已经变化，请重新选择素材。');
      const file = new File([blob], snapshot.embedded ? 'StegOnline嵌入.png' : '当前处理视图.png', {
        type: blob.type,
      });
      return { files: snapshot.embedded ? [file] : [original, file] };
    });
  };
  const viewChanged = () => {
    viewRevision++;
    publishImage();
    if (resultKind === 'barcode') result();
  };
  document.addEventListener('arg:imageviewchange', viewChanged);
  onDisconnect(canvas, () => {
    stop();
    loading?.abort();
    cancelExport();
    analysisRevision++;
    clearTimeout(analysisTimer);
    inspector.cancel();
    analysisBusy = false;
    document.removeEventListener('arg:imageviewchange', viewChanged);
  });
  const analysisButtons = ['image-qr', 'image-exif', 'image-png', 'barcode-read'];
  function status(text, error = false) {
    $('image-status').textContent = text;
    $('image-status').classList.toggle('error', error);
  }
  function ready(value) {
    if (value) publishImage();
    else imageRecording.clear();
    $('image-download').disabled = !value || !currentView;
    for (const id of ['image-view', 'image-remap', 'image-overview', 'lsb-run'])
      $(id).disabled = !value;
    for (const id of analysisButtons) {
      const button = $(id);
      if (button) button.disabled = !value || analysisBusy;
    }
    $('image-analysis-cancel').hidden = !analysisBusy;
  }
  function stop() {
    activeJob?.abort();
    activeJob = null;
  }
  function cancelAnalysis() {
    analysisRevision++;
    clearTimeout(analysisTimer);
    inspector.cancel();
    analysisBusy = false;
    ready(!!image);
  }
  function result(text = '', kind = null, label = '等待分析', binary = null) {
    resultKind = kind;
    bytes = binary;
    reportText = text;
    $('image-output').value = text.slice(0, 200000);
    $('image-result-kind').textContent =
      label + (text.length > 200000 ? ' · 仅预览前 20 万字符，复制或下载可获取完整结果' : '');
    recording.publish(binary ? { bytes: binary } : text ? { text } : null);
    $('lsb-download').disabled = !binary?.length;
    $('image-copy').disabled = !text;
    $('image-save-text').disabled = !text;
  }
  function clearExtraction() {
    if (resultKind === 'extract') result();
  }
  // External recognizers use the image owner's result model rather than
  // writing the visible textarea independently of notes/transfer actions.
  // The lease ends synchronously on input, view, source or task invalidation;
  // a non-terminable WASM promise may finish, but cannot publish after that.
  function beginExternalTextResult() {
    if (!image) throw Error('请先选择图片。');
    stop();
    cancelAnalysis();
    result();
    analysisBusy = true;
    ready(true);
    const source = image,
      captured = generation,
      revision = analysisRevision,
      view = viewRevision,
      selection = $('image-analysis-source').value;
    let finished = false;
    const ownsResult = () =>
      !finished &&
      canvas.isConnected &&
      source === image &&
      captured === generation &&
      revision === analysisRevision;
    const isCurrent = () =>
      ownsResult() && view === viewRevision && selection === $('image-analysis-source')?.value;
    return {
      isCurrent,
      publish(text, label = '多制式条码') {
        if (!isCurrent()) return false;
        finished = true;
        analysisBusy = false;
        result(String(text || ''), 'barcode', label);
        ready(!!image);
        return true;
      },
      clear() {
        if (!ownsResult()) return false;
        finished = true;
        cancelAnalysis();
        result();
        return true;
      },
    };
  }
  function draw(pixels, width, height, embedded = false, plane = null) {
    const replacedEmbedding = currentView?.embedded && !embedded;
    cancelExport();
    canvas.width = width;
    canvas.height = height;
    const samples =
      pixels === image?.pixels
        ? image?.samples
        : pixels instanceof Uint16Array
          ? pixels
          : undefined;
    const data =
      pixels instanceof Uint16Array
        ? rgbaPreview(pixels)
        : pixels instanceof Uint8ClampedArray
          ? pixels
          : new Uint8ClampedArray(pixels);
    canvas.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0);
    currentView = { pixels: data, width, height, samples, embedded, plane };
    $('image-download').disabled = false;
    if (replacedEmbedding) clearSteg();
    $('image-download').textContent = embedded ? '下载嵌入结果 PNG' : '下载当前视图';
    document.dispatchEvent(new Event('arg:imageviewchange'));
  }
  function resetEmbedding() {
    if (!image || !currentView?.embedded) return;
    currentView = null;
    $('image-mode').value = 'original';
    viewFields();
    draw(image.pixels, image.width, image.height);
    $('image-download').textContent = '下载原图视图 PNG';
    status('嵌入结果已清除，当前显示原图。');
  }
  function request(action, options = {}, source = image) {
    stop();
    activeJob = new AbortController();
    const samples = ['adjust', 'remap'].includes(action) ? null : source.samples;
    const stored = ['aperi-plane', 'steg-plane', 'extract'].includes(action)
      ? source.storedPixels
      : null;
    return imageTask(
      {
        action,
        pixels: samples ?? stored ?? source.pixels,
        width: source.width,
        height: source.height,
        ...options,
      },
      activeJob.signal,
    );
  }
  function planeOperation(channel) {
    if (!['r', 'g', 'b', 'a', 'rgb'].includes(channel)) return null;
    return engine === 'steg' ? 'steg-plane' : 'aperi-plane';
  }
  function viewFields() {
    const mode = $('image-mode').value;
    $('image-plane-field').hidden = !['r', 'g', 'b', 'a', 'rgb'].includes(mode);
    $('image-contrast-field').hidden = mode !== 'contrast';
    $('image-bit-label').textContent =
      $('image-bit').value === '0' ? '0（最低位）' : $('image-bit').value;
    $('image-contrast-label').textContent = $('image-contrast').value;
  }
  async function view() {
    viewFields();
    if (!image) return;
    cancelAnalysis();
    const captured = generation;
    try {
      const channel = $('image-mode').value,
        bit = +$('image-bit').value;
      status('正在生成图像…');
      if (channel === 'original') {
        stop();
        draw(image.pixels, image.width, image.height);
        status('显示原始图片');
        return;
      }
      const plane = planeOperation(channel);
      const replacingEmbedding = currentView?.embedded;
      cancelExport();
      currentView = null;
      if (replacingEmbedding) clearSteg();
      canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
      $('image-download').disabled = true;
      document.dispatchEvent(new Event('arg:imageviewchange'));
      const pixels = await request(
        plane || 'adjust',
        plane ? { channel, bit } : { mode: channel, contrast: +$('image-contrast').value },
      );
      if (captured !== generation) return;
      draw(pixels, image.width, image.height, false, plane);
      status(
        plane
          ? `${engine === 'steg' ? 'StegOnline' : 'AperiSolve'} · ${channels[channel]}通道，第 ${bit} 位`
          : '图像调整 · ' + $('image-mode').selectedOptions[0].textContent,
      );
    } catch (error) {
      captureFailure(error);
      if (captured === generation && error.message !== '任务已取消') status(error.message, true);
    }
  }
  function applyEngine(name) {
    engine = name;
    stop();
    cancelAnalysis();
    $('image-view-controls').hidden = name === 'inspect';
    $('image-gallery').hidden = name !== 'aperi';
    $('image-mode').querySelector('[value=rgb]').hidden = name === 'steg';
    const changed = name === 'steg' && $('image-mode').value === 'rgb';
    if (changed) $('image-mode').value = 'r';
    // Native navigation keeps a usable processed view. Recompute if a
    // channel became unsupported or the active bit-plane polarity changed.
    const differentPlane =
      currentView?.plane && currentView.plane !== planeOperation($('image-mode').value);
    if ((renderEngine || changed || differentPlane || !currentView) && name !== 'inspect' && image)
      view();
    else viewFields();
  }
  const engineBar = document.querySelector('.image-engine-tabs');
  const engineTabs = tabsController(
    engineBar,
    [...engineBar.querySelectorAll('[data-image-engine]')].map((button) => [
      button.dataset.imageEngine,
      button.textContent,
      $(button.getAttribute('aria-controls')),
      button,
    ]),
    { initial: 'basic', onSelect: applyEngine },
  );
  function selectEngine(name, { render = true } = {}) {
    renderEngine = render;
    try {
      return engineTabs.select(name);
    } finally {
      renderEngine = true;
    }
  }
  const table = $('steg-bit-table');
  function bitRow(channel) {
    const row = uiElement('div');
    row.className = 'steg-bit-row';
    const label = uiElement('span');
    label.textContent = channels[channel];
    row.append(label);
    appendBits(row, channel, 0);
    return row;
  }
  function appendBits(row, channel, start) {
    const next = row.querySelector('label');
    for (let bit = start + 7; bit >= start; bit--) {
      const cell = uiElement('label'),
        input = uiElement('input');
      input.type = 'checkbox';
      input.dataset.channel = channel;
      input.dataset.bit = bit;
      input.checked = channel === 'r' && bit === 0;
      input.setAttribute('aria-label', `${channels[channel]}第 ${bit} 位`);
      cell.append(input, document.createTextNode(String(bit)));
      row.insertBefore(cell, next);
    }
  }
  for (const channel of 'rgba') table.append(bitRow(channel));
  function configureDepth(wide) {
    const depth = wide ? 16 : 8,
      quick = $('lsb-simple-bit');
    if (+$('image-bit').value >= depth) $('image-bit').value = '0';
    $('image-bit').max = String(depth - 1);
    $('steg-embed-bit').max = String(depth - 1);
    if (+$('steg-embed-bit').value >= depth) $('steg-embed-bit').value = '0';
    $('image-overview').textContent = '生成 ' + depth * 5 + ' 个图层总览';
    if (quick.options.length === depth) return;
    if (wide) {
      for (let bit = 8; bit < depth; bit++) quick.append(Option(String(bit), String(bit)));
      for (const row of table.children)
        appendBits(row, row.querySelector('input').dataset.channel, 8);
    } else {
      const reset = +quick.value >= depth;
      while (quick.options.length > depth) quick.remove(depth);
      for (const box of table.querySelectorAll('input'))
        if (+box.dataset.bit >= depth) box.parentNode.remove();
      if (reset) {
        quick.value = '0';
        preset();
      }
    }
  }
  function extractionChanged() {
    stop();
    clearExtraction();
    if (image) status('');
    clearSteg();
  }
  function preset() {
    const choice = $('lsb-preset').value,
      bit = +$('lsb-simple-bit').value;
    if (choice !== 'custom') {
      for (const box of table.querySelectorAll('input'))
        box.checked = choice.includes(box.dataset.channel) && +box.dataset.bit === bit;
      $('lsb-channels').value = choice === 'bgr' ? 'bgra' : choice === 'a' ? 'argb' : 'rgba';
    }
    extractionChanged();
  }
  $('lsb-preset').onchange = preset;
  $('lsb-simple-bit').onchange = preset;
  table.onchange = () => {
    $('lsb-preset').value = 'custom';
    extractionChanged();
  };
  for (const id of ['lsb-channels', 'lsb-pixel-order', 'lsb-bit-order', 'lsb-trim'])
    $(id).onchange = extractionChanged;
  $('lsb-offset').oninput = extractionChanged;
  let svgFile = null;
  const svgTool = svgInspector(() => svgFile);
  svgTool.root.dataset.svgInspector = '';
  svgTool.root.hidden = true;
  $('image-info').after(svgTool.root);
  async function load(file, { isCurrent = () => true } = {}) {
    if (!isCurrent()) return false;
    document.dispatchEvent(new Event('arg:imagechange'));
    const current = ++generation;
    loading?.abort();
    loading = null;
    cancelExport();
    currentView = null;
    stop();
    cancelAnalysis();
    image = null;
    result();
    ready(false);
    $('image-gallery').replaceChildren();
    $('image-empty').hidden = false;
    canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
    svgTool.clear();
    svgFile = /\.svg$/i.test(file.name) || file.type === 'image/svg+xml' ? file : null;
    svgTool.root.hidden = !svgFile;
    if (svgFile) {
      $('image-info').textContent = file.name + ' · SVG 矢量图';
      svgTool.root.open = true;
      status('可在 SVG 图层与结构检查中读取矢量内容。');
      return true;
    }
    $('image-info').textContent = '正在读取：' + file.name;
    status('正在读取图片…');
    loading = new AbortController();
    try {
      const { pixels, samples, storedPixels, width, height, method } = await decodeImage(
        file,
        loading.signal,
      );
      if (current !== generation || !isCurrent()) return false;
      image = { pixels, samples, storedPixels, width, height, file };
      configureDepth(!!samples);
      $('image-info').textContent =
        `${file.name} · ${width} × ${height} · ${(file.size / 1024).toFixed(1)} KB · ${method}`;
      $('image-empty').hidden = true;
      $('image-mode').value = 'original';
      viewFields();
      draw(pixels, width, height);
      ready(true);
      status('图片已载入');
      document.dispatchEvent(new Event('arg:imageready'));
      return true;
    } catch (error) {
      if (current === generation && isCurrent()) {
        captureFailure(error);
        $('image-info').textContent = '未载入：' + file.name;
        status(typeof error === 'string' ? 'PNG 解码失败：' + error : error.message, true);
      }
      return false;
    } finally {
      if (current === generation) loading = null;
    }
  }
  $('image-input').onchange = (event) => {
    const file = event.target.files[0];
    event.target.value = '';
    if (file) load(file);
  };
  $('image-view').onclick = view;
  $('image-mode').onchange = view;
  $('image-bit').oninput = view;
  $('image-contrast').oninput = view;
  $('image-remap').onclick = async () => {
    if (!image) return;
    cancelAnalysis();
    const current = generation;
    try {
      status('正在重映射颜色…');
      const map = crypto.getRandomValues(new Uint8Array(256)),
        pixels = await request('remap', { map });
      if (current === generation) {
        draw(pixels, image.width, image.height);
        status('AperiSolve · 随机颜色重映射，透明度已保留');
      }
    } catch (error) {
      captureFailure(error);
      if (current === generation && error.message !== '任务已取消') status(error.message, true);
    }
  };
  $('image-overview').onclick = async () => {
    if (!image) return;
    cancelAnalysis();
    const current = generation,
      source = image,
      gallery = $('image-gallery');
    gallery.replaceChildren();
    gallery.hidden = false;
    $('image-overview').disabled = true;
    const rgba = source.samples ?? source.storedPixels ?? source.pixels,
      depth = source.samples ? 16 : 8,
      ratio = Math.min(1, 160 / Math.max(source.width, source.height)),
      width = Math.max(1, Math.round(source.width * ratio)),
      height = Math.max(1, Math.round(source.height * ratio)),
      pixels = new rgba.constructor(width * height * 4);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const offset =
          (Math.min(source.height - 1, Math.floor(y / ratio)) * source.width +
            Math.min(source.width - 1, Math.floor(x / ratio))) *
          4;
        pixels.set(rgba.subarray(offset, offset + 4), (y * width + x) * 4);
      }
    try {
      for (const channel of ['rgb', 'r', 'g', 'b', 'a'])
        for (let bit = 0; bit < depth; bit++) {
          status(`正在生成图层总览 · ${gallery.children.length + 1} / ${depth * 5}`);
          const plane = await request('aperi-plane', { channel, bit }, { pixels, width, height });
          if (current !== generation || engine !== 'aperi') return;
          const button = uiElement('button');
          button.className = 'image-plane-card';
          const thumbnail = uiElement('canvas');
          thumbnail.width = width;
          thumbnail.height = height;
          thumbnail.getContext('2d').putImageData(new ImageData(plane, width, height), 0, 0);
          button.append(thumbnail, document.createTextNode(`${channels[channel]} · 第 ${bit} 位`));
          button.onclick = () => {
            $('image-mode').value = channel;
            $('image-bit').value = bit;
            view();
            canvas.scrollIntoView({ block: 'center', behavior: 'smooth' });
          };
          gallery.append(button);
        }
      status('已生成 ' + depth * 5 + ' 个图层 · 点击图层查看原尺寸');
    } catch (error) {
      captureFailure(error);
      if (current === generation && error.message !== '任务已取消') status(error.message, true);
    } finally {
      if (current === generation) $('image-overview').disabled = !image;
    }
  };
  $('lsb-run').onclick = async () => {
    if (!image) return;
    cancelAnalysis();
    result();
    const current = generation;
    try {
      const selectedBits = { r: [], g: [], b: [], a: [] };
      for (const box of table.querySelectorAll('input:checked'))
        selectedBits[box.dataset.channel].push(+box.dataset.bit);
      status('正在使用 StegOnline 提取数据…');
      const data = await request('extract', {
        selectedBits,
        pixelOrder: $('lsb-pixel-order').value,
        bitOrder: $('lsb-bit-order').value,
        channelOrder: $('lsb-channels').value,
        trim: $('lsb-trim').checked,
        offset: Number($('lsb-offset').value),
      });
      if (current !== generation) return;
      result(
        `提取 ${data.length} 个完整字节\n\nUTF-8 预览：\n${new TextDecoder().decode(data.slice(0, 2048))}\n\n十六进制预览：\n${hexDump(data.slice(0, 2048))}`,
        'extract',
        'StegOnline 隐写提取',
        data,
      );
      status('提取完成 · 无隐藏数据时也可能出现随机字节');
    } catch (error) {
      captureFailure(error);
      if (current === generation && error.message !== '任务已取消') status(error.message, true);
    }
  };
  async function analyze(kind) {
    if (!image || analysisBusy) return;
    stop();
    cancelAnalysis();
    result();
    analysisBusy = true;
    ready(true);
    const revision = analysisRevision,
      captured = generation;
    try {
      const timeout = new Promise((_, reject) => {
        analysisTimer = setTimeout(() => {
          inspector.cancel();
          reject(Error('图片分析超时，请使用较小图片并重试'));
        }, 60000);
      });
      const output = await Promise.race([
        inspector.run(kind, image, {
          source: $('image-analysis-source').value,
          view: currentView,
          progress: (text) => {
            if (revision === analysisRevision && captured === generation) status(text);
          },
        }),
        timeout,
      ]);
      if (revision !== analysisRevision || captured !== generation) return;
      result(output.text, kind, output.label);
      if (kind === 'qr' && !output.found) {
        recording.clear();
      }
      status(
        kind === 'png'
          ? '数据块读取完成'
          : kind === 'exif'
            ? '元数据读取完成'
            : output.found
              ? '二维码识别完成'
              : '未找到二维码',
      );
    } catch (error) {
      captureFailure(error);
      if (revision === analysisRevision && captured === generation) status(error.message, true);
    } finally {
      if (revision === analysisRevision) {
        clearTimeout(analysisTimer);
        analysisBusy = false;
        ready(!!image);
      }
    }
  }
  for (const kind of ['qr', 'exif', 'png']) $('image-' + kind).onclick = () => analyze(kind);
  $('image-analysis-cancel').onclick = () => {
    cancelAnalysis();
    result();
    status('已停止图片分析');
  };
  for (const id of ['image-analysis-source'])
    $(id).onchange = () => {
      cancelAnalysis();
      if (['qr', 'barcode'].includes(resultKind)) result();
      if (image) status('');
    };
  $('lsb-download').onclick = () =>
    bytes && download(bytes, 'stegonline-extracted.bin', 'application/octet-stream');
  $('image-save-text').onclick = () =>
    download(reportText, 'image-analysis.txt', 'text/plain;charset=utf-8');
  $('image-download').onclick = async () => {
    const snapshot = currentView;
    try {
      const blob = await readViewPNG();
      if (snapshot === currentView) download(blob, 'image-analysis.png', 'image/png');
    } catch (error) {
      if (snapshot === currentView && error.message !== '任务已取消') status(error.message, true);
    }
  };
  $('image-copy').onclick = async () => {
    const revision = analysisRevision,
      text = reportText;
    const current = () => revision === analysisRevision && text === reportText;
    try {
      await navigator.clipboard.writeText(text);
      if (current()) status('结果已复制');
    } catch {
      if (current()) status('复制失败，请选中结果手动复制', true);
    }
  };
  window.addEventListener('pagehide', () => {
    loading?.abort();
    cancelExport();
    stop();
    cancelAnalysis();
  });
  const clearSteg = mountStegExtras($('steg-controls'), {
    getImage: () => image,
    decodeImage,
    request,
    stop,
    resetEmbedding,
    apply(pixels, width, height) {
      draw(pixels, width, height, true);
      status('已更新嵌入结果，下载 PNG 可保留透明像素与完整位平面。');
    },
  });
  ready(false);
  selectEngine('basic');
  return {
    getImage: (source) => (source === 'view' ? currentView : image),
    load,
    draw,
    decodeImage,
    readViewPNG,
    selectEngine,
    beginExternalTextResult,
    getRevision: () => ({ generation, viewRevision }),
    getCurrentView: () => (currentView ? { ...currentView, generation, viewRevision } : null),
    cancelTask() {
      if (loading) {
        generation++;
        loading.abort();
        loading = null;
        $('image-info').textContent = '已取消读取图片';
      }
      cancelExport();
      stop();
      cancelAnalysis();
      result();
      status(image ? '图片已载入' : '');
    },
  };
}
