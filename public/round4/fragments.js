import { render as uiRender, setFilePickerFiles } from '../ui/index.js';
import Konva from '../vendor/round4/konva.js';
import {
  $,
  field,
  button,
  number,
  select,
  setStatus,
  download,
  watchSize,
  finite,
  esc,
} from './common.js';
import { clamp, zoomAt, pinchView } from './fragment-geometry.js';
import { resultRecording, canvasRecord } from '../result-recording.js';
import { gridCutter } from './grid-cutter.js';
export function init(root) {
  root.classList.add('frag-root');
  uiRender(
    root,
    `<div class="frag-toolbar">${field('添加图片碎片', '<input id="frag-files" type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple>')}<div class="frag-history">${button('frag-undo', '撤销')}${button('frag-redo', '重做')}${button('frag-export', '下载 PNG', true)}</div></div>
 <div class="frag-workspace"><section class="frag-stage-panel"><div class="frag-viewbar"><div class="frag-modes" role="group" aria-label="拖动方式"><button id="frag-edit" class="secondary-button" aria-pressed="true">移动碎片</button><button id="frag-pan" class="secondary-button" aria-pressed="false">移动画布</button></div><div class="frag-zoom">${button('frag-zoom-out', '缩小')}${button('frag-fit', '适应画布')}${button('frag-zoom-in', '放大')}<output id="frag-zoom-label" aria-label="画布缩放比例">100%</output></div></div>
 <div id="frag-view" class="r4-view" tabindex="0" role="application" aria-label="碎片拼接画布" aria-describedby="frag-gesture-help"></div><p data-tool-help id="frag-gesture-help" class="r4-note">单指或鼠标拖动碎片；双指缩放、平移画布。电脑可滚轮缩放、按住空格拖动画布；方向键微调，Shift 加速。</p><p id="frag-selection" class="frag-selection" aria-live="polite">添加图片后开始拼接</p></section>
 <aside class="frag-inspector"><div class="frag-card">${field('选中碎片', select('frag-select', [['', '尚未添加碎片']]))}<div class="frag-quick" role="group" aria-label="碎片快捷操作">${button('frag-rotate-left', '左转 15°')}${button('frag-rotate-right', '右转 15°')}${button('frag-smaller', '缩小碎片')}${button('frag-larger', '放大碎片')}${button('frag-flip', '水平翻转')}${button('frag-lock', '锁定碎片')}</div>
 <details class="frag-adjust" open><summary>位置微调与透明度</summary><div class="frag-nudge"><div class="frag-arrows" role="group" aria-label="移动选中碎片">${button('frag-left', '←')}${button('frag-up-pos', '↑')}${button('frag-down-pos', '↓')}${button('frag-right', '→')}</div>${field(
   '步长 / 像素',
   select('frag-step', [
     ['1', '1 像素'],
     ['10', '10 像素'],
     ['50', '50 像素'],
   ]),
 )}</div>${field('不透明度', '<input id="frag-opacity-slider" type="range" min="0" max="1" step="0.01" value="1">')}</details>
 <details class="frag-adjust"><summary>精确变换</summary><div class="frag-fields">${field('X / 像素', number('frag-x', 0, -100000, 100000))}${field('Y / 像素', number('frag-y', 0, -100000, 100000))}${field('角度', number('frag-angle', 0, -3600, 3600))}${field('比例', number('frag-scale', 1, 0.01, 20, 0.01))}${field('不透明度', number('frag-opacity', 1, 0, 1, 0.01))}${button('frag-apply', '应用变换', true)}</div></details>
 <div class="frag-quick">${button('frag-up', '置于顶层')}${button('frag-down', '置于底层')}${button('frag-remove', '移除碎片')}</div></div>
 <details class="frag-card frag-canvas-settings"><summary>画布设置</summary><div class="frag-fields">${field('画布宽', number('frag-width', 1000, 100, 4096, 1))}${field('画布高', number('frag-height', 700, 100, 4096, 1))}${button('frag-resize', '调整画布')}</div>${button('frag-clear', '重置拼接台')}</details></aside></div>`,
  );
  const picker = $('frag-files');
  const recording = resultRecording({
    id: 'fragments-result',
    anchor: $('frag-export').parentElement,
    source: 'image',
    onLeave: () => {
      if (decoding === version) setStatus('fragments-status', '已取消添加图片。');
      version++;
      if (picker.files.length) syncPicker();
    },
  });
  const host = $('frag-view'),
    stage = new Konva.Stage({ container: host, width: 800, height: 460 }),
    layer = new Konva.Layer();
  stage.add(layer);
  const bg = new Konva.Rect({ fill: '#fff', listening: false }),
    outline = new Konva.Transformer({
      listening: false,
      rotateEnabled: false,
      enabledAnchors: [],
      borderStroke: '#d48806',
      borderStrokeWidth: 2,
      padding: 2,
    });
  layer.add(bg, outline);
  let width = 1000,
    height = 700,
    nodes = [],
    selected = null,
    serial = 0,
    version = 0,
    decoding = null,
    mode = 'edit',
    space = false,
    fitScale = 1,
    isFit = true,
    history = [],
    cursor = -1,
    gesture = null;
  const assets = new Map(),
    pointers = new Map();
  const changedIds = [
    'frag-rotate-left',
    'frag-rotate-right',
    'frag-smaller',
    'frag-larger',
    'frag-flip',
    'frag-left',
    'frag-up-pos',
    'frag-down-pos',
    'frag-right',
    'frag-apply',
    'frag-up',
    'frag-down',
    'frag-remove',
  ];
  const attrs = (n) => ({
    id: n.id(),
    x: n.x(),
    y: n.y(),
    rotation: n.rotation(),
    scaleX: n.scaleX(),
    scaleY: n.scaleY(),
    opacity: n.opacity(),
    locked: n.getAttr('locked'),
    asset: n.getAttr('asset'),
  });
  function snapshot() {
    return { width, height, selected: selected?.id() || null, nodes: nodes.map(attrs) };
  }
  function sameLayout(a, b) {
    return JSON.stringify({ ...a, selected: null }) === JSON.stringify({ ...b, selected: null });
  }
  function collect() {
    const live = new Set(history.flatMap((s) => s.nodes.map((n) => n.asset)));
    nodes.forEach((n) => live.add(n.getAttr('asset')));
    for (const [id, asset] of assets)
      if (!live.has(id)) {
        asset.image.close();
        assets.delete(id);
      }
  }
  function remember() {
    const state = snapshot();
    if (cursor >= 0 && sameLayout(state, history[cursor])) return;
    history = history.slice(0, cursor + 1);
    history.push(state);
    if (history.length > 41) history.shift();
    cursor = history.length - 1;
    collect();
    updateHistory();
  }
  function updateHistory() {
    $('frag-undo').disabled = cursor <= 0;
    $('frag-redo').disabled = cursor >= history.length - 1;
    $('frag-export').disabled = !nodes.length;
    if (nodes.length)
      recording.publish(() => {
        outline.hide();
        const old = view();
        try {
          setView({ x: 0, y: 0, scale: 1 });
          const canvas = layer.toCanvas({ x: 0, y: 0, width, height, pixelRatio: 1 });
          return canvasRecord(canvas, '碎片拼接.png');
        } finally {
          setView(old);
          outline.show();
          layer.batchDraw();
        }
      });
    else recording.clear();
  }
  function choose(node) {
    selected = node || null;
    outline.nodes(selected ? [selected] : []);
    $('frag-select').value = selected?.id() || '';
    const locked = selected?.getAttr('locked');
    for (const id of changedIds) $(id).disabled = !selected || locked;
    $('frag-lock').disabled = !selected;
    $('frag-opacity-slider').disabled = !selected || locked;
    $('frag-lock').textContent = locked ? '解锁碎片' : '锁定碎片';
    $('frag-lock').setAttribute('aria-pressed', String(!!locked));
    if (selected) {
      $('frag-x').value = +selected.x().toFixed(2);
      $('frag-y').value = +selected.y().toFixed(2);
      $('frag-angle').value = +selected.rotation().toFixed(2);
      $('frag-scale').value = +Math.abs(selected.scaleX()).toFixed(4);
      $('frag-opacity').value = $('frag-opacity-slider').value = selected.opacity();
      $('frag-selection').textContent =
        assets.get(selected.getAttr('asset')).name + (locked ? ' · 已锁定' : ' · 可移动');
    } else
      $('frag-selection').textContent = nodes.length
        ? '点击图片或从列表选择碎片'
        : '添加图片后开始拼接';
    outline.moveToTop();
    layer.batchDraw();
    updateHistory();
  }
  function list() {
    uiRender(
      $('frag-select'),
      nodes.length
        ? nodes
            .map(
              (n) =>
                `<option value="${n.id()}">${esc(assets.get(n.getAttr('asset')).name)}${n.getAttr('locked') ? '（已锁定）' : ''}</option>`,
            )
            .join('')
        : '<option value="">尚未添加碎片</option>',
    );
    choose(selected);
  }
  function syncPicker() {
    // The picker describes the last visible upload, not grid cuts or assets
    // kept only for undo. Use the original selection order after reordering.
    const active = new Set(nodes.map((n) => assets.get(n.getAttr('asset'))));
    const batch = Math.max(0, ...[...active].map((a) => a.batch));
    const sourceName = batch
      ? [...assets.values()]
          .filter((a) => a.batch === batch && active.has(a))
          .map((a) => a.name)
          .join('、')
      : '';
    setFilePickerFiles(picker, null, { sourceName });
  }
  function makeNode(a) {
    const n = new Konva.Image({ ...a, image: assets.get(a.asset).image, draggable: false });
    layer.add(n);
    return n;
  }
  function restore(state) {
    const resized = width !== state.width || height !== state.height;
    nodes.forEach((n) => n.destroy());
    width = state.width;
    height = state.height;
    $('frag-width').value = width;
    $('frag-height').value = height;
    nodes = state.nodes.map(makeNode);
    selected = nodes.find((n) => n.id() === state.selected) || nodes.at(-1);
    list();
    syncPicker();
    if (resized) fit();
  }
  const view = () => ({ x: stage.x(), y: stage.y(), scale: stage.scaleX() });
  function setView(v) {
    stage.scale({ x: v.scale, y: v.scale });
    stage.position({ x: v.x, y: v.y });
    $('frag-zoom-label').textContent = Math.round(v.scale * 100) + '%';
    layer.batchDraw();
  }
  function fit() {
    if (!host.clientWidth || !host.clientHeight) return;
    stage.size({ width: host.clientWidth, height: host.clientHeight });
    fitScale = Math.min((stage.width() - 16) / width, (stage.height() - 16) / height);
    bg.size({ width, height });
    setView({
      scale: fitScale,
      x: (stage.width() - width * fitScale) / 2,
      y: (stage.height() - height * fitScale) / 2,
    });
    isFit = true;
  }
  function resized() {
    if (!host.clientWidth || !host.clientHeight) return;
    if (isFit) {
      fit();
      return;
    }
    const old = stage.size(),
      v = view();
    stage.size({ width: host.clientWidth, height: host.clientHeight });
    fitScale = Math.min((stage.width() - 16) / width, (stage.height() - 16) / height);
    setView({
      ...v,
      x: v.x + (stage.width() - old.width) / 2,
      y: v.y + (stage.height() - old.height) / 2,
    });
  }
  function zoom(factor, point = { x: stage.width() / 2, y: stage.height() / 2 }) {
    setView(zoomAt(view(), point, clamp(stage.scaleX() * factor, fitScale * 0.3, fitScale * 8)));
    isFit = false;
  }
  function edit(fn, { locked = false } = {}) {
    try {
      if (!selected) throw Error('请先选择一个碎片。');
      if (selected.getAttr('locked') && !locked) throw Error('先解锁碎片，再进行变换。');
      fn(selected);
      remember();
      list();
      setStatus('fragments-status', `共 ${nodes.length} 张碎片 · 修改可撤销。`);
    } catch (e) {
      setStatus('fragments-status', e.message, true);
    }
  }
  function centered(n, fn) {
    const center = { x: n.width() / 2, y: n.height() / 2 },
      before = n.getTransform().point(center);
    fn();
    const after = n.getTransform().point(center);
    n.position({ x: n.x() + before.x - after.x, y: n.y() + before.y - after.y });
  }
  function scale(n, factor) {
    const s = clamp(Math.abs(n.scaleX()) * factor, 0.01, 20);
    centered(n, () => n.scale({ x: s * Math.sign(n.scaleX()), y: s }));
  }
  function rotate(n, degrees) {
    centered(n, () => n.rotation((((n.rotation() + degrees) % 360) + 360) % 360));
  }
  $('frag-select').onchange = () => choose(nodes.find((n) => n.id() === $('frag-select').value));
  $('frag-undo').onclick = () => {
    if (cursor > 0) {
      version++;
      restore(history[--cursor]);
      setStatus('fragments-status', '已撤销。');
    }
  };
  $('frag-redo').onclick = () => {
    if (cursor < history.length - 1) {
      version++;
      restore(history[++cursor]);
      setStatus('fragments-status', '已重做。');
    }
  };
  for (const [id, fn] of [
    ['frag-rotate-left', (n) => rotate(n, -15)],
    ['frag-rotate-right', (n) => rotate(n, 15)],
    ['frag-smaller', (n) => scale(n, 1 / 1.1)],
    ['frag-larger', (n) => scale(n, 1.1)],
    ['frag-flip', (n) => centered(n, () => n.scaleX(-n.scaleX()))],
    [
      'frag-up',
      (n) => {
        nodes = nodes.filter((x) => x !== n);
        nodes.push(n);
        n.moveToTop();
      },
    ],
    [
      'frag-down',
      (n) => {
        nodes = nodes.filter((x) => x !== n);
        nodes.unshift(n);
        n.moveToBottom();
        bg.moveToBottom();
      },
    ],
    [
      'frag-remove',
      (n) => {
        nodes = nodes.filter((x) => x !== n);
        n.destroy();
        selected = nodes.at(-1) || null;
        if (!picker.files.length) syncPicker();
      },
    ],
  ])
    $(id).onclick = () => edit(fn);
  $('frag-lock').onclick = () =>
    edit((n) => n.setAttr('locked', !n.getAttr('locked')), { locked: true });
  for (const [id, dx, dy, label] of [
    ['frag-left', -1, 0, '向左移动'],
    ['frag-up-pos', 0, -1, '向上移动'],
    ['frag-down-pos', 0, 1, '向下移动'],
    ['frag-right', 1, 0, '向右移动'],
  ]) {
    $(id).setAttribute('aria-label', label);
    $(id).onclick = () =>
      edit((n) => {
        const step = Number($('frag-step').value);
        n.position({ x: n.x() + dx * step, y: n.y() + dy * step });
      });
  }
  $('frag-apply').onclick = () =>
    edit((n) => {
      const x = finite($('frag-x').value, -100000, 100000),
        y = finite($('frag-y').value, -100000, 100000),
        r = finite($('frag-angle').value, -3600, 3600),
        s = finite($('frag-scale').value, 0.01, 20),
        opacity = finite($('frag-opacity').value, 0, 1);
      n.setAttrs({ x, y, rotation: r, scaleX: s * Math.sign(n.scaleX()), scaleY: s, opacity });
    });
  $('frag-opacity-slider').oninput = () => {
    if (!selected || selected.getAttr('locked')) return;
    selected.opacity(Number($('frag-opacity-slider').value));
    $('frag-opacity').value = selected.opacity();
    layer.batchDraw();
    // Returning to the original value may not fire change. Expose the
    // current board on input and only commit an undo step on change.
    updateHistory();
  };
  $('frag-opacity-slider').onchange = remember;
  function setMode(value) {
    mode = value;
    $('frag-edit').setAttribute('aria-pressed', String(mode === 'edit'));
    $('frag-pan').setAttribute('aria-pressed', String(mode === 'pan'));
    host.dataset.mode = mode;
  }
  $('frag-edit').onclick = () => setMode('edit');
  $('frag-pan').onclick = () => setMode('pan');
  $('frag-fit').onclick = fit;
  $('frag-zoom-out').onclick = () => zoom(1 / 1.25);
  $('frag-zoom-in').onclick = () => zoom(1.25);
  const local = (e) => {
    const r = host.getBoundingClientRect();
    return { x: e.clientX - r.left - host.clientLeft, y: e.clientY - r.top - host.clientTop };
  };
  host.addEventListener(
    'pointerdown',
    (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.preventDefault();
      host.focus({ preventScroll: true });
      host.setPointerCapture(e.pointerId);
      const p = local(e);
      pointers.set(e.pointerId, p);
      if (pointers.size === 2) {
        gesture = { kind: 'pinch', points: [...pointers.values()], view: view() };
        return;
      }
      if (pointers.size > 2) return;
      const hit = stage.getIntersection(p),
        node = nodes.find((n) => n === hit);
      if (mode === 'edit' && !space && node) {
        recording.clear();
        choose(node);
        gesture = node.getAttr('locked')
          ? { kind: 'locked' }
          : { kind: 'move', node, start: p, x: node.x(), y: node.y(), scale: stage.scaleX() };
      } else {
        if (mode === 'edit' && !space && !node) choose(null);
        gesture = { kind: 'pan', start: p, view: view() };
      }
    },
    true,
  );
  host.addEventListener(
    'pointermove',
    (e) => {
      if (!pointers.has(e.pointerId)) return;
      e.preventDefault();
      const p = local(e);
      pointers.set(e.pointerId, p);
      if (pointers.size >= 2 && gesture?.kind === 'pinch') {
        setView(
          pinchView(
            gesture.view,
            gesture.points,
            [...pointers.values()].slice(0, 2),
            fitScale * 0.3,
            fitScale * 8,
          ),
        );
        isFit = false;
      } else if (pointers.size === 1 && gesture?.kind === 'move') {
        gesture.node.position({
          x: gesture.x + (p.x - gesture.start.x) / gesture.scale,
          y: gesture.y + (p.y - gesture.start.y) / gesture.scale,
        });
        choose(gesture.node);
      } else if (pointers.size === 1 && gesture?.kind === 'pan') {
        setView({
          ...gesture.view,
          x: gesture.view.x + p.x - gesture.start.x,
          y: gesture.view.y + p.y - gesture.start.y,
        });
        isFit = false;
      }
    },
    true,
  );
  function finish(e) {
    pointers.delete(e.pointerId);
    if (!pointers.size) {
      gesture = null;
      remember();
    } else {
      gesture = { kind: 'pan', start: [...pointers.values()][0], view: view() };
    }
    if (host.hasPointerCapture(e.pointerId)) host.releasePointerCapture(e.pointerId);
  }
  host.addEventListener('pointerup', finish, true);
  host.addEventListener('pointercancel', finish, true);
  host.addEventListener('lostpointercapture', (e) => {
    if (pointers.has(e.pointerId)) finish(e);
  });
  host.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      zoom(Math.exp(-e.deltaY * 0.002), local(e));
    },
    { passive: false },
  );
  host.onkeydown = (e) => {
    if (e.code === 'Space') {
      e.preventDefault();
      space = true;
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      $(e.shiftKey ? 'frag-redo' : 'frag-undo').click();
    } else if (e.key === 'Escape') {
      choose(null);
    } else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      edit((n) =>
        n.position({
          x: n.x() + (e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0),
          y: n.y() + (e.key === 'ArrowDown' ? step : e.key === 'ArrowUp' ? -step : 0),
        }),
      );
    }
  };
  host.onkeyup = (e) => {
    if (e.code === 'Space') space = false;
  };
  host.onblur = () => (space = false);
  const cutter = gridCutter(addFragments);
  root.querySelector('.frag-toolbar').after(cutter.root);
  picker.onchange = () => addFragments([...picker.files], true);
  async function addFragments(files, fromPicker = false) {
    if (!files.length) return syncPicker();
    recording.clear();
    const token = ++version,
      pending = [];
    if (!fromPicker && picker.files.length) syncPicker();
    try {
      if (nodes.length + files.length > 40) throw Error('最多添加 40 张碎片。');
      if (files.reduce((n, f) => n + f.size, 0) > 32 * 1024 * 1024)
        throw Error('单批图片合计最多 32 MB。');
      let pixels = [...assets.values()].reduce((sum, a) => sum + a.image.width * a.image.height, 0);
      decoding = token;
      setStatus('fragments-status', '正在解码图片…');
      for (const f of files) {
        if (!/^image\/(png|jpeg|webp|gif)$/.test(f.type))
          throw Error('仅支持 PNG、JPEG、WebP、GIF 图片。');
        const image = await createImageBitmap(f);
        pending.push({ image, name: f.name, batch: fromPicker ? token : 0 });
        if (token !== version) return;
        pixels += image.width * image.height;
        if (image.width * image.height > 8000000 || pixels > 24000000)
          throw Error('单张最多 800 万像素；含撤销记录最多 2400 万像素。可下载结果后重置拼接台。');
      }
      if (token !== version) return;
      for (const asset of pending) {
        const id = 'fragment' + ++serial;
        assets.set(id, asset);
        const s = Math.min(1, width / asset.image.width / 2, height / asset.image.height / 2),
          offset = (nodes.length % 6) * 20;
        const n = makeNode({
          id,
          asset: id,
          x: width / 2 - (asset.image.width * s) / 2 + offset,
          y: height / 2 - (asset.image.height * s) / 2 + offset,
          scaleX: s,
          scaleY: s,
          rotation: 0,
          opacity: 1,
          locked: false,
        });
        nodes.push(n);
        selected = n;
      }
      pending.length = 0;
      remember();
      list();
      setStatus('fragments-status', `已添加 ${files.length} 张图片，共 ${nodes.length} 张。`);
    } catch (e) {
      if (token === version) {
        // The rejected batch never became part of the active board.
        updateHistory();
        setStatus('fragments-status', e.message, true);
      }
    } finally {
      if (decoding === token) decoding = null;
      pending.forEach((a) => a.image.close());
      if (token === version && fromPicker) syncPicker();
    }
  }
  $('frag-resize').onclick = () => {
    try {
      const w = Math.round(finite($('frag-width').value, 100, 4096)),
        h = Math.round(finite($('frag-height').value, 100, 4096));
      if (w * h > 8000000) throw Error('画布最多 800 万像素。');
      width = w;
      height = h;
      fit();
      remember();
    } catch (e) {
      setStatus('fragments-status', e.message, true);
    }
  };
  $('frag-export').onclick = () => {
    if (!nodes.length) return;
    outline.hide();
    const old = view(),
      token = version,
      state = snapshot();
    try {
      setView({ x: 0, y: 0, scale: 1 });
      const canvas = layer.toCanvas({ x: 0, y: 0, width, height, pixelRatio: 1 });
      canvas.toBlob((blob) => {
        if (token !== version || !recording.visible() || !sameLayout(state, snapshot())) return;
        if (blob) {
          download(blob, '碎片拼接.png', 'image/png');
          setStatus('fragments-status', `已导出 ${canvas.width} × ${canvas.height} PNG。`);
        } else setStatus('fragments-status', '导出失败，请缩小画布重试。', true);
      });
    } catch (e) {
      setStatus('fragments-status', e.message, true);
    } finally {
      setView(old);
      outline.show();
      layer.batchDraw();
    }
  };
  $('frag-clear').onclick = () => {
    version++;
    pointers.clear();
    gesture = null;
    nodes.forEach((n) => n.destroy());
    nodes = [];
    selected = null;
    history = [];
    cursor = -1;
    assets.forEach((a) => a.image.close());
    assets.clear();
    syncPicker();
    remember();
    list();
    fit();
    setStatus('fragments-status', '已重置，图片与撤销记录已清空。');
  };
  document.addEventListener('arg:panelchange', (e) => {
    if (e.detail.name !== 'fragments') {
      pointers.clear();
      gesture = null;
      space = false;
    } else {
      resized();
      updateHistory();
    }
  });
  watchSize(host, resized);
  fit();
  remember();
  list();
  setStatus('fragments-status', '等待添加图片。');
}
