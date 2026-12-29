import {
  element as uiElement,
  render as uiRender,
  Card,
  Box,
  Button,
  Field,
  Option,
  Select,
} from '../ui/index.js';
import { $, field, area, button, status, action, setStatus, copy, sendTo } from './common.js';
import { SemaphoreEncoding } from '../vendor/puzzle-lib/Semaphore/SemaphoreEncoding.js';
import { morseMap, brailleEncode } from '../engine.js';
import { mountBraille } from './braille.js';
import { resultRecording } from '../result-recording.js';
export function initSymbols() {
  const root = uiElement('div');
  root.className = 'r1-panel r1-gap symbols-workspace';
  uiRender(
    root,
    `<div class="native-symbol-sections"><div class="surface" data-native-section="semaphore"><h2>旗语输入</h2><div id="semaphore-pad" class="r1-compass" role="group" aria-label="旗杆方向"></div><svg id="semaphore-preview" viewBox="0 0 200 200" class="r1-semaphore" aria-label="当前旗语"></svg><div id="semaphore-letter" class="r1-note">请选择两个方向</div>${button('semaphore-add', '确认录入')}</div><div class="surface" data-native-section="morse"><h2>摩斯录入</h2><div class="button-row wrap">${button('morse-dot', '点 ·')}${button('morse-dash', '划 −')}${button('morse-back', '退一位')}${button('morse-add', '追加字母')}</div><div id="morse-entry" class="r1-note">等待输入</div>${button('braille-add', '确认录入')}</div><div class="surface" data-native-section="seven"><h2>七段数码管</h2><div id="seven-segments" class="r1-segments" role="group" aria-label="数码管段"></div><div id="seven-result" class="r1-note">未点亮</div>${button('seven-add', '追加数字')}</div></div><div class="surface r1-gap" data-native-section="pigpen"><h2>猪圈密码</h2><div id="pigpen-keys" class="r1-pigpen"></div></div><div class="surface r1-gap" data-native-section="symbols-result"><h2>符号识读结果</h2>${field('按线索顺序记录', area('symbols-output', '点击图形或追加识读字符；也可以手动编辑。', 4))}<div class="button-row wrap">${button('symbols-space', '加入空格')}${button('symbols-back', '删除末字')}${button('symbols-copy', '复制结果')}${button('symbols-extract', '送到答案提取')}</div>${status('symbols-status')}</div>`,
  );
  document.querySelector('#panel-symbols .tool-provenance').before(root);
  const panel = document.getElementById('panel-symbols'),
    braille = panel.querySelector(':scope > .surface');
  braille.dataset.nativeSection = 'braille';
  const reference = Card({
      tag: 'div',
      className: 'surface r1-gap',
      attrs: { 'data-native-section': 'symbol-table' },
    }),
    table = document.getElementById('symbol-table');
  reference.append(table.previousElementSibling, table);
  braille.querySelector('.rule')?.remove();
  braille.append(document.getElementById('braille-add'));
  root.before(reference);
  mountBraille(braille, { onInput: append });
  uiRender(
    table,
    Array.from(
      'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
      (letter) =>
        `<div class="symbol-cell"><b>${letter}</b><code>${morseMap.get(letter)}</code><span>${brailleEncode(letter)}</span></div>`,
    ).join(''),
  );
  let transcriptRevision = 0;
  const recording = resultRecording({
    id: 'symbols-result',
    anchor: $('symbols-copy').parentElement,
    panel,
    // The original editable transcript belongs to all symbol entry modes.
    // After the old request is invalidated, publish a new lease for this mode.
    onLeave: (reason) => {
      transcriptRevision++;
      if (reason === 'task-change') publish();
    },
  });
  const publish = () => {
    transcriptRevision++;
    const text = $('symbols-output').value;
    recording.publish(text ? { text, name: '符号识读.txt' } : null);
  };
  $('symbols-output').addEventListener('input', publish);
  let selected = [],
    flag = '',
    morse = '',
    segments = new Set(),
    digit = '';
  const dirs = [
    ['上', 2, 0, -1],
    ['右上', 4, 0.707, -0.707],
    ['右', 8, 1, 0],
    ['右下', 16, 0.707, 0.707],
    ['下', 32, 0, 1],
    ['左下', 64, -0.707, 0.707],
    ['左', 128, -1, 0],
    ['左上', 256, -0.707, -0.707],
  ];
  const flagLetters = Object.entries(SemaphoreEncoding)
    .filter(([key]) => /^Letter[A-Z]$/.test(key))
    .map(([key, bits]) => ({ letter: key.slice(6), bits }));
  const flagMode = Select({
      id: 'semaphore-entry-mode',
      children: [Option('旗语按键', 'keyboard'), Option('方向输入', 'directions')],
    }),
    flagKeys = Box({
      id: 'semaphore-keyboard',
      className: 'symbol-keyboard',
      attrs: { role: 'group', 'aria-label': '旗语字母按键' },
    }),
    flagPad = $('semaphore-pad');
  const flagGraphic = (selection) =>
    '<circle cx="100" cy="100" r="9" fill="currentColor"/>' +
    selection
      .map((n) => {
        const d = dirs.find((x) => x[1] === n),
          x = 100 + d[2] * 74,
          y = 100 + d[3] * 74;
        return `<path d="M100 100 L${x} ${y}" stroke="currentColor" stroke-width="5"/><rect x="${x - 7}" y="${y - 7}" width="14" height="14" fill="#f0a500"/>`;
      })
      .join('');
  for (const { letter, bits } of flagLetters) {
    const selection = dirs.filter(([, bit]) => bits & bit).map(([, bit]) => bit),
      graphic = Box({ tag: 'span' });
    uiRender(
      graphic,
      `<svg viewBox="0 0 200 200" width="40" height="40" aria-hidden="true">${flagGraphic(selection)}</svg>`,
    );
    flagKeys.append(
      Button({
        layout: 'stacked',
        variant: 'choice',
        children: [graphic, Box({ tag: 'small', text: letter })],
        attrs: {
          'data-semaphore-letter': letter,
          'aria-label': `旗语 ${letter}，方向 ${dirs
            .filter(([, bit]) => bits & bit)
            .map(([name]) => name)
            .join('、')}`,
          'aria-pressed': 'false',
        },
        on: {
          click: () => {
            selected = [...selection];
            flagView();
            append(letter);
          },
        },
      }),
    );
  }
  flagPad.before(Field({ label: '录入方式', control: flagMode }), flagKeys);
  const showFlagMode = () => {
    flagKeys.hidden = flagMode.value !== 'keyboard';
    flagPad.hidden = flagMode.value !== 'directions';
    $('semaphore-add').hidden = flagMode.value !== 'directions';
  };
  flagMode.onchange = showFlagMode;
  showFlagMode();
  function append(s) {
    if (!s) return;
    $('symbols-output').value += s;
    publish();
    setStatus('symbols-status', '已追加：' + s);
  }
  function flagView() {
    const bits = selected.reduce((s, n) => s | n, 0);
    flag = flagLetters.find((entry) => entry.bits === bits)?.letter || '';
    $('semaphore-letter').textContent =
      selected.length === 2
        ? flag || '此方向组合不对应英文字母'
        : selected.length
          ? '请选择两个方向'
          : '请选择旗语按键或两个方向';
    $('semaphore-add').disabled = !flag;
    uiRender($('semaphore-preview'), flagGraphic(selected));
    for (const b of flagPad.children) {
      const on = selected.includes(+b.dataset.direction);
      b.classList.toggle('selected', on);
      b.setAttribute('aria-pressed', String(on));
    }
    for (const b of flagKeys.children)
      b.setAttribute('aria-pressed', String(b.dataset.semaphoreLetter === flag));
  }
  for (const [name, bits, x, y] of dirs) {
    const b = uiElement('button');
    b.className = 'secondary-button';
    b.textContent = name;
    b.dataset.direction = bits;
    b.style.gridColumn = x < -0.1 ? '1' : x > 0.1 ? '3' : '2';
    b.style.gridRow = y < -0.1 ? '1' : y > 0.1 ? '3' : '2';
    b.onclick = () => {
      if (selected.includes(bits)) selected = selected.filter((n) => n !== bits);
      else {
        if (selected.length === 2) selected.shift();
        selected.push(bits);
      }
      flagView();
    };
    $('semaphore-pad').append(b);
  }
  $('semaphore-add').onclick = () => {
    if (flagMode.value === 'directions') append(flag);
  };
  const morseLetter = () => [...morseMap].find(([k, v]) => v === morse)?.[0] || '';
  function morseView() {
    $('morse-entry').textContent = morse ? morse + ' → ' + (morseLetter() || '未匹配') : '等待输入';
  }
  $('morse-dot').onclick = () => {
    if (morse.length < 8) morse += '.';
    morseView();
  };
  $('morse-dash').onclick = () => {
    if (morse.length < 8) morse += '-';
    morseView();
  };
  $('morse-back').onclick = () => {
    morse = morse.slice(0, -1);
    morseView();
  };
  $('morse-add').onclick = () => {
    if (morseLetter()) {
      append(morseLetter());
      morse = '';
      morseView();
    } else setStatus('symbols-status', '该点划组合未匹配字符。', true);
  };
  const patterns = [
    'abcdef',
    'bc',
    'abdeg',
    'abcdg',
    'bcfg',
    'acdfg',
    'acdefg',
    'abc',
    'abcdefg',
    'abcdfg',
  ];
  function seven() {
    const pattern = [...segments].sort().join('');
    digit = String(patterns.indexOf(pattern));
    if (digit === '-1') digit = '';
    $('seven-result').textContent = digit || '未匹配数字';
    for (const b of $('seven-segments').children) {
      const on = segments.has(b.dataset.segment);
      b.setAttribute('aria-pressed', String(on));
      b.classList.toggle('selected', on);
    }
  }
  for (const [i, name] of ['上', '右上', '右下', '下', '左下', '左上', '中'].entries()) {
    const b = uiElement('button');
    b.dataset.segment = 'abcdefg'[i];
    b.className = 'seg seg-' + b.dataset.segment;
    b.textContent = name;
    b.setAttribute('aria-label', name + '段');
    b.onclick = () => {
      const s = b.dataset.segment;
      segments.has(s) ? segments.delete(s) : segments.add(s);
      seven();
    };
    $('seven-segments').append(b);
  }
  $('seven-add').onclick = () => append(digit);
  for (let i = 0; i < 26; i++) {
    let path = '',
      dot = false;
    if (i < 18) {
      const k = i % 9,
        row = Math.floor(k / 3),
        col = k % 3;
      dot = i >= 9;
      if (row > 0) path += 'M8 8H42 ';
      if (row < 2) path += 'M8 42H42 ';
      if (col > 0) path += 'M8 8V42 ';
      if (col < 2) path += 'M42 8V42 ';
    } else {
      const k = (i - 18) % 4;
      dot = i >= 22;
      path = ['M8 8L25 25L42 8', 'M8 8L25 25L8 42', 'M42 8L25 25L42 42', 'M8 42L25 25L42 42'][k];
    }
    const letter = String.fromCharCode(65 + i),
      b = uiElement('button');
    b.className = 'secondary-button';
    b.setAttribute('aria-label', '猪圈图形 ' + letter);
    uiRender(
      b,
      `<svg viewBox="0 0 50 50" aria-hidden="true"><path d="${path}" stroke="currentColor" stroke-width="3" fill="none"/>${dot ? `<circle cx="${i >= 18 ? [25, 14, 36, 25][(i - 18) % 4] : 25}" cy="${i >= 18 ? [14, 25, 25, 36][(i - 18) % 4] : 25}" r="3" fill="currentColor"/>` : ''}</svg><small>${letter}</small>`,
    );
    b.onclick = () => append(letter);
    $('pigpen-keys').append(b);
  }
  $('symbols-space').onclick = () => append(' ');
  $('symbols-back').onclick = () => {
    $('symbols-output').value = [...$('symbols-output').value].slice(0, -1).join('');
    publish();
  };
  action('symbols-copy', 'symbols-status', async () => {
    const version = transcriptRevision;
    const current = () => version === transcriptRevision && recording.visible();
    if ((await copy($('symbols-output').value, current)) && current())
      setStatus('symbols-status', '结果已复制。');
  });
  $('symbols-extract').onclick = () =>
    sendTo('extract-input', $('symbols-output').value, 'extract');
  flagView();
  seven();
}
