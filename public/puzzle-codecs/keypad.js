import { Box, Button, Toolbar, element, Status, updateStatus } from '../ui/index.js';
import { glyphTable, editGlyph } from './glyphs.js';
import { vowels, consonants, trunicCode, trunic } from './trunic.js';
import { drawing } from './drawing.js';
import { fluteRoot, scale, arrows, noteName } from './music.js';
import { eyeDirection } from './eyes.js';
const key = (text, click, attrs = {}) => Button({ text, attrs, variant: 'choice', on: { click } });
function icon(data) {
  return element('img', {
    attrs: {
      src: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(drawing(data).preview),
      alt: '',
    },
  });
}
function tile(label, data, click) {
  return Button({
    variant: 'choice',
    layout: 'stacked',
    attrs: { 'aria-label': label, 'data-puzzle-key': label },
    on: { click },
    children: [icon(data), Box({ tag: 'small', text: label })],
  });
}
const keys = (children) => Box({ className: 'codec-keys', children });
function chart({ id, append, change, values, decode, read, protect }) {
  const { cells, w, h, kind } = glyphTable(id, values);
  const spaced = kind === 'moves' || values.fezSet === 'numbers';
  function push(k) {
    if (decode) protect(() => change(editGlyph(id, read(), k, values)));
    else if (k === null)
      change(
        spaced
          ? read()
              .trimEnd()
              .replace(/\s*\S+$/u, '')
          : Array.from(read()).slice(0, -1).join(''),
      );
    else append(k, spaced ? ' ' : '');
  }
  const tools = Toolbar({
    children: [!spaced && key('空格', () => push(' ')), key('撤回末格', () => push(null))].filter(
      Boolean,
    ),
  });
  const buttons = cells.map(({ key: k, mask, label }) =>
    tile(label, { kind: 'matrix', rows: [['a']], w, h, patterns: { a: mask } }, () => push(k)),
  );
  return Box({ children: [tools, keys(buttons)] });
}
const vowelHints = 'eye day a hot cat boy book blue now air ear tour sit car bed bird see go'.split(
  ' ',
);
const soundHints =
  'we judge pen leaf red chin ten yes thin fin sun bat key vine moon dog net vision game hat zoo this she sing'.split(
    ' ',
  );
function ipa({ append }) {
  const picker = (list, hints) =>
    keys(
      list.map(([s, c], i) =>
        tile(
          s + ' · ' + hints[i],
          {
            kind: 'trunic',
            rows: [[trunicCode(list === vowels ? 0 : c, list === vowels ? c : 0)]],
          },
          () => append(s),
        ),
      ),
    );
  return Box({
    children: [
      Toolbar({
        children: [
          key('分隔符文', () => append(' ')),
          key('分词 /', () => append(' / ')),
          key('指定两音 +', () => append('+')),
        ],
      }),
      element('h3', { text: '元音 · 外框' }),
      picker(vowels, vowelHints),
      element('h3', { text: '辅音 · 内线' }),
      picker(consonants, soundHints),
    ],
  });
}
function strokePad({ append }) {
  let c = 0,
    v = 0,
    flip = false,
    code = '';
  const canvas = Box(),
    status = Status(),
    buttons = [];
  const submit = Button({
    text: '录入符文',
    variant: 'primary',
    on: {
      click: () => {
        append(code, ' ');
        clear();
      },
    },
  });
  function render() {
    code = trunicCode(c, v, flip);
    canvas.replaceChildren(icon({ kind: 'trunic', rows: [[code]] }));
    buttons.forEach(([b, active]) => b.setAttribute('aria-pressed', String(!!active())));
    submit.disabled = true;
    if (!c && !v) {
      updateStatus(status, '依照原图选取笔画。横线始终保留。');
      return;
    }
    try {
      const result = trunic('trunic', code, true);
      updateStatus(status, code + ' · ' + result.text);
      submit.disabled = false;
    } catch {
      updateStatus(status, code + ' · 尚未对应已知音素');
    }
  }
  function clear() {
    c = v = 0;
    flip = false;
    render();
  }
  function toggle(label, mask, active, action) {
    const b = tile(label, { kind: 'trunic', rows: [[mask]] }, () => {
      action();
      render();
    });
    buttons.push([b, active]);
    return b;
  }
  const vKeys = ['右上', '左上', '左边', '左下', '右下'].map((label, i) =>
    toggle(
      label,
      trunicCode(0, 1 << i),
      () => v & (1 << i),
      () => {
        v ^= 1 << i;
      },
    ),
  );
  const cKeys = ['右上内', '中上', '左上内', '左下内', '中下', '右下内'].map((label, i) =>
    toggle(
      label,
      trunicCode(1 << i, 0),
      () => c & (1 << i),
      () => {
        c ^= 1 << i;
      },
    ),
  );
  cKeys.push(
    toggle(
      '底圈',
      trunicCode(0, 0, true),
      () => flip,
      () => {
        flip = !flip;
      },
    ),
  );
  render();
  return Box({
    children: [
      Toolbar({
        children: [
          canvas,
          status,
          submit,
          key('重置笔画', clear),
          key('分词 /', () => append('/', ' ')),
        ],
      }),
      keys([...vKeys, ...cKeys]),
    ],
  });
}
function toNotes({ append, values, decode, read }) {
  const root = fluteRoot(values);
  const options = [5, 6, 7, 4, -1, 0, 3, 2, 1];
  const compass = Box({
    className: 'codec-compass',
    children: options.map((n) =>
      n < 0
        ? key('休止', () => append('-', ' '))
        : key(
            arrows[n] + ' ' + (n + 1) + ' · ' + noteName(root + scale[n]),
            () =>
              append(
                decode
                  ? /[a-g]/i.test(read())
                    ? noteName(root + scale[n])
                    : arrows[n]
                  : String(n + 1),
                ' ',
              ),
            { 'data-puzzle-key': arrows[n] },
          ),
    ),
  });
  return compass;
}
export function keypad(ctx) {
  const { id, decode, values, append } = ctx;
  if (id === 'noita-eyes') {
    if (!decode || values.eyeFormat === 'cards') return;
    return Toolbar({
      children: [
        ...eyeDirection.map((c, i) =>
          tile(c + ' ' + i, { kind: 'eyes', rows: [[i]] }, () => append(String(i))),
        ),
        key('下一行', () => append('\n')),
      ],
    });
  }
  if (id === 'dni')
    return keys(
      [...Array.from({ length: 25 }, (_, i) => i), 'X'].map((n) =>
        tile(n === 'X' ? 'X · 25' : String(n), { kind: 'dni', rows: [[n]] }, () => ctx.addDigit(n)),
      ),
    );
  if (id === 'animal-flute') return toNotes(ctx);
  if (id === 'trunic') return decode ? strokePad(ctx) : ipa(ctx);
  if (id === 'tuneic')
    return decode
      ? Toolbar({
          children: [
            ...['1', '2', '3', '5', '6', '8', "2'", "3'", "5'", "6'", "8'", '|', '/'].map((n) =>
              key(n, () => append(n, ' ')),
            ),
          ],
        })
      : ipa(ctx);
  return chart(ctx);
}
