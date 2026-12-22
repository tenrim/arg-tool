import { requireCodec } from './bits.js';
import { fluteArrows as arrows, fluteDirections } from './symbol-sets.js';
const notes = 'C C# D D# E F F# G G# A A# B'.split(' ');
export function noteName(n) {
  return notes[n % 12] + (Math.floor(n / 12) - 1);
}
export function midiNote(text) {
  const m = /^([A-G])([#b]?)(-?\d)$/i.exec(text.replaceAll('♯', '#').replaceAll('♭', 'b'));
  requireCodec(m, '音名需要带八度，例如 C4、F#4、Bb4。未识别「' + text.slice(0, 12) + '」。');
  const n =
    (Number(m[3]) + 1) * 12 +
    notes.indexOf(m[1].toUpperCase()) +
    (m[2] === '#' ? 1 : m[2] ? -1 : 0);
  requireCodec(n >= 0 && n <= 127, '音高已超出 MIDI 0～127 范围。');
  return n;
}
export { arrows };
export const scale = [0, 2, 4, 5, 7, 9, 11, 12];
export function fluteRoot({ octave = 4, lower = false, sharp = false } = {}) {
  const root = (Number(octave) + 1) * 12 + 9 + (sharp ? 1 : 0) - (lower ? 12 : 0);
  requireCodec(Number.isInteger(root) && root > 0 && root <= 115, '当前八度超出播放范围。');
  return root;
}
export function flute(input, decode, options = {}) {
  const root = fluteRoot(options);
  const pitches = scale.map((x) => x + root);
  const s = fluteDirections(input.trim());
  const degrees = [];
  for (const token of s.split(/[\s,，]+/u)) {
    if (decode && /^[A-G][#b♯♭]?-?\d$/i.test(token)) {
      const degree = pitches.indexOf(midiNote(token)) + 1;
      requireCodec(degree, token + ' 不在当前八音中，请核对八度、升半音和降八度选项。');
      degrees.push(String(degree));
      continue;
    }
    for (const ch of token) {
      const index = arrows.indexOf(ch);
      requireCodec(
        index >= 0 || /^[1-8-]$/.test(ch),
        '请输入 1～8、八方向箭头或方向缩写（如 DR）、休止符 - 或带八度的音名。',
      );
      degrees.push(index >= 0 ? String(index + 1) : ch);
    }
  }
  requireCodec(degrees.length > 0 && degrees.length <= 4096, '每次输入 1～4096 个音。');
  const midi = degrees.map((d) => (d === '-' ? -1 : pitches[+d - 1]));
  const symbols = degrees.map((d) => (d === '-' ? '-' : arrows[+d - 1]));
  const lines = [
    degrees.join(' '),
    symbols.join(' '),
    midi.map((n) => (n < 0 ? '-' : noteName(n))).join(' '),
  ];
  const rows = [];
  for (let i = 0; i < symbols.length; i += 16) rows.push(symbols.slice(i, i + 16));
  return {
    text: decode ? lines[0] : options.fluteOutput === 'notes' ? lines[2] : lines[1],
    midi,
    diagram: { kind: 'arrows', rows },
    details: '音级\n' + lines[0] + '\n方向\n' + lines[1] + '\n音名\n' + lines[2],
    note:
      '1 从右开始顺时针，8 为右上。播放基准 ' +
      noteName(root) +
      '，对应 ' +
      lines[2].slice(0, 120) +
      (lines[2].length > 120 ? '…' : ''),
  };
}
