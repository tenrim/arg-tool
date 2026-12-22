import {
  Box,
  Button,
  Input,
  FilePicker,
  ImageInputPreview,
  Toolbar,
  ConversionWorkbench,
  registerFileDropAnchor,
  updateStatus,
  setTextareaValue,
  Status,
  onDisconnect,
} from '../ui/index.js';
import { resultRecording } from '../result-recording.js';
import { createJob } from '../fun-tools/client.js';
import { makeField, parameterForm } from './form.js';
import { sortOrder, codecDefaults } from './options.js';
import { resultPanel } from './results.js';
import { fold } from './panel-parts.js';
import { PUZZLE_HELP } from './help.js';
import { sourceBytes } from './byte-io.js';
import { hexOf } from './bits.js';

function sample(id, options) {
  switch (id) {
    case 'base-padding':
      return options.format === 'base32'
        ? 'MF======\nME======\nME======\nMF======'
        : options.format === 'base32hex'
          ? 'C5======\nC4======\nC4======\nC5======'
          : 'TU==\nTR==';
    case 'trunic':
    case 'tuneic':
      return 'mɪst / ɹuːn';
    case 'dni':
      return '2026';
    case 'animal-flute':
      return '1 3 5 8 - 7 5 3 1';
    case 'proquint':
      return options.quantity === 'ip'
        ? '127.0.0.1'
        : options.quantity === 'number'
          ? '2130706433'
          : 'MIST';
    case 'fez':
      return options.fezSet === 'moves'
        ? '↑ RT A LT ↓'
        : options.fezSet === 'numbers'
          ? '0 1 2 3 4 5 6 7 8 9 10'
          : 'QUIZ';
    case 'noita-runes':
      return 'NOITA 2026';
    case 'ccc-cipher':
      return options.cccMode === 'digits' ? 'JVFVGVA' : '迷雾';
    case 'multibase':
      return options.prefix === 'p' ? 'MIST' : 'MISTARG';
    case 'family-names':
    case 'base128':
    case 'base16384':
    case 'base2048':
    case 'base32768':
    case 'base122':
    case 'base256emoji':
    case 'ecoji':
    case 'hexagram-codec':
    case 'noita-eyes':
    case 'galactic':
      return 'MISTARG';
    default:
      return '迷雾';
  }
}
export async function mountWorkbench({ panel, body, task }) {
  const { id, group, directions } = task,
    game = group === 'game-scripts';
  const [keys, pictures, eyes] = await Promise.all([
    game ? import('./keypad.js') : null,
    game ? import('./drawing.js') : null,
    id === 'noita-eyes' ? import('./eye-panel.js') : null,
  ]);
  const direction = makeField(id, {
    name: 'direction',
    label: '方向',
    choices: directions.map((d) => [d.id, d.label]),
    value: directions[0].id,
  });
  const sources = [
    ['text', '直接输入'],
    ['file', '本机文件'],
    ...(!game
      ? [
          ['hex', '十六进制'],
          ['base64', 'Base64'],
          ['bits', '二进制'],
        ]
      : []),
  ];
  const source = makeField(id, {
    name: 'source',
    label: '输入方式',
    choices: sources,
    value: 'text',
  });
  const view = ConversionWorkbench({ id, settings: [direction.field, source.field] });
  view.input.removeAttribute('maxlength');
  const file = Input({ type: 'file', id: id + '-file', attrs: { 'aria-label': '选择本机文件' } });
  const image = ImageInputPreview(),
    fileInfo = Status();
  const picker = Box({
    attrs: { 'data-file-drop-zone': '' },
    children: [
      FilePicker({ input: file, triggerLabel: '选择本机文件', showFilename: false }),
      fileInfo,
      image.node,
    ],
  });
  const textField = view.input.closest('[data-ui=field]');
  textField.after(picker);
  const example = Button({ id: id + '-example', text: '填入示例', variant: 'quiet' });
  const clear = Button({ text: '清空输入', id: id + '-clear', variant: 'quiet' });
  const support = view.root.querySelector('.ui-conversion-support');
  const hint = Box({ tag: 'span', text: PUZZLE_HELP[id].steps[0] });
  support.append(view.status, Toolbar({ children: [hint, example, clear] }));
  const pad = Box({ className: 'codec-pad' }),
    extras = Box();
  if (game) view.inputCard.append(pad);
  if (id === 'noita-eyes' || id === 'custom-base') view.inputCard.append(extras);
  body.replaceChildren(view.root);
  const job = createJob(new URL('./worker.js', import.meta.url), 'module');
  let busy = false,
    revision = 0,
    form,
    upload,
    draftBytes,
    inputSnapshot,
    eye,
    stored = {},
    decoded = false,
    forgetExtraction;
  const recording = resultRecording({
    id: id + '-record',
    panel,
    anchor: view.save,
    onLeave: (reason) => {
      if (busy || reason === 'task-change') invalidate();
      result.stopMedia();
    },
  });
  const error = (message) => updateStatus(view.status, message, 'error');
  const result = resultPanel({
    view,
    id,
    drawing: pictures?.drawing,
    recording,
    error,
    choose: (variant, chunk) => {
      setOption('variant', variant);
      if (chunk) setOption('chunk', chunk);
      view.run.click();
    },
    continueWith,
  });
  function setBusy(value) {
    busy = value;
    example.disabled = value;
    view.run.disabled = value;
    view.stop.disabled = !value;
  }
  function invalidate() {
    revision++;
    job.cancel();
    setBusy(false);
    result.clear();
    updateStatus(view.status, '');
  }
  function protect(fn) {
    try {
      return fn();
    } catch (e) {
      error(e.message);
    }
  }
  async function act(payload, success) {
    invalidate();
    const ticket = revision;
    setBusy(true);
    updateStatus(view.status, '正在本地处理…');
    try {
      const output = await job.run(payload);
      if (ticket !== revision || panel.hidden) return;
      if (output.midi) {
        try {
          output.wav = await job.run({
            kind: 'audio',
            midi: output.midi,
            tempo: payload.options.tempo,
          });
        } catch (e) {
          if (ticket === revision) output.note += ' 未生成试听。' + e.message;
        }
      }
      if (ticket !== revision || panel.hidden) return;
      updateStatus(view.status, '处理完成。', 'success');
      success(output);
    } catch (e) {
      if (ticket === revision) {
        result.clear();
        error(e.message);
      }
    } finally {
      if (ticket === revision) setBusy(false);
    }
  }
  function read() {
    // A textarea normalizes CRLF and CR to LF. Keep the adopted input
    // byte-for-byte until the user actually edits it.
    return inputSnapshot?.display === view.input.value ? inputSnapshot.text : view.input.value;
  }
  function syncSource() {
    const selected = source.read();
    picker.hidden = selected !== 'file';
    textField.hidden = selected === 'file';
    view.input.placeholder =
      selected === 'hex'
        ? '例如 00 4D 49 53 54'
        : selected === 'base64'
          ? '粘贴 Base64 字节'
          : selected === 'bits'
            ? '每八位一字节'
            : decoded
              ? directions.find((d) => d.id === 'decode').label + ' · 粘贴或填入示例'
              : '输入原文或填入示例';
    updateStatus(
      fileInfo,
      upload
        ? upload.name + ' · ' + upload.size.toLocaleString() + ' 字节'
        : '选择或拖入文件，仅在本机处理。',
    );
    image.show(picker.hidden ? null : upload);
    if (game) pad.hidden = selected !== 'text';
    eye?.sync(selected === 'text' && decoded && stored.eyeFormat === 'rows');
    if (id === 'custom-base') extras.hidden = selected !== 'text';
  }
  function change(text, format = 'text', bytes, inputFile) {
    invalidate();
    forgetExtraction?.();
    if (!inputFile || inputFile !== file.files[0]) file.value = '';
    upload = inputFile;
    draftBytes = bytes;
    source.control.value = format;
    setTextareaValue(view.input, text, { feedback: false });
    inputSnapshot = text.includes('\r') ? { text, display: view.input.value } : null;
    syncSource();
    view.input.setSelectionRange(text.length, text.length);
  }
  function append(value, separator = '') {
    const node = view.input,
      a = node.selectionStart,
      b = node.selectionEnd;
    const before = node.value.slice(0, a),
      after = node.value.slice(b);
    const addition =
      (before && !/\s$/u.test(before) ? separator : '') +
      value +
      (after && !/^\s/u.test(after) ? separator : '');
    change(before + addition + after);
    node.setSelectionRange(a + addition.length, a + addition.length);
  }
  function addDigit(n) {
    if (!decoded) {
      if (read().trim()) return error('输入区还有十进制数字。请先转换或清空，再点选 D’ni 符号。');
      setDirection('decode');
    }
    append('[' + n + ']', ' ');
  }
  const context = { id, read, change, append, addDigit, act, error, reset: invalidate, protect };
  function refreshPad() {
    if (!game) return;
    const node = keys.keypad({ ...context, decode: decoded, values: stored });
    pad.replaceChildren();
    if (!node) return;
    const title =
      id === 'trunic' && decoded
        ? '拼装一枚符文'
        : (id === 'trunic' || id === 'tuneic') && !decoded
          ? '音标与例词'
          : '点选录入';
    pad.append(fold(title, node, true));
  }
  function setOption(name, value) {
    const item = form.fields.get(name);
    if (!item) return;
    if (item.control.type === 'checkbox') item.control.checked = !!value;
    else item.control.value = value;
    item.control.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function setDirection(value) {
    if (direction.read() === value) return;
    direction.control.value = value;
    direction.control.dispatchEvent(new Event('change', { bubbles: true }));
  }
  let explicitProfile = false;
  function configure() {
    invalidate();
    decoded = direction.read() === 'decode';
    if (decoded && !explicitProfile) {
      if (id === 'base128') delete stored.variant;
      if (id === 'ecoji') delete stored.version;
    }
    if (!decoded && (stored.variant === 'auto' || stored.version === 'auto')) {
      if (stored.variant === 'auto') delete stored.variant;
      if (stored.version === 'auto') delete stored.version;
    }
    form?.dispose();
    form = parameterForm({
      parent: view.parameters,
      id,
      decode: decoded,
      values: stored,
      onChange: (name) => {
        if (name === 'variant' || name === 'version') explicitProfile = true;
        invalidate();
        if (
          [
            'fezSet',
            'moveOrientation',
            'reading',
            'eyeFormat',
            'sgaStyle',
            'lower',
            'sharp',
            'octave',
          ].includes(name)
        ) {
          syncSource();
          protect(refreshPad);
        }
      },
    });
    syncSource();
    protect(refreshPad);
    view.run.textContent = id === 'base-padding' ? (decoded ? '检查填充位' : '写入填充位') : '转换';
  }
  if (eyes) {
    eye = eyes.eyePanel(context);
    extras.append(eye.box);
  }
  registerFileDropAnchor(file, source.control, { fallbackFor: eye?.photo });
  if (id === 'custom-base') {
    const order = makeField(id, sortOrder),
      report = Box({ tag: 'pre', className: 'codec-report' });
    let extracted;
    const apply = Button({
      text: '采用提取字表',
      disabled: true,
      on: { click: () => setOption('alphabet', extracted) },
    });
    const extract = Button({
      id: id + '-extract',
      text: '统计输入字符',
      on: {
        click: () => {
          if (!read()) return error('请先输入要统计的材料。');
          act(
            {
              kind: 'extract',
              text: read(),
              options: { unit: stored.unit, separator: stored.separator, order: order.read() },
            },
            (data) => {
              extracted = data.alphabet;
              apply.disabled = false;
              report.textContent =
                '共 ' +
                data.count +
                ' 项，' +
                data.list.length +
                ' 种。\n' +
                data.list.map(([k, n]) => JSON.stringify(k) + ' × ' + n).join('  ');
            },
          );
        },
      },
    });
    forgetExtraction = () => {
      extracted = null;
      report.textContent = '';
      apply.disabled = true;
    };
    for (const el of [order.control, view.input, view.parameters]) {
      el.addEventListener('input', forgetExtraction);
      el.addEventListener('change', forgetExtraction);
    }
    order.control.addEventListener('change', invalidate);
    extras.append(Toolbar({ children: [order.field, extract, apply] }), report);
  }
  function continueWith(r) {
    if (id === 'base-padding' && decoded) {
      stored.secretMode = 'bits';
      stored.secret = r.tails;
      setDirection('encode');
      change(r.normalized);
      return;
    }
    if (eye && r.diagram) eye.use(r.diagram.rows);
    if (r.variant) stored.variant = r.variant;
    if (r.chunk) stored.chunk = r.chunk;
    if (r.prefix) stored.prefix = r.prefix;
    if (r.inputLength) stored.byteLength = r.inputLength;
    const takeBytes =
      decoded &&
      r.bytes &&
      (r.binary || (stored.charset && stored.charset !== 'utf-8') || r.text.includes('\r')) &&
      !(id === 'proquint' && stored.quantity !== 'bytes');
    const keepRaw = !decoded && r.bytes && r.text.includes('\r');
    setDirection(decoded ? 'encode' : 'decode');
    if (takeBytes || keepRaw) change(hexOf(r.bytes), 'hex', r.bytes);
    else change(r.text);
    view.input.focus();
  }
  configure();
  direction.control.addEventListener('change', () => {
    if (decoded !== (direction.read() === 'decode')) configure();
  });
  source.control.addEventListener('change', () => {
    forgetExtraction?.();
    invalidate();
    draftBytes = null;
    if (source.read() !== 'file') {
      file.value = '';
      upload = null;
    }
    syncSource();
  });
  file.addEventListener('change', () => {
    const selected = file.files[0];
    if (
      eye &&
      selected &&
      (/^image\/(?:png|jpeg|webp)$/i.test(selected.type) ||
        /\.(?:png|jpe?g|webp)$/i.test(selected.name))
    ) {
      setDirection('decode');
      if (stored.eyeFormat !== 'rows') setOption('eyeFormat', 'rows');
      upload = null;
      source.control.value = 'text';
      syncSource();
      eye.receive(file.files);
      file.value = '';
      return;
    }
    change('', 'file', undefined, selected);
  });
  view.input.addEventListener('input', () => {
    invalidate();
    inputSnapshot = null;
    draftBytes = null;
    if (!eye?.box.hidden) eye?.sync(true);
  });
  view.stop.onclick = () => {
    invalidate();
    updateStatus(view.status, '已停止。');
  };
  clear.onclick = () => {
    eye?.clear();
    change('');
    view.input.focus();
  };
  view.run.onclick = () =>
    protect(() => {
      const options = form.read();
      if (source.read() === 'file' && !upload) return error('请先选择文件。');
      act(
        {
          id,
          options,
          decode: decoded,
          source: source.read(),
          text: source.read() === 'file' ? '' : read(),
          file: source.read() === 'file' ? upload : undefined,
          bytes: draftBytes,
        },
        (value) => result.publish(value, { decode: decoded }),
      );
    });
  example.onclick = () =>
    protect(() => {
      const options = form.read(),
        text = sample(id, options);
      if (decoded && eye && options.eyeFormat === 'rows') {
        eye.select('E1');
        change(eye.sample('E1'));
        return;
      }
      if (!decoded || id === 'base-padding') {
        change(text);
        return;
      }
      const defaults = { ...codecDefaults(id), ...options };
      if (defaults.variant === 'auto') defaults.variant = 'latin';
      return act({ kind: 'example', id, text, options: defaults }, (value) => {
        if (value.text.includes('\r') && value.bytes)
          change(hexOf(value.bytes), 'hex', value.bytes);
        else change(value.text);
      });
    });
  onDisconnect(view.root, () => {
    invalidate();
  });
  function getInputModel() {
    if (source.read() === 'file')
      return upload ? { kind: 'file', source: 'file', file: upload } : null;
    if (draftBytes) return { kind: 'bytes', source: 'result', bytes: draftBytes };
    if (source.read() === 'bits' && read()) {
      try {
        return { kind: 'bytes', source: 'result', bytes: sourceBytes(read(), 'bits') };
      } catch (e) {
        if (e.code === 'INPUT_INVALID') return null;
        throw e;
      }
    }
    return { kind: 'text', source: source.read(), text: read() };
  }
  // Passing through a compatible tool without editing returns the same source.
  // Keep the completed result and its lease only for that exact input.
  function sameInput(value) {
    if (value.kind === 'text')
      return !draftBytes && source.read() === value.source && read() === value.text;
    if (value.kind === 'file') return source.read() === 'file' && upload === value.file;
    if (value.kind !== 'bytes') return false;
    const bytes = getInputModel()?.bytes;
    if (!bytes || bytes.length !== value.bytes.length) return false;
    for (let i = 0; i < bytes.length; i++) if (bytes[i] !== value.bytes[i]) return false;
    return true;
  }
  function adoptInput(value) {
    if (game) return false;
    if (sameInput(value)) return true;
    if (value.kind === 'text') change(value.text, value.source);
    else if (value.kind === 'file') change('', 'file', undefined, value.file);
    else if (value.kind === 'bytes') change(hexOf(value.bytes), 'hex', value.bytes);
    else return false;
    return true;
  }
  return {
    getInputModel,
    adoptInput,
    loadClue(text, options) {
      eye?.clear();
      setDirection('decode');
      explicitProfile = Boolean(options?.variant || options?.version);
      stored = { ...codecDefaults(id, true), ...options };
      configure();
      change(text);
    },
  };
}
