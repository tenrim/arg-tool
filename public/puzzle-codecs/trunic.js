import { requireCodec } from './bits.js';
import { noteName, midiNote } from './music.js';

// Stroke and pitch masks derived from KonoTyran's translator (MIT).
// /ʒ/ follows Bunkle's 2025 chart (1,3,6,8), not the earlier guessed 1,5,6,8.
export const vowels = [
  ['aɪ', 1, 6],
  ['eɪ', 2, 21],
  ['ə', 3, 9],
  ['ɒ', 6, 22],
  ['æ', 7, 24],
  ['ɔɪ', 8, 17],
  ['ʊ', 12, 3],
  ['uː', 15, 25],
  ['aʊ', 16, 5],
  ['eəɹ', 20, 28],
  ['ɪəɹ', 22, 20],
  ['ʊəɹ', 23, 7],
  ['ɪ', 24, 18],
  ['ɑɹ', 27, 10],
  ['ɛ', 28, 12],
  ['ɜːɹ', 29, 14],
  ['iː', 30, 11],
  ['oʊ', 31, 13],
];
export const consonants = [
  ['w', 5, 41],
  ['dʒ', 10, 15],
  ['p', 17, 49],
  ['l', 18, 25],
  ['ɹ', 19, 37],
  ['tʃ', 20, 39],
  ['t', 21, 21],
  ['j', 22, 23],
  ['θ', 23, 5],
  ['f', 25, 17],
  ['s', 27, 3],
  ['b', 34, 33],
  ['k', 35, 13],
  ['v', 38, 51],
  ['m', 40, 9],
  ['d', 42, 11],
  ['n', 44, 19],
  ['ʒ', 47, 53],
  ['ɡ', 49, 45],
  ['h', 50, 27],
  ['z', 54, 29],
  ['ð', 58, 43],
  ['ʃ', 61, 35],
  ['ŋ', 63, 7],
];
const aliases = {
  ʌ: 'ə',
  u: 'uː',
  i: 'iː',
  ɔ: 'ɒ',
  ɑ: 'ɒ',
  ɑː: 'ɑɹ',
  ɑːɹ: 'ɑɹ',
  ɔɹ: 'ʊəɹ',
  ɔːɹ: 'ʊəɹ',
  ɜː: 'ɜːɹ',
  əɹ: 'ɜːɹ',
  ɚ: 'ɜːɹ',
  ɝ: 'ɜːɹ',
  ɪɹ: 'ɪəɹ',
  iɹ: 'ɪəɹ',
  ɛɹ: 'eəɹ',
  oɪ: 'ɔɪ',
  əʊ: 'oʊ',
  e: 'ɛ',
};
const phonemes = new Map([...vowels, ...consonants].map((p) => [p[0], p]));
for (const [from, to] of Object.entries(aliases)) phonemes.set(from, phonemes.get(to));
const spellings = [...phonemes.keys()].sort((a, b) => b.length - a.length);
const neutralC = ['', 0, 1],
  neutralV = ['', 0, 0];
export function trunicCode(c, v, flip) {
  return (
    '⟦' +
    c.toString(2).padStart(6, '0') +
    '.' +
    v.toString(2).padStart(5, '0') +
    (flip ? '°' : '') +
    '⟧'
  );
}
function rune(c = neutralC, v = neutralV, flip = false) {
  requireCodec(c && v && (c[1] || v[1]), '未找到这组符文对应的音素。');
  const joined = flip ? v[0] + c[0] : c[0] + v[0];
  // Distinguish a combined r-coloured vowel from two separate signs, e.g. ɪ+ɹ.
  const ipa =
    c[1] && v[1] && phonemes.has(joined) ? (flip ? v[0] + '+' + c[0] : c[0] + '+' + v[0]) : joined;
  return {
    c: c[1],
    v: v[1],
    mask: c[2] + 64 * v[2],
    flip,
    ipa,
    code: trunicCode(c[1], v[1], flip),
  };
}
export function parsePhonemes(input) {
  const output = [];
  const normalized = input
    .trim()
    .replace(/[:]/g, 'ː')
    .replace(/[ʳr]/g, 'ɹ')
    .replaceAll('g', 'ɡ')
    .replace(/[ˈˌ͡]/gu, '');
  for (const token of normalized.replaceAll('/', ' / ').split(/[\s|·]+/u)) {
    if (token === '/') {
      output.push(null);
      continue;
    }
    if (token.includes('+')) {
      const pair = token.split('+').map((part) => phonemes.get(part));
      requireCodec(
        pair.length === 2 &&
          pair.every(Boolean) &&
          vowels.includes(pair[0]) !== vowels.includes(pair[1]),
        '加号只能连接一个元音和一个辅音。',
      );
      output.push(vowels.includes(pair[0]) ? rune(pair[1], pair[0], true) : rune(pair[0], pair[1]));
      continue;
    }
    let current;
    for (let offset = 0; offset < token.length;) {
      const sym = spellings.find((a) => token.startsWith(a, offset));
      requireCodec(
        sym,
        '无法识别音素「' + token.slice(offset, offset + 4) + '」。请使用音标或点选下方的音素。',
      );
      const item = phonemes.get(sym),
        isV = vowels.includes(item);
      if (current && isV !== current.isV) {
        output.push(isV ? rune(current.item, item) : rune(item, current.item, true));
        current = null;
      } else {
        if (current) output.push(current.isV ? rune(undefined, current.item) : rune(current.item));
        current = { item, isV };
      }
      offset += sym.length;
    }
    if (current) output.push(current.isV ? rune(undefined, current.item) : rune(current.item));
  }
  return output;
}
function fromMasks(c, v, flip, index) {
  const consonant = [neutralC, ...consonants].find((x) => x[index] === c);
  const vowel = [neutralV, ...vowels].find((x) => x[index] === v);
  requireCodec(consonant && vowel, '笔画组合或琶音不在已知音素表中，请核对次序。');
  return rune(consonant, vowel, flip);
}
function parseRunes(text) {
  return text
    .trim()
    .replaceAll('/', ' / ')
    .replaceAll('⟧⟦', '⟧ ⟦')
    .split(/\s+/u)
    .filter(Boolean)
    .map((t) => {
      if (t === '/') return null;
      const m = /^⟦([01]{6})\.([01]{5})(°?)⟧$/u.exec(t);
      requireCodec(m, '请点选笔画或输入 ⟦六位辅音.五位元音⟧，底圈用 ° 表示。');
      return fromMasks(Number.parseInt(m[1], 2), Number.parseInt(m[2], 2), !!m[3], 1);
    });
}
const offsets = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
const degree = ['1', '2', '3', '5', '6', '8', "2'", "3'", "5'", "6'", "8'"];
function parseTunes(text, allowFlat) {
  const blocks = text
    .trim()
    .replace(/[‘’′＇]/gu, "'")
    .replaceAll('/', '|/|')
    .split(/[|;\n；]+/u)
    .map((s) => s.trim())
    .filter(Boolean);
  return blocks.map((part, i) => {
    if (part === '/') return null;
    const codes = part.split(/[\s,，]+/u);
    const values = codes.map((c) =>
      degree.includes(c) ? offsets[degree.indexOf(c)] : midiNote(c),
    );
    const flip = values[0] > values.at(-1);
    if (flip) values.reverse();
    let before = -1,
      mask = 0;
    for (const value of values) {
      const delta = value - values[0];
      let index = offsets.indexOf(delta);
      if (index < 0 && allowFlat && (delta + 1) % 12 !== 0) index = offsets.indexOf(delta + 1);
      requireCodec(index > before, '第 ' + (i + 1) + ' 组应为单调的五声音阶琶音，组间用 | 隔开。');
      before = index;
      mask |= 1 << index;
    }
    return fromMasks(mask & 63, mask >> 6, flip, 2);
  });
}
export function trunic(id, input, decode, options = {}) {
  const sound = id === 'tuneic';
  const signs = decode
    ? sound
      ? parseTunes(input, options.flat !== false)
      : parseRunes(input)
    : parsePhonemes(input);
  // Slashes separate words. An IPA transcription may also put a pair around
  // the whole expression, which creates no additional word or rest.
  const list = signs.slice(signs.findIndex(Boolean), signs.findLastIndex(Boolean) + 1);
  requireCodec(list.length && list.length <= 1024, '一次可录入 1～1024 枚符文。');
  const root = midiNote(options.root || 'C4');
  requireCodec(root <= 103, '起音上方需要留出两个八度。');
  const midi = [],
    names = [],
    grades = [],
    phonetic = [],
    codes = [],
    rows = [];
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (i % 16 === 0) rows.push([]);
    rows.at(-1).push(item ? item.code : ' ');
    if (!item) {
      for (const out of [names, grades, phonetic, codes]) out.push('/');
      midi.push(-1);
      continue;
    }
    const indices = offsets.map((_, j) => j).filter((j) => item.mask & (1 << j));
    if (item.flip) indices.reverse();
    const tune = indices.map((j) => offsets[j] + root);
    midi.push(...tune, -1);
    names.push(tune.map(noteName).join(' '));
    grades.push(indices.map((j) => degree[j]).join(' '));
    phonetic.push(item.ipa);
    codes.push(item.code);
  }
  const ipa = phonetic.join(' '),
    bits = codes.join(' '),
    notes = names.join(' | '),
    degrees = grades.join(' | ');
  const text = decode ? ipa : sound ? (options.musicOutput === 'degree' ? degrees : notes) : bits;
  return {
    text,
    midi,
    diagram: { kind: 'trunic', rows },
    note:
      '音素 ' +
      ipa.slice(0, 100) +
      (ipa.length > 100 ? '…' : '') +
      ' · 外框表示元音，内线表示辅音，底圈调换顺序。试听以 ' +
      noteName(root) +
      ' 为基准。',
    details:
      '音标\n' + ipa + '\n\n笔画\n' + bits + '\n\n音名\n' + notes + '\n\n相对音级\n' + degrees,
  };
}
