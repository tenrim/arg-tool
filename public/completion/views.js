import {
  Box,
  Button,
  ConversionWorkbench,
  Disclosure,
  Field,
  Input,
  Option,
  Select,
  Status,
  Textarea,
  Toolbar,
  ToolPanel,
  ToolHeader,
  Link,
  onDisconnect,
  updateStatus,
} from '../ui/index.js';
import { taskSession, saveFile } from '../expansion/session.js';
import { restoreLoadedParameters } from '../tool-preferences.js';
import { ENGLISH_DATASETS } from '../expansion/hunt-data.js';
import { BYTE_CODEC_OPTIONS, COMPLETION_TASKS } from './catalog.js';
import { completionJob } from './job.js';
import { mountVirtualKeyboard } from './keyboard.js';
import { mountOrigami } from './origami.js';
import { BASE37_ALPHABETS } from './numerals.js';
import { keyboardLayouts } from './keyboard-layout.js';
const choice = (id, rows) =>
  Select({
    id,
    children: rows.map((r) => Option(Array.isArray(r) ? r[1] : r, Array.isArray(r) ? r[0] : r)),
  });
const direction = [
  ['encode', '编码'],
  ['decode', '解码'],
];
const fields = {
  gs8: [
    [
      'direction',
      '操作',
      [
        ['encode', '文字／标记转盲文'],
        ['decode', '盲文转文字／标记'],
        ['table', '完整码表查询'],
      ],
    ],
    [
      'syntax',
      '输入解释',
      [
        ['text', '原样文字'],
        ['tokens', '允许 {条目ID} 结构标记'],
      ],
    ],
  ],
  'marine-signals': [
    ['direction', '方向', direction],
    [
      'substitutes',
      '重复字符',
      [
        ['yes', '使用国际信号规则的三个代用旗'],
        ['no', '直接重复旗帜（文字图形）'],
      ],
    ],
  ],
  'byte-codecs': [
    ['codec', '编码', BYTE_CODEC_OPTIONS],
    ['direction', '方向', direction],
    [
      'format',
      '字节表示',
      [
        ['utf8', 'UTF-8 文字'],
        ['hex', '十六进制字节'],
        ['base64', 'Base64 字节'],
      ],
    ],
  ],
  'integer-codecs': [
    [
      'codec',
      '编码',
      [
        ['fibonacci', 'Fibonacci'],
        ['negafibonacci', 'NegaFibonacci（有符号整数）'],
        ['gamma', 'Elias Gamma'],
        ['delta', 'Elias Delta'],
        ['base26', 'Base26 双射（A=1）'],
        ['base37', 'Base37（0–9、A–Z、空格）'],
        ['shadoks', 'Shadoks（Ga / Bu / Zo / Meu）'],
        ['excess3-digits', '十进制数字余 3 码'],
        ['crockford-integer', 'Crockford Base32 整数'],
        ['crockford-check', 'Crockford Base32 整数与校验符'],
      ],
    ],
    ['direction', '方向', direction],
  ],
  'keyboard-extra': [
    [
      'mode',
      '规则',
      [
        ['coordinates', '行、列坐标'],
        ['column-row', '列、行坐标'],
        ['shift-left', '逐行左移（循环）'],
        ['shift-right', '逐行右移（循环）'],
        ['mirror', '逐行镜像'],
        ['dvorak', 'QWERTY → Dvorak 键位'],
        ['multitap', '手机多击编码'],
      ],
    ],
    ['direction', '方向', direction],
  ],
  t9: [['dictionary', '完整词库', ENGLISH_DATASETS.map((x) => [x.id, x.title])]],
  'color-codes': [
    [
      'mode',
      '规则',
      [
        ['resistor', '电阻 3–6 色环'],
        ['capacitor', '电容三色数值'],
        ['cable', '25 对线缆'],
        ['permutation', '排列与排名'],
      ],
    ],
    ['direction', '方向', direction],
    ['alphabet', '排列符号顺序', 'A B C D'],
  ],
  nato: [['direction', '方向', direction]],
  'semaphore-batch': [
    ['direction', '方向', direction],
    [
      'representation',
      '符号表示',
      [
        ['angle', '角度：上方 0°，顺时针'],
        ['clock', '钟面：12 点为上方'],
      ],
    ],
    [
      'style',
      '图形',
      [
        ['flags', '双旗'],
        ['clock', '时钟'],
        ['trousers', '裤形'],
      ],
    ],
    [
      'animation',
      '输出',
      [
        ['static', '整页图形'],
        ['animated', '逐字 SVG 动画'],
      ],
    ],
  ],
  prussian: [
    [
      'direction',
      '操作',
      [
        ['encode', '全文检索完整码本'],
        ['decode', '电报码与六臂图形'],
        ['visual', '六臂位置转报码'],
      ],
    ],
  ],
  'braille-languages': [
    ['direction', '方向', direction],
    ['table', '翻译规则', []],
  ],
  'barcode-generate': [
    ['symbology', '条码制式', []],
    [
      'format',
      '输入格式',
      [
        ['utf8', '文字'],
        ['hex', '十六进制原始字节'],
        ['base64', 'Base64 原始字节'],
      ],
    ],
    ['options', '完整引擎参数 JSON', '{}'],
  ],
};
fields['integer-codecs'][0][2].push(
  ['base26-zero', 'Base26 位值（A=0）'],
  ['gray-integer', 'Gray 整数'],
  ['hamming', 'Hamming 完整二进制块'],
);
fields['keyboard-extra'][0][2].push(
  ['layout-change', '完整语言布局换位'],
  ['layout-positions', '完整语言布局坐标'],
);
fields['keyboard-extra'].push(
  ['fromLayout', '来源布局', []],
  ['fromLayer', '来源按键层', []],
  ['toLayout', '目标布局', []],
  ['toLayer', '目标按键层', []],
  ['rowOrigin', '首行坐标', '1'],
  ['columnOrigin', '首列坐标', '1'],
);
fields['integer-codecs'].push(
  [
    'reverseLetters',
    'Base26 字母顺序',
    [
      ['no', '正常'],
      ['yes', '反向'],
    ],
  ],
  [
    'base37Alphabet',
    'Base37 字母表',
    BASE37_ALPHABETS.map((s, i) => [String(i), s.replaceAll(' ', '_')]),
  ],
  [
    'separator',
    'Base37 分隔符',
    [
      ['space', '空格'],
      ['underscore', '下划线'],
    ],
  ],
  [
    'numberBase',
    'Gray 数字进制',
    [
      ['2', '二进制'],
      ['10', '十进制'],
      ['16', '十六进制'],
    ],
  ],
  ['parityBits', 'Hamming 校验位', Array.from({ length: 15 }, (_, i) => String(i + 2))],
  [
    'extended',
    '扩展总体校验',
    [
      ['no', '不添加'],
      ['yes', '添加（SECDED）'],
    ],
  ],
  [
    'parityPosition',
    '总体校验位位置',
    [
      ['first', '第一位'],
      ['last', '最后一位'],
    ],
  ],
  [
    'display',
    'Hamming 解码结果',
    [
      ['data', '原始数据'],
      ['corrected', '纠正后的完整码字'],
      ['positions', '错误位置（0 为未检出）'],
    ],
  ],
);
fields['color-codes'][0][2][1][1] = '电容 3–5 色环';
fields['color-codes'].push(
  ['bands', '环数', ['3', '4', '5', '6']],
  ['tolerancePercent', '容差（%）', '5'],
  ['temperaturePPM', '温度系数（ppm/K）', '100'],
  [
    'series',
    '电容色码系列',
    [
      ['polyester', '聚酯 5 环'],
      ['precision', '精密容差色码'],
    ],
  ],
  [
    'volts',
    '额定电压',
    [
      ['250', '250 V'],
      ['400', '400 V'],
    ],
  ],
);
const choiceLabels = {
  'keyboard-extra': '完整语言布局',
  'braille-languages': '盲文翻译规则',
  'barcode-generate': '条码制式',
};

function choicesReady(id, controls) {
  if (id === 'braille-languages') return !!controls.table.value;
  if (id === 'barcode-generate') return !!controls.symbology.value;
  if (id !== 'keyboard-extra' || !controls.mode.value.startsWith('layout-')) return true;
  return !!(
    controls.fromLayout.value &&
    controls.fromLayer.value &&
    (controls.mode.value !== 'layout-change' || (controls.toLayout.value && controls.toLayer.value))
  );
}

// Option loading has its own status. Editing the input clears calculation
// results, but must not erase the recovery action for a missing catalogue.
function mountChoices(id, controls, view, panel, session) {
  const label = choiceLabels[id];
  if (!label) return;
  const status = Status({ id: id + '-options-status' });
  const retry = Button({ id: id + '-options-retry', text: '重新加载', hidden: true });
  const feedback = Toolbar({ children: [status, retry], hidden: true });
  view.parameters.after(feedback);
  let ready = false,
    request = null,
    timer;
  const pendingControls = fields[id]
    .filter(([, , values]) => Array.isArray(values) && !values.length)
    .map(([name]) => controls[name]);
  for (const control of pendingControls) control.disabled = true;
  function cancel() {
    clearTimeout(timer);
    request?.abort();
    request = null;
  }
  function failed(reason) {
    cancel();
    updateStatus(status, label + reason + '，请重新加载。', 'error');
    retry.hidden = false;
    session.refreshRunState();
  }
  async function load() {
    if (ready || request || panel.hidden || !panel.isConnected) return;
    const controller = new AbortController();
    request = controller;
    feedback.hidden = false;
    retry.hidden = true;
    updateStatus(status, '正在加载' + label + '…');
    timer = setTimeout(() => failed('加载超时'), 30000);
    try {
      if (id === 'keyboard-extra') {
        const definitions = await keyboardLayouts();
        if (request !== controller) return;
        const layouts = Object.keys(definitions);
        if (
          !definitions.english ||
          !definitions.french ||
          layouts.some((key) => !Object.keys(definitions[key].layout).length)
        )
          throw Error();
        for (const prefix of ['from', 'to']) {
          const layout = controls[prefix + 'Layout'],
            layer = controls[prefix + 'Layer'];
          layout.replaceChildren(...layouts.map((key) => Option(key, key)));
          layout.value = prefix === 'from' ? 'english' : 'french';
          const sync = () => {
            layer.replaceChildren(
              ...Object.keys(definitions[layout.value].layout).map((key) => Option(key, key)),
            );
            session.refreshRunState();
          };
          layout.addEventListener('change', sync);
          sync();
        }
      } else if (id === 'braille-languages') {
        const res = await fetch(
          new URL('../vendor/completion/liblouis/tables.json', import.meta.url),
          { signal: controller.signal },
        );
        if (!res.ok) throw Error();
        const tables = await res.json();
        if (request !== controller) return;
        if (!tables.some((t) => t.file === 'en-ueb-g2.ctb')) throw Error();
        controls.table.replaceChildren(
          ...tables.map((t) => Option(t.name + ' · ' + t.file, t.file)),
        );
        controls.table.value = 'en-ueb-g2.ctb';
        updateStatus(view.status, `已载入全部 ${tables.length} 份规则表。`);
      } else {
        const { symbolList } = await import('../vendor/completion/bwip-js/bwip-js.mjs');
        if (request !== controller) return;
        const list = typeof symbolList === 'function' ? symbolList() : symbolList;
        if (!list.some((t) => t.bcid === 'qrcode')) throw Error();
        controls.symbology.replaceChildren(...list.map((t) => Option(t.desc || t.bcid, t.bcid)));
        controls.symbology.value = 'qrcode';
        view.parameters.after(
          Link({
            text: '完整制式与参数说明',
            attrs: {
              href: 'https://github.com/bwipp/postscriptbarcode/wiki/Barcode-Reference',
              target: '_blank',
              rel: 'noopener noreferrer',
            },
          }),
        );
      }
      clearTimeout(timer);
      request = null;
      ready = true;
      for (const control of pendingControls) control.disabled = false;
      restoreLoadedParameters(panel, pendingControls);
      feedback.hidden = true;
      updateStatus(status, '');
      session.refreshRunState();
    } catch {
      if (request === controller) failed('加载失败');
    }
  }
  const change = ({ detail }) => {
    if (detail?.name === id) load();
    else cancel();
  };
  retry.addEventListener('click', load);
  document.addEventListener('arg:panelchange', change);
  onDisconnect(panel, () => {
    cancel();
    document.removeEventListener('arg:panelchange', change);
  });
}

export function mountCompletion(host) {
  const keyboard = mountVirtualKeyboard(host),
    origami = mountOrigami(host),
    sessions = keyboard.sessions,
    panels = [...keyboard.panels, ...origami.panels];
  for (const task of COMPLETION_TASKS.filter((t) => fields[t.id])) {
    const controls = {},
      settings = fields[task.id].map(([name, label, values]) => {
        const control = Array.isArray(values)
          ? choice(task.id + '-' + name, values)
          : name === 'options'
            ? Textarea({
                id: task.id + '-' + name,
                value: values,
                autoSize: true,
                minRows: 2,
                maxRows: 8,
              })
            : Input({ id: task.id + '-' + name, value: values });
        controls[name] = control;
        const field = Field({ label, control, span: name === 'options' ? 'full' : undefined });
        return name === 'options'
          ? Disclosure({
              preference: 'advancedParameters',
              children: [Box({ tag: 'summary', text: '引擎附加参数' }), field],
            })
          : field;
      });
    const view = ConversionWorkbench({
      id: task.id,
      settings,
      inputLimit: { codeUnits: task.id === 'braille-languages' ? 100000 : 2000000 },
    });
    const panel = ToolPanel({
      id: 'panel-' + task.id,
      className: 'panel',
      hidden: true,
      header: ToolHeader({ className: 'page-heading', title: task.title }),
      body: view.root,
    });
    host.append(panel);
    panels.push(panel);
    if (task.id === 'integer-codecs') controls.parityBits.value = '3';
    if (task.id === 'color-codes') {
      controls.direction.value = 'decode';
      controls.bands.value = '4';
    }
    const reveal = () => {
      const show = (key, yes) => {
        if (controls[key]) controls[key].closest('[data-ui=field]').hidden = !yes;
      };
      if (task.id === 'integer-codecs') {
        const c = controls.codec.value;
        show('reverseLetters', ['base26', 'base26-zero'].includes(c));
        for (const k of ['base37Alphabet', 'separator']) show(k, c === 'base37');
        show('numberBase', c === 'gray-integer');
        for (const k of ['parityBits', 'extended']) show(k, c === 'hamming');
        show('parityPosition', c === 'hamming' && controls.extended.value === 'yes');
        show('display', c === 'hamming' && controls.direction.value === 'decode');
      }
      if (task.id === 'keyboard-extra') {
        for (const k of ['fromLayout', 'fromLayer'])
          show(k, controls.mode.value.startsWith('layout-'));
        for (const k of ['toLayout', 'toLayer']) show(k, controls.mode.value === 'layout-change');
        for (const k of ['rowOrigin', 'columnOrigin'])
          show(k, controls.mode.value === 'layout-positions');
      }
      if (task.id === 'color-codes') {
        const m = controls.mode.value,
          e = controls.direction.value === 'encode';
        show('alphabet', m === 'permutation');
        show('bands', e && ['resistor', 'capacitor'].includes(m));
        show(
          'tolerancePercent',
          e && ['resistor', 'capacitor'].includes(m) && controls.bands.value !== '3',
        );
        show('temperaturePPM', e && m === 'resistor' && controls.bands.value === '6');
        show('series', m === 'capacitor');
        show(
          'volts',
          e &&
            m === 'capacitor' &&
            controls.bands.value === '5' &&
            controls.series.value === 'polyester',
        );
      }
    };
    for (const control of Object.values(controls)) control.addEventListener('change', reveal);
    reveal();
    if (task.id === 'byte-codecs') {
      const announce = () => {
        controls.format
          .closest('.ui-field')
          ?.toggleAttribute('hidden', ['aaencode', 'jjencode'].includes(controls.codec.value));
        document.dispatchEvent(
          new CustomEvent('arg:taskimplementationchange', {
            detail: {
              name: task.id,
              codec: controls.codec.value,
              direction: controls.direction.value,
            },
          }),
        );
      };
      controls.codec.addEventListener('change', announce);
      controls.direction.addEventListener('change', announce);
      announce();
    }
    if (task.id === 'keyboard-extra') {
      const announce = () =>
        document.dispatchEvent(
          new CustomEvent('arg:taskimplementationchange', {
            detail: { name: task.id, mode: controls.mode.value },
          }),
        );
      controls.mode.addEventListener('change', announce);
      announce();
    }
    let previewURL = null;
    const session = taskSession(view, {
      id: task.id,
      canRun: () => choicesReady(task.id, controls),
      options: () => Object.fromEntries(Object.entries(controls).map(([k, v]) => [k, v.value])),
      execute: (input, options, hooks) => completionJob({ task: task.id, input, options }, hooks),
      onInvalidate: () => {
        if (previewURL) URL.revokeObjectURL(previewURL);
        previewURL = null;
      },
      render: (r) => {
        if (r.svg) {
          previewURL = URL.createObjectURL(new Blob([r.svg], { type: 'image/svg+xml' }));
          view.details.append(
            Box({
              tag: 'img',
              attrs: { src: previewURL, alt: task.title + '图形结果', class: 'completion-barcode' },
            }),
          );
        }
      },
      save: (r) =>
        saveFile(
          r.svg || r.output,
          task.title + (r.svg ? '.svg' : '.txt'),
          r.svg ? 'image/svg+xml' : 'text/plain;charset=utf-8',
        ),
    });
    sessions.set(task.id, session);
    mountChoices(task.id, controls, view, panel, session);
    onDisconnect(panel, () => {
      if (previewURL) URL.revokeObjectURL(previewURL);
    });
  }
  return { panels, sessions };
}
