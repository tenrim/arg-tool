import {
  Box,
  Button,
  Input,
  Field,
  Select,
  Option,
  FormGrid,
  Toolbar,
  FilePicker,
  ImageInputPreview,
  element,
  Status,
  updateStatus,
} from '../ui/index.js';
import { eyeSamples } from '../vendor/puzzle-codecs/tables/eyes.js';
import { splitEyes, eyeDirection } from './eyes.js';
import { fold, imageZoom } from './panel-parts.js';
import { drawing } from './drawing.js';
import { makeField } from './form.js';
const sampleNames = Object.keys(eyeSamples);
function eyeText(text) {
  return text
    .replace(/[●↑→↓←]/gu, (c) => String(eyeDirection.indexOf(c)))
    .split(/\r?\n/)
    .map((s) => s.replace(/[ \t]/g, '').replace(/5$/, ''));
}
function eyeComparison(rows, sample) {
  const expected = sample?.split('\n') || [];
  const differences = [];
  for (let i = 0; i < Math.max(expected.length, rows.length); i++) {
    const row = rows[i] || '',
      target = expected[i];
    if (!sample && row && !/[^0-4]/.test(row)) continue;
    if (row === target) continue;
    const columns = [];
    for (let j = 0; j < Math.max(row.length, target?.length || 0); j++) {
      if (sample ? row[j] !== target?.[j] : !/^[0-4]$/.test(row[j])) {
        columns.push(
          j + 1 + '列 ' + (row[j] || '缺') + (sample ? '→' + (target?.[j] || '多余') : ''),
        );
      }
    }
    if (columns.length || target || row)
      differences.push(
        '第 ' +
          (i + 1) +
          ' 行 · ' +
          row.length +
          (target ? '／' + target.length : '') +
          ' 只 · ' +
          columns.join('，'),
      );
  }
  if (sample && !differences.length) return '逐行一致，共 ' + expected.length + ' 行。';
  return differences.join('\n');
}
export function eyePanel({ read, change, act, reset, error }) {
  const pick = Select({
    id: 'eye-sample',
    children: [
      Option('手动输入', ''),
      ...sampleNames.map((s, i) =>
        Option(i + 1 + ' · ' + s + '（' + (s[0] === 'E' ? '东' : '西') + '侧）', s),
      ),
    ],
  });
  const preview = Box({ className: 'codec-array' });
  const zoom = imageZoom('eye-preview-zoom', preview);
  zoom.hidden = true;
  const message = Box({ tag: 'pre', className: 'codec-report' });
  const summary = Status();
  const photo = Input({
    id: 'eye-screenshot',
    type: 'file',
    attrs: { accept: 'image/png,image/jpeg,image/webp', 'aria-label': '选择眼睛截图' },
  });
  const original = ImageInputPreview();
  const common = (label, name, value) =>
    makeField('eye', { label, name, type: 'number', min: 0, max: 20000, value });
  const margins = ['左', '上', '右', '下'].map((label, i) =>
    common('裁去' + label + '边 / px', ['left', 'top', 'right', 'bottom'][i], 0),
  );
  const layout = makeField('eye', {
    name: 'layout',
    label: '读取方式',
    choices: [
      ['auto', '自动定位像素眼睛'],
      ['game7', '像素网格 · 行距 7'],
      ['game', '像素网格 · 行距 6'],
      ['print', '本站导出的图案'],
    ],
    value: 'auto',
  });
  const strip = makeField('eye', {
    name: 'strip',
    label: '从上往下第几组',
    type: 'number',
    min: 1,
    max: 128,
    value: 1,
  });
  const light = makeField('eye', {
    name: 'light',
    label: '深底亮色眼睛',
    type: 'checkbox',
    value: false,
  });
  const lengths = Input({ type: 'text', id: 'eye-lengths', placeholder: '例如 6 6 5 4' });
  const scanInfo = Status();
  const check = () => {
    const text = read();
    message.textContent = '';
    preview.replaceChildren();
    zoom.hidden = true;
    const rows = eyeText(text);
    if (!text) {
      updateStatus(summary, '');
      return;
    }
    if (rows.length > 128 || rows.some((x) => x.length > 120)) {
      updateStatus(summary, '逐行预览上限为 128 行、每行 120 只。可分段核对。');
      return;
    }
    message.textContent = eyeComparison(rows, eyeSamples[pick.value]);
    const safe = rows.map((s) => s.replace(/[^0-4]/g, '?'));
    if (safe.some((s) => s.length)) {
      const image = drawing({ kind: 'eyes', rows: safe });
      preview.append(
        element('img', {
          attrs: {
            src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(image.preview),
            alt: '按输入排列的眼睛图案',
          },
        }),
      );
    }
    try {
      const { cards } = splitEyes(text);
      updateStatus(summary, cards.length + ' 个三角形 · ' + cards.length * 3 + ' 只眼睛。');
    } catch (e) {
      updateStatus(summary, e.message, 'error');
    }
  };
  const setLengths = (rows) => {
    lengths.value = rows.map((r) => r.length).join(' ');
  };
  pick.addEventListener('change', () => {
    if (pick.value) setLengths(eyeSamples[pick.value].split('\n'));
    check();
  });
  const fill = Button({
    id: 'eye-insert',
    text: '载入所选原题',
    on: {
      click: () => {
        if (!pick.value) pick.value = sampleNames[0];
        setLengths(eyeSamples[pick.value].split('\n'));
        change(eyeSamples[pick.value]);
      },
    },
  });
  const scan = Button({
    text: '读取并替换输入',
    id: 'eye-scan',
    on: {
      click: async () => {
        const file = photo.files[0];
        if (!file) return error('请先选择阵列截图。');
        const names = ['left', 'top', 'right', 'bottom'];
        const options = Object.fromEntries(names.map((key, i) => [key, margins[i].read()]));
        options.lengths = lengths.value
          .trim()
          .split(/[\s,，]+/u)
          .map(Number);
        options.layout = layout.read();
        options.strip = strip.read();
        options.light = light.read();
        updateStatus(scanInfo, '');
        await act({ kind: 'scan', file, options }, ({ rows, unsure, count, strip }) => {
          setLengths(rows);
          change(rows.join('\n'));
          updateStatus(
            scanInfo,
            (count ? '第 ' + strip + '／' + count + ' 组 · ' : '') +
              '识别 ' +
              rows.length +
              ' 行，' +
              unsure +
              ' 处不确定。请逐行核对' +
              (unsure ? '并修正问号' : '') +
              '。',
            unsure ? 'error' : 'info',
          );
        });
      },
    },
  });
  const rowLengths = Field({ label: '逐行眼睛数（空格分隔）', control: lengths });
  const adjust = FormGrid({
    layout: 'flow',
    children: [layout.field, strip.field, rowLengths, light.field, ...margins.map((m) => m.field)],
  });
  function syncLayout() {
    strip.field.hidden = layout.read() !== 'auto';
    rowLengths.hidden = !strip.field.hidden;
  }
  layout.control.addEventListener('change', syncLayout);
  syncLayout();
  for (const node of [photo, adjust]) {
    node.addEventListener('input', () => {
      reset();
      updateStatus(scanInfo, '');
    });
  }
  photo.addEventListener('change', () => {
    reset();
    updateStatus(scanInfo, '');
    original.show(photo.files[0]);
  });
  const scanPanel = fold(
    '从截图读取',
    Box({
      attrs: { 'data-file-drop-zone': '' },
      children: [
        element('p', {
          text: '自动定位适合原尺寸或整数倍放大的像素图，一张图有多组时可选序号。手动网格需裁到最外侧眼睛边缘并填写行长，也可沿用上方原题。本站 PNG 选「本站导出的图案」，无需裁边。',
        }),
        FilePicker({ input: photo, triggerLabel: '选择眼睛截图' }),
        original.node,
        adjust,
        scan,
        scanInfo,
      ],
    }),
  );
  const guide = fold(
    '眼睛的读法与核对顺序',
    element('ol', {
      children: [
        '把中心、上、右、下、左依次记为 0、1、2、3、4。两行一起读，每一对从左边重新起步。',
        '上行 a b f、下行 c e d。先读正三角 abc，再读倒三角 def。三位五进制表示 0～82 的一个编号。',
        '按当前顺序找到编号对应的字符位置，再按公开的发牌顺序更新。下一行沿用这份顺序，下一整段才重新开始。',
        '点「转换」后展开结果下的逐步记录，可检查每一组的编号、位置和对应文字。',
      ].map((text) => element('li', { text })),
    }),
  );
  const box = Box({
    className: 'codec-eye-panel',
    children: [
      Toolbar({
        children: [
          Field({ label: '原题对照', control: pick }),
          fill,
          Button({ text: '沿用输入行长', on: { click: () => setLengths(eyeText(read())) } }),
        ],
      }),
      summary,
      message,
      preview,
      zoom,
      guide,
      scanPanel,
    ],
  });
  function sync(enabled, origin) {
    box.hidden = !enabled;
    if (!enabled) return;
    if (origin === 'typed') pick.value = '';
    check();
  }
  function receive(files) {
    // The picker resets after the handoff. Sharing its live FileList would
    // clear the screenshot as well, even with a preview on screen.
    const transfer = new DataTransfer();
    transfer.items.add(files[0]);
    photo.files = transfer.files;
    photo.dispatchEvent(new Event('change', { bubbles: true }));
    scanPanel.open = true;
    scanPanel.scrollIntoView({ block: 'nearest' });
  }
  function clear() {
    photo.value = '';
    original.show(null);
    pick.value = '';
    lengths.value = '';
    updateStatus(scanInfo, '');
  }
  return {
    box,
    photo,
    sync,
    receive,
    clear,
    select(name) {
      pick.value = name;
      setLengths(eyeSamples[name].split('\n'));
    },
    use(rows) {
      pick.value = '';
      setLengths(rows);
    },
    sample: (name) => eyeSamples[name],
  };
}
