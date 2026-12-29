import { takeWorker } from '../prepared-worker.js';
import { puzzles } from '../vendor/round1/cubing/lib/cubing/puzzles/index.js';
import {
  Box,
  Button,
  Card,
  Disclosure,
  Field,
  FormGrid,
  Input,
  Option,
  Select,
  Status,
  Textarea,
  Toolbar,
  onDisconnect,
  setTextareaValue,
  updateStatus,
} from '../ui/index.js';
import { resultRecording } from '../result-recording.js';
const labels = {
  clock: '魔表 Clock',
  megaminx: '五魔方 Megaminx',
  pyraminx: '金字塔 Pyraminx',
  skewb: '斜转 Skewb',
  square1: 'Square-1',
  fto: '面转八面体 FTO',
  gigaminx: '高阶五魔方 Gigaminx',
  master_tetraminx: '高阶金字塔',
  kilominx: '二阶五魔方 Kilominx',
  redi_cube: 'Redi Cube',
  melindas2x2x2x2: '四维魔方投影',
  loopover: 'Loopover 滑块',
  tri_quad: 'Tri-Quad',
  baby_fto: '二阶面转八面体',
};
export function validateCubeRecord(value) {
  if (
    !value ||
    value.format !== 'mist-cube-observation' ||
    value.version !== 1 ||
    typeof value.puzzle !== 'string' ||
    !Object.hasOwn(puzzles, value.puzzle) ||
    !['3D', '2D'].includes(value.view) ||
    typeof value.algorithm !== 'string' ||
    typeof value.setup !== 'string' ||
    value.algorithm.length + value.setup.length > 100000 ||
    !Number.isInteger(value.position) ||
    value.position < 0 ||
    value.position > 10000
  )
    throw Error('不是有效的魔方观察记录。');
  return value;
}
export function mountCubing(panel, { facelets = async () => null, selectSources = () => {} } = {}) {
  const puzzle = Select({ id: 'cubing-puzzle' }),
    view = Select({
      id: 'cubing-view',
      children: [Option('三维（可拖动旋转）', '3D'), Option('二维展开图', '2D')],
    }),
    setup = Textarea({
      id: 'cubing-setup',
      autoSize: true,
      minRows: 2,
      placeholder: '按题目线索设置起始转动，例如 R U2；留空为复原状态',
    }),
    input = Textarea({
      id: 'cubing-alg',
      autoSize: true,
      minRows: 3,
      placeholder: "例如 R U R' U'；支持括号、交换子和宽层转动",
    }),
    manual = Input({ id: 'cubing-move', placeholder: '如 R、Rw、U2；依谜题使用其转动记号' }),
    file = Input({
      id: 'cubing-import',
      type: 'file',
      attrs: { accept: '.json,application/json' },
    }),
    output = Textarea({
      id: 'cubing-output',
      autoSize: true,
      maxRows: 15,
      attrs: { readonly: true, 'aria-label': '完整谜题状态与公式结果' },
    }),
    status = Status({ id: 'cubing-status' }),
    host = Box({ className: 'r1-cube-view' }),
    positionText = Box({ id: 'cube-position', text: '0 / 0 步' });
  for (const [id, p] of Object.entries(puzzles))
    puzzle.append(Option(labels[id] || p.fullName || id, id));
  const btn = (id, text, click) =>
    Button({
      id,
      text,
      on: {
        click: () => {
          if (id !== 'cube-play') {
            playing = false;
            clearTimeout(playTimer);
          }
          click();
        },
      },
    });
  const prev = btn('cube-prev', '上一步', () => run('inspect', position - 1)),
    next = btn('cube-next', '下一步', () => run('inspect', position + 1)),
    play = btn('cube-play', '自动逐步播放', () => {
      if (motion.matches) {
        updateStatus(status, '减少动态效果已开启，请使用上一步／下一步。');
        return;
      }
      playing = true;
      run('inspect', position >= total ? 0 : position + 1);
    }),
    stop = btn('cube-stop', '停止', stopPlayback);
  const root = Card({
    id: 'cubing-native',
    title: '魔方与异形谜题观察',
    children: [
      FormGrid({
        children: [
          Field({ label: '形状', control: puzzle }),
          Field({ label: '显示方式', control: view }),
        ],
      }),
      Field({ label: '起始状态公式', control: setup }),
      Field({ label: '题目转动公式', control: input }),
      Toolbar({
        children: [
          btn('cube-apply', '载入公式', () => run('inspect', 0)),
          btn('cube-reset', '复原状态', () => {
            setTextareaValue(setup, '');
            setTextareaValue(input, '');
            wipe();
            run('inspect', 0);
          }),
        ],
      }),
      Toolbar({ children: [prev, next, play, stop] }),
      positionText,
      Field({ label: '手动追加一步（从当前观察位置继续）', control: manual }),
      Toolbar({
        children: [
          btn('cubing-append', '转动这一步', appendMove),
          ...['U', 'R', 'F', 'D', 'L', 'B'].map((m) =>
            Button({
              text: m,
              attrs: { 'data-move': m },
              on: {
                click: () => {
                  manual.value = m;
                  appendMove();
                },
              },
            }),
          ),
        ],
      }),
      status,
      host,
      Toolbar({ children: [btn('cube-save', '下载观察记录', save)] }),
      Field({ label: '恢复本机观察记录', control: file }),
      Disclosure({
        children: [
          Box({ tag: 'summary', text: '公式整理与完整状态' }),
          Toolbar({
            children: [
              ...Object.entries({
                inverse: '生成逆公式',
                expand: '展开公式',
                simplify: '简化公式',
              }).map(([a, t]) => Button({ text: t, on: { click: () => run(a, position) } })),
            ],
          }),
          output,
        ],
      }),
    ],
  });
  panel.querySelector('.tool-provenance').before(root);
  let worker,
    timer,
    playTimer,
    revision = 0,
    player,
    position = 0,
    total = 0,
    leaves = [],
    record = null,
    recordText = '',
    appending = false,
    playing = false;
  const recording = resultRecording({ id: 'cubing-native-result', anchor: positionText, panel }),
    motion = matchMedia('(prefers-reduced-motion: reduce)');
  function clear({ keepPlaying = false, keepResult = false } = {}) {
    revision++;
    worker?.terminate();
    worker = null;
    clearTimeout(timer);
    clearTimeout(playTimer);
    player?.pause();
    if (!keepPlaying) playing = false;
    appending = false;
    recording.clear();
    if (keepResult) return;
    record = null;
    recordText = '';
    setTextareaValue(output, '');
  }
  function publish() {
    if (record) recording.publish({ text: recordText, name: '魔方观察记录.json' });
  }
  function retainObservation() {
    // A proposed step has no effect on the most recent completed observation.
    // Cancel in-flight work and issue a fresh lease for that exact position.
    clear({ keepResult: true });
    if (record) view.value = record.view;
    publish();
  }
  function stopPlayback() {
    retainObservation();
    updateStatus(status, record ? '已停止，公式与当前步数保留。' : '已停止，输入保留。');
  }
  function wipe() {
    clear();
    player?.remove();
    player = null;
    host.replaceChildren();
    position = total = 0;
    leaves = [];
    positionText.textContent = '0 / 0 步';
    prev.disabled = next.disabled = true;
    selectSources(puzzle.value === '3x3x3');
  }
  async function run(action = 'inspect', step = position, { branch, imported } = {}) {
    const candidate = imported ?? {
      puzzle: puzzle.value,
      view: view.value,
      setup: setup.value,
      algorithm: branch ?? input.value,
    };
    clear({ keepPlaying: true, keepResult: true });
    appending = branch !== undefined;
    const current = revision;
    function fail(reason) {
      if (current !== revision) return;
      retainObservation();
      const prefix = imported
        ? '无法载入观察记录。'
        : branch !== undefined
          ? '未追加，原公式已保留。'
          : '';
      updateStatus(status, prefix + reason, 'error');
    }
    try {
      worker = takeWorker(new URL('./cubing-worker.js', import.meta.url), { type: 'module' });
      updateStatus(status, '正在载入形状与状态…');
      timer = setTimeout(() => fail('超过 60 秒，已停止。'), 60000);
      worker.onmessage = async ({ data }) => {
        if (current !== revision) return;
        worker.terminate();
        worker = null;
        clearTimeout(timer);
        try {
          if (data.error) throw Error(data.error);
          const value = data.result;
          if (branch !== undefined && value.expandedCount !== step)
            throw Error('请每次追加一步转动。');
          if (imported && value.position !== step) throw Error('记录的位置超出公式步数。');
          const m = await import('../vendor/round1/cubing/lib/cubing/twisty/index.js');
          if (current !== revision) return;
          const colors = candidate.puzzle === '3x3x3' ? await facelets(value.effective) : null;
          if (current !== revision) return;
          const visual = [
            'clock',
            'square1',
            'redi_cube',
            'melindas2x2x2x2',
            'tri_quad',
            'loopover',
          ].includes(candidate.puzzle)
            ? '2D'
            : candidate.view;
          if (
            !player ||
            player.dataset.puzzle !== candidate.puzzle ||
            player.dataset.view !== visual
          ) {
            const replacement = new m.TwistyPlayer({
              puzzle: candidate.puzzle,
              alg: '',
              experimentalSetupAlg: value.effective,
              visualization: visual,
              background: 'none',
              controlPanel: 'none',
              hintFacelets: 'none',
              experimentalInitialHintFaceletsAnimation: 'none',
            });
            player = replacement;
            player.dataset.puzzle = candidate.puzzle;
            player.dataset.view = visual;
            player.setAttribute('aria-label', '当前谜题的' + visual + '观察视图');
            host.replaceChildren(player);
          } else player.experimentalSetupAlg = value.effective;
          // Commit inputs and the observation together, after validation of
          // the full formula, including the suffix beyond the displayed step.
          if (imported) {
            puzzle.value = candidate.puzzle;
            view.value = candidate.view;
            setTextareaValue(setup, candidate.setup);
          }
          if (imported || branch !== undefined) setTextareaValue(input, value.algorithm);
          appending = false;
          position = value.position;
          total = value.expandedCount;
          leaves = value.leaves;
          selectSources(colors !== null);
          record = {
            format: 'mist-cube-observation',
            version: 1,
            puzzle: puzzle.value,
            view: view.value,
            setup: setup.value,
            algorithm: input.value,
            position,
            facelets: colors,
            pattern: value.pattern,
            transformation: value.transformation,
          };
          positionText.textContent =
            position + ' / ' + total + ' 步' + (value.solved ? ' · 已复原' : '');
          prev.disabled = position === 0;
          next.disabled = position === total;
          recordText = JSON.stringify({ ...record, formulaResult: value.output }, null, 2);
          setTextareaValue(output, recordText);
          publish();
          updateStatus(
            status,
            '可拖动旋转观察；' +
              (visual !== view.value ? '此形状使用原生二维视图。' : '当前状态已载入。'),
            'success',
          );
          if (playing && position < total && !motion.matches)
            playTimer = setTimeout(() => run('inspect', position + 1), 650);
          else playing = false;
        } catch (e) {
          fail(e.message || String(e));
        }
      };
      worker.onerror = (e) => {
        e.preventDefault();
        fail(e.message);
      };
      worker.postMessage({
        puzzle: candidate.puzzle,
        input: candidate.algorithm,
        setup: candidate.setup,
        position: step,
        action,
      });
    } catch (e) {
      fail(e.message || String(e));
    }
  }
  function appendMove() {
    const move = manual.value.trim();
    if (!move) {
      updateStatus(status, '请先输入该形状的一步转动。', 'error');
      return;
    }
    if (!record) {
      updateStatus(status, '请先载入公式，再从当前步数追加。', 'error');
      return;
    }
    playing = false;
    run('inspect', position + 1, { branch: [...leaves.slice(0, position), move].join(' ') });
  }
  manual.addEventListener('input', () => {
    if (!appending) return;
    retainObservation();
    updateStatus(status, '');
  });
  function save() {
    if (!record) {
      updateStatus(status, '请先载入状态。', 'error');
      return;
    }
    const u = URL.createObjectURL(
        new Blob([JSON.stringify(record, null, 2)], { type: 'application/json' }),
      ),
      a = Box({ tag: 'a', attrs: { href: u, download: '魔方观察记录.json' } });
    a.click();
    setTimeout(() => URL.revokeObjectURL(u), 1000);
  }
  file.onchange = async () => {
    const f = file.files[0];
    if (!f) return;
    file.value = '';
    clear({ keepResult: true });
    const current = revision;
    updateStatus(status, '正在读取观察记录…');
    try {
      if (f.size > 4 * 1024 * 1024) throw Error('观察记录最多 4 MB。');
      const value = validateCubeRecord(JSON.parse(await f.text()));
      if (current !== revision) return;
      run('inspect', value.position, { imported: value });
    } catch (e) {
      if (current !== revision) return;
      retainObservation();
      updateStatus(status, e.message, 'error');
    }
  };
  for (const n of [puzzle, input, setup]) n.addEventListener('input', wipe);
  view.addEventListener('input', () => {
    playing = false;
    run('inspect', position);
  });
  const leave = ({ detail }) => {
      if (detail?.name !== 'cube') clear();
      else if (!record && !worker) run('inspect', position);
    },
    task = ({ detail }) => {
      if (detail?.panel === 'cube') {
        clear();
        run('inspect', position);
      }
    },
    reduced = () => {
      if (motion.matches && playing) stopPlayback();
    };
  const hidden = () => {
    if (document.hidden) stopPlayback();
  };
  document.addEventListener('visibilitychange', hidden);
  motion.addEventListener('change', reduced);
  document.addEventListener('arg:panelchange', leave);
  document.addEventListener('arg:nativetaskchange', task);
  onDisconnect(root, () => {
    wipe();
    document.removeEventListener('visibilitychange', hidden);
    motion.removeEventListener('change', reduced);
    document.removeEventListener('arg:panelchange', leave);
    document.removeEventListener('arg:nativetaskchange', task);
  });
  return { load: () => run('inspect', 0) };
}
