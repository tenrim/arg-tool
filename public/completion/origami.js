import {
  Box,
  Button,
  Card,
  CheckGroup,
  Disclosure,
  Field,
  FormGrid,
  Input,
  Select,
  Option,
  Textarea,
  ToolPanel,
  ToolHeader,
  Toolbar,
  Status,
  onDisconnect,
  setTextareaValue,
  updateStatus,
} from '../ui/index.js';
import { resultRecording } from '../result-recording.js';
import { saveFile } from '../expansion/session.js';
import { validateFold, selectFoldFrame, foldSnapshot, foldOBJ, foldSTL } from './fold-model.js';
const numeric = [
  ['creasePercent', '折叠比例', 0.6, -1, 1, 0.01],
  ['axialStiffness', '轴向刚度', 20, 0.01, 1000, 0.01],
  ['creaseStiffness', '折痕刚度', 0.7, 0.001, 100, 0.001],
  ['panelStiffness', '面片刚度', 0.7, 0.001, 100, 0.001],
  ['faceStiffness', '面角刚度', 0.2, 0.001, 100, 0.001],
  ['percentDamping', '阻尼比', 0.45, 0, 1, 0.01],
  ['numSteps', '每帧迭代', 100, 1, 1000, 1],
  ['strainClip', '应变色阶上限', 5, 0.001, 100, 0.1],
  ['vertTol', 'SVG 顶点合并阈值', 3, 0, 100, 0.01],
  ['vertInt', '曲线分段间距', 20, 0.1, 1000, 0.1],
  ['apprCurve', '曲线近似精度', 0.2, 0.001, 10, 0.001],
];
export function mountOrigami(host) {
  const id = 'origami',
    upload = Input({ type: 'file', attrs: { accept: '.fold,.json,.svg' } }),
    input = Textarea({
      id: id + '-input',
      minRows: 5,
      maxRows: 12,
      autoSize: true,
      attrs: { 'aria-label': 'FOLD JSON 或 SVG' },
    }),
    status = Status({}),
    viewport = Box({ className: 'completion-origami' }),
    canvas = Box({ tag: 'canvas', attrs: { 'aria-label': '折纸三维视图' } }),
    gpu = Box({ tag: 'canvas', hidden: true }),
    pattern = Box({ className: 'completion-fold-pattern' });
  const patternScope = pattern.attachShadow({ mode: 'closed' });
  patternScope.append(Box({ id: 'svgViewer' }));
  viewport.append(canvas);
  const controls = {};
  const settings = numeric.map(([key, label, value, min, max, step]) => {
    const node = Input({ type: 'number', value, attrs: { min, max, step } });
    controls[key] = node;
    return Field({ label, control: node });
  });
  const library = Select({
      id: 'origami-library',
      children: [Option('上游完整折痕库（90 份）', '')],
    }),
    loadLibrary = Button({ text: '打开所选折痕' }),
    fixed = Input({
      id: 'origami-fixed',
      attrs: { placeholder: '顶点编号，空格分隔；留空为自由运动' },
    });
  const visibility = {};
  const layers = CheckGroup({
    label: '显示图层',
    children: [
      ['meshVisible', '面片', true],
      ['mtnsVisible', '山折', true],
      ['valleysVisible', '谷折', true],
      ['panelsVisible', '三角网格', false],
      ['passiveEdgesVisible', '被动折痕', false],
      ['boundaryEdgesVisible', '边界', true],
    ].map(([key, label, checked]) => {
      const control = Input({ type: 'checkbox', attrs: { checked } });
      visibility[key] = control;
      return Field({ label, control });
    }),
  });
  const frameSelect = Input({ type: 'number', value: 0, attrs: { min: 0, step: 1 } });
  const integration = Select({ children: [Option('Euler', 'euler'), Option('Verlet', 'verlet')] }),
    curves = Input({ type: 'checkbox' }),
    color = Select({
      children: [
        Option('正反面', 'color'),
        Option('应变', 'axialStrain'),
        Option('法线', 'normal'),
      ],
    }),
    run = Button({ text: '载入与模拟', variant: 'primary' }),
    pause = Button({ text: '暂停' }),
    step = Button({ text: '单步' }),
    reset = Button({ text: '复位' }),
    fit = Button({ text: '重置视角' });
  const exports = ['FOLD', 'OBJ', 'STL', 'PNG', 'SVG'].map((text) =>
    Button({ text: '导出 ' + text }),
  );
  const sourceEditor = Disclosure({
      id: 'origami-source-editor',
      children: [Box({ tag: 'summary', children: '粘贴或编辑折痕' }), input],
    }),
    advanced = Disclosure({
      preference: 'advancedParameters',
      children: [
        Box({ tag: 'summary', children: '物理、导入与显示参数' }),
        FormGrid({
          children: [
            ...settings.slice(1),
            Field({ label: 'FOLD 帧编号（主帧为 0）', control: frameSelect }),
            Field({ label: '曲线折纸', control: curves }),
            Field({ label: '固定顶点（从 0 开始）', control: fixed }),
          ],
        }),
        layers,
      ],
    });
  const card = Card({
    children: [
      FormGrid({
        children: [
          Field({ label: '本地文件', control: upload }),
          Field({ label: '原项目折痕库', control: library }),
        ],
      }),
      loadLibrary,
      sourceEditor,
      FormGrid({
        children: [
          settings[0],
          Field({ label: '积分方法', control: integration }),
          Field({ label: '着色', control: color }),
        ],
      }),
      advanced,
      Toolbar({ children: [run, pause, step, reset, fit, ...exports] }),
      viewport,
      Disclosure({ children: [Box({ tag: 'summary', children: '查看原始折痕图' }), pattern] }),
      gpu,
      status,
    ],
  });
  const panel = ToolPanel({
    id: 'panel-' + id,
    className: 'panel',
    hidden: true,
    header: ToolHeader({ className: 'page-heading', title: '折纸模拟' }),
    body: card,
  });
  host.append(panel);
  const recording = resultRecording({ id, anchor: card, panel });
  let runtime,
    renderer,
    scene,
    camera,
    orbit,
    original,
    modelTransform,
    sourceURL,
    frame = 0,
    revision = 0,
    active = false,
    disposed = false,
    hasModel = false,
    modelRevision = -1,
    svgRevision = -1,
    currentPattern = null,
    warnings = [];
  const refreshExports = () => {
    for (const b of exports) b.disabled = modelRevision !== revision;
    exports[4].disabled =
      modelRevision !== revision || !patternScope.querySelector('#svgViewer>svg');
  };
  const clear = (retain = false) => {
    revision++;
    recording.clear();
    if (runtime) runtime.globals.simulationRunning = false;
    pause.textContent = '继续';
    if (retain && hasModel) modelRevision = revision;
    else modelRevision = -1;
    refreshExports();
  };
  const report = (e) => {
    if (runtime) runtime.globals.simulationRunning = false;
    updateStatus(status, e.message || String(e), 'error');
  };
  const snapshot = () => ({
    ...foldSnapshot(
      original,
      currentPattern.getFoldData(),
      runtime.globals.model.getPositionsArray(),
      modelTransform,
    ),
    mist_fixed_vertices: runtime.globals.model
      .getNodes()
      .filter((n) => n.isFixed())
      .map((n) => n.index),
  });
  const record = () => {
    if (hasModel && active && modelRevision === revision)
      recording.publish(() => ({ text: JSON.stringify(snapshot(), null, 2), name: '折纸.fold' }));
  };
  async function init() {
    if (runtime) return;
    try {
      const { createOrigamiRuntime } = await import('../vendor/completion/origami/engine.js');
      if (disposed) throw Error('工作区已关闭。');
      runtime = createOrigamiRuntime({
        root: patternScope,
        gpuCanvas: gpu,
        isCurrent: (url) => active && !disposed && url === sourceURL && svgRevision === revision,
        warn: (message) => {
          const clean = String(message).replace(/<[^>]*>/g, '');
          warnings.push(clean);
          report(Error(clean));
        },
        onLoaded: (raw) => {
          if (svgRevision !== revision || !active) return;
          if (warnings.length) {
            report(Error(warnings.join('；')));
            return;
          }
          original = structuredClone(raw);
          sync();
          pin();
          modelRevision = revision;
          refreshExports();
          record();
          updateStatus(status, '折痕已载入。');
          runtime.globals.simulationRunning = true;
          pause.textContent = '暂停';
        },
      });
      const { THREE, globals: g } = runtime;
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
      renderer.setClearColor(0x0a0e17);
      scene = new THREE.Scene();
      scene.add(new THREE.AmbientLight(0xffffff, 0.7));
      const light = new THREE.DirectionalLight(0xffffff, 0.8);
      light.position.set(3, 5, 4);
      scene.add(light);
      camera = new THREE.PerspectiveCamera(35, 1, 0.01, 1000);
      camera.position.set(3, 3, 3);
      orbit = new THREE.OrbitControls(camera, canvas);
      g.threeView = {
        sceneAddModel: (object) => scene.add(object),
        startAnimation: () => {},
        startSimulation: () => (g.simulationRunning = true),
        pauseSimulation: () => (g.simulationRunning = false),
      };
      g.model = runtime.createModel();
      g.dynamicSolver = runtime.createSolver();
      g.pattern = runtime.createPattern();
      g.curvedFolding = runtime.createCurves();
      g.color1 = 'eaa900';
      g.color2 = '2aa9bf';
      resize();
    } catch (error) {
      orbit?.dispose();
      renderer?.dispose();
      runtime = null;
      renderer = null;
      scene = null;
      camera = null;
      orbit = null;
      hasModel = false;
      throw error;
    }
  }
  function resize() {
    if (!renderer) return;
    const w = Math.max(100, viewport.clientWidth),
      h = Math.max(320, Math.round(w * 0.58));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  function params() {
    const g = runtime.globals;
    for (const [key, , , min, max] of numeric) {
      const n = Number(controls[key].value);
      if (!Number.isFinite(n) || n < min || n > max || (key === 'numSteps' && !Number.isInteger(n)))
        throw Error('参数超出范围：' + key);
      g[key] = n;
    }
    g.integrationType = integration.value;
    g.colorMode = color.value;
    g.includeCurves = curves.checked;
    g.materialHasChanged = true;
    g.creaseMaterialHasChanged = true;
    g.shouldChangeCreasePercent = true;
    g.model.setMeshMaterial();
    for (const [key, node] of Object.entries(visibility)) g[key] = node.checked;
    g.model.updateEdgeVisibility();
    g.model.updateMeshVisibility();
  }
  function pin() {
    const g = runtime.globals,
      nodes = g.model.getNodes(),
      indices = fixed.value.trim()
        ? fixed.value
            .trim()
            .split(/[\s,，]+/)
            .map(Number)
        : [];
    if (indices.some((n) => !Number.isInteger(n) || n < 0 || n >= nodes.length))
      throw Error('固定顶点编号超出当前网格范围。');
    nodes.forEach((node, i) => node.setFixed(indices.includes(i)));
    g.fixedHasChanged = true;
  }
  function sync() {
    const g = runtime.globals;
    if (g.needsSync) {
      g.model.sync();
      // Capture the solver's own rest geometry before advancing the first frame.
      modelTransform = { rest: g.model.getPositionsArray().slice(), scale: g.scale };
    }
    if (g.simNeedsSync) g.model.syncSolver();
    hasModel = g.model.getNodes().length > 0;
  }
  function tick() {
    cancelAnimationFrame(frame);
    if (!active || disposed || !runtime) return;
    try {
      sync();
      if (hasModel && runtime.globals.simulationRunning) runtime.globals.model.step();
      orbit.update();
      renderer.render(scene, camera);
    } catch (e) {
      report(e);
    }
    frame = requestAnimationFrame(tick);
  }
  run.onclick = async () => {
    clear();
    warnings = [];
    const rev = revision;
    try {
      await init();
      if (rev !== revision || !active) return;
      params();
      const text = input.value.trim();
      if (text.startsWith('<')) {
        const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
        if (doc.querySelector('parsererror') || doc.documentElement.localName !== 'svg')
          throw Error('SVG 格式无效。');
        if (
          doc.querySelector(
            'script,foreignObject,image,use,iframe,animate,animateTransform,animateMotion,mpath,set',
          ) ||
          [...doc.querySelectorAll('*')].some((el) =>
            [...el.attributes].some(
              (a) =>
                /^on/i.test(a.name) ||
                /href$/i.test(a.name) ||
                /url\s*\(|@import/i.test(a.value) ||
                (a.name === 'style' && /\\/.test(a.value)),
            ),
          ) ||
          [...doc.querySelectorAll('style')].some((el) => /@|url\s*\(/i.test(el.textContent))
        )
          throw Error('折痕 SVG 不接受脚本、外部资源或动态内容。');
        for (const sheet of doc.querySelectorAll('style')) {
          if (/\\|@|url\s*\(/i.test(sheet.textContent)) throw Error('SVG 样式不能加载外部资源。');
        }
        if (sourceURL) URL.revokeObjectURL(sourceURL);
        sourceURL = URL.createObjectURL(
          new Blob([new XMLSerializer().serializeToString(doc)], { type: 'image/svg+xml' }),
        );
        original = {};
        svgRevision = revision;
        currentPattern =
          runtime.globals[runtime.globals.includeCurves ? 'curvedFolding' : 'pattern'];
        currentPattern.loadSVG(sourceURL, false);
        updateStatus(status, '正在解析折痕…');
      } else {
        original = JSON.parse(text);
        currentPattern = runtime.globals.pattern;
        currentPattern.setFoldData(
          validateFold(selectFoldFrame(original, Number(frameSelect.value)), {
            deriveFaces: runtime.FOLD.convert.edges_vertices_to_faces_vertices,
          }),
        );
        sync();
        if (warnings.length) throw Error(warnings.join('；'));
        pin();
        modelRevision = revision;
        refreshExports();
        record();
        updateStatus(
          status,
          `已载入 ${currentPattern.getFoldData().vertices_coords.length} 个顶点。`,
        );
      }
      runtime.globals.simulationRunning = true;
      pause.textContent = '暂停';
      tick();
    } catch (e) {
      report(e);
    }
  };
  upload.onchange = async () => {
    clear();
    const rev = revision,
      file = upload.files[0];
    if (!file) return;
    try {
      if (file.size > 16 * 1024 * 1024) throw Error('文件最多 16 MB。');
      const value = await file.text();
      if (rev === revision) setTextareaValue(input, value);
    } catch (e) {
      report(e);
    }
  };
  fixed.onchange = () => {
    if (!runtime || modelRevision !== revision) return;
    try {
      pin();
      clear(true);
      record();
    } catch (e) {
      clear();
      report(e);
    }
  };
  for (const node of Object.values(visibility))
    node.onchange = () => {
      if (runtime)
        try {
          params();
        } catch (e) {
          report(e);
        }
    };
  loadLibrary.onclick = async () => {
    if (!library.value) return;
    clear();
    const rev = revision;
    try {
      const response = await fetch(
        new URL('../vendor/completion/origami/assets/' + library.value, import.meta.url),
      );
      if (!response.ok) throw Error('折痕文件加载失败。');
      const value = await response.text();
      if (rev === revision && !disposed) {
        setTextareaValue(input, value);
        sourceEditor.open = false;
        curves.checked = /curve/i.test(library.value);
        updateStatus(status, '已打开完整折痕文件，点击载入与模拟。');
      }
    } catch (e) {
      report(e);
    }
  };
  let libraryLoading = false;
  const loadModels = async () => {
    if (libraryLoading) return;
    libraryLoading = true;
    try {
      const response = await fetch(
        new URL('../vendor/completion/origami/models.json', import.meta.url),
      );
      if (!response.ok) throw Error('折痕库加载失败');
      const files = await response.json();
      if (disposed) return;
      if (
        !Array.isArray(files) ||
        files.length !== 90 ||
        files.some(
          (f) =>
            typeof f !== 'string' ||
            f.split('/').some((s) => s === '..') ||
            !/[.](svg|fold)$/i.test(f),
        )
      )
        throw Error('折痕库清单无效');
      library.replaceChildren(Option('选择折痕（90 份）', ''), ...files.map((f) => Option(f, f)));
    } catch (e) {
      libraryLoading = false;
      report(e);
    }
  };
  for (const node of [frameSelect, curves, controls.vertTol, controls.vertInt, controls.apprCurve])
    node.onchange = () => {
      clear();
      updateStatus(status, '');
    };
  input.oninput = () => {
    clear();
    if (runtime) runtime.globals.simulationRunning = false;
  };
  for (const node of [
    ...Object.entries(controls)
      .filter(([key]) => !['vertTol', 'vertInt', 'apprCurve'].includes(key))
      .map(([, node]) => node),
    integration,
    color,
  ])
    node.onchange = () => {
      const valid = modelRevision === revision,
        running = runtime?.globals.simulationRunning;
      clear(valid);
      if (runtime)
        try {
          params();
          if (valid && running) {
            runtime.globals.model.step(1);
            runtime.globals.simulationRunning = true;
            pause.textContent = '暂停';
          }
          record();
        } catch (e) {
          clear();
          report(e);
        }
    };
  for (const node of [...Object.values(controls), frameSelect, fixed])
    node.addEventListener('input', () => node.onchange?.());
  pause.onclick = () => {
    if (!runtime || modelRevision !== revision) return;
    runtime.globals.simulationRunning = !runtime.globals.simulationRunning;
    pause.textContent = runtime.globals.simulationRunning ? '暂停' : '继续';
    record();
  };
  step.onclick = () => {
    if (hasModel && modelRevision === revision) {
      runtime.globals.simulationRunning = false;
      pause.textContent = '继续';
      runtime.globals.model.step(1);
      record();
    }
  };
  reset.onclick = () => {
    if (hasModel && modelRevision === revision) {
      clear(true);
      runtime.globals.model.reset();
      record();
    }
  };
  fit.onclick = () => {
    camera?.position.set(3, 3, 3);
    orbit?.target.set(0, 0, 0);
    orbit?.update();
  };
  exports.forEach(
    (button, i) =>
      (button.onclick = async () => {
        if (!hasModel || modelRevision !== revision) return;
        const exportRevision = revision;
        try {
          const value = snapshot();
          if (i === 0) saveFile(JSON.stringify(value, null, 2), '折纸.fold', 'application/json');
          if (i === 1) saveFile(foldOBJ(value), '折纸.obj');
          if (i === 2) saveFile(foldSTL(value), '折纸.stl');
          if (i === 3)
            canvas.toBlob(
              (blob) =>
                blob &&
                active &&
                exportRevision === revision &&
                saveFile(blob, '折纸.png', 'image/png'),
            );
          if (i === 4) {
            const svg = patternScope.querySelector('svg');
            if (!svg) throw Error('没有可导出的折痕图。');
            saveFile(new XMLSerializer().serializeToString(svg), '折痕.svg', 'image/svg+xml');
          }
        } catch (e) {
          report(e);
        }
      }),
  );
  const change = ({ detail }) => {
    active = detail?.name === id;
    if (!active) {
      clear(modelRevision === revision);
      cancelAnimationFrame(frame);
      if (runtime) runtime.globals.simulationRunning = false;
    } else {
      loadModels();
      resize();
      tick();
      record();
    }
  };
  document.addEventListener('arg:panelchange', change);
  const observer = new ResizeObserver(resize);
  observer.observe(viewport);
  onDisconnect(panel, () => {
    disposed = true;
    active = false;
    clear();
    cancelAnimationFrame(frame);
    observer.disconnect();
    document.removeEventListener('arg:panelchange', change);
    orbit?.dispose();
    scene?.traverse((o) => {
      o.geometry?.dispose();
      if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
      else o.material?.dispose();
    });
    renderer?.dispose();
    gpu.getContext('webgl')?.getExtension('WEBGL_lose_context')?.loseContext();
    if (sourceURL) URL.revokeObjectURL(sourceURL);
  });
  for (const b of exports) b.disabled = true;
  return { panels: [panel], sessions: new Map() };
}
