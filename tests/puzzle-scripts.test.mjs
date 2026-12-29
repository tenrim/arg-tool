import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { eyeSamples } from '../public/puzzle-codecs/tables/eyes.js';
import { noitaEyes, splitEyes, eyeDirection, eyeRows } from '../public/puzzle-codecs/eyes.js';
import { convertPuzzle } from '../public/puzzle-codecs/engine.js';
import { detectCodecs } from '../public/puzzle-codecs/recognition.js';
import { readEyeGrid } from '../public/puzzle-codecs/eye-image.js';
import {
  glyphCodec,
  glyphTable,
  editGlyph,
  undoGlyphInput,
} from '../public/puzzle-codecs/glyphs.js';
import { vowels, consonants, trunic, trunicCode } from '../public/puzzle-codecs/trunic.js';
import { dni, dniInputDigit } from '../public/puzzle-codecs/dni.js';
import { flute } from '../public/puzzle-codecs/music.js';
import { melodyBytes } from '../public/puzzle-codecs/playback.js';
import { drawing } from '../public/puzzle-codecs/drawing.js';
import { CODEC_TASKS } from '../public/puzzle-codecs/catalog.js';

// Independently transcribed answers from Amon0x/noita-eyes (including the
// trailing space in W2). Pin digests here, keeping spoilers out of the UI.
const published = {
  E1: 'f106d314e08f3c79433b40e94f7c1884c85b7a4b520db9e5a800233105b2bfdf',
  W1: 'feff5b91ad46e299f3720f12d9687c741e1ed66a4a40d20415f750c5e02e1cd3',
  E2: '3f62353e7b83b936ef26ab92c413aeabac3e68fd9683f560d83373e8cccd9a70',
  W2: 'd392a009da042a1c136092e20a488782ee63384c704cb13ca5ee458440b3aead',
  E3: '7dd4160a7e265d0d3fdae158b67f284c81ad6b331eeb3330d4754fc300f2256c',
  W3: '3ffa4c3d68d84106669e5c01365f5a6cf9f707ab4b3a94ed31b5ab87fc9a0491',
  E4: '8f46100dfb2b27feda3845a106c2534d440d4f9348671c138f66cfc675c2b96c',
  W4: '5aca4384bb57415f632a58269d03f5a46665737dd886e17a6447cbba1d991c60',
  E5: '7a5069b528fffb0a3e6071b752f76ab10d936d4d45a00647ca8ab2c9cc80836a',
};

test('九段眼睛的实际逐行数组、公开结果与重新排版，保留第 4 段末尾空格', () => {
  assert.deepEqual(Object.keys(eyeSamples), Object.keys(published));
  let rows = 0,
    count = 0;
  for (const [name, s] of Object.entries(eyeSamples)) {
    const { text, diagram, details } = noitaEyes(s, true, {});
    assert.equal(createHash('sha256').update(text).digest('hex'), published[name], name);
    assert.equal(noitaEyes(text, false, {}).text, s);
    assert.equal(text.endsWith(' '), name === 'W2');
    assert.equal(diagram.rows.join('\n'), s);
    assert.match(details, /三位/);
    rows += diagram.rows.length;
    count += text.length;
    const directions = s.replace(/\d/g, (n) => eyeDirection[n]);
    assert.equal(noitaEyes(directions, true, {}).text, text);
    const opts = { rowLength: 7, eyeFormat: 'cards' };
    const cards = noitaEyes(text, false, opts).text;
    assert.equal(noitaEyes(cards, true, opts).text, text);
    assert.equal(cards, splitEyes(s).cards.join(' '));
    assert.equal(noitaEyes(noitaEyes(text, false, { rowLength: 7 }).text, true, {}).text, text);
  }
  assert.equal(rows, 86);
  assert.equal(count, 1036);
  assert.throws(() => splitEyes('104\n10'));
  assert.throws(() => splitEyes('444\n444'));
  assert.throws(() => noitaEyes('汉字', false, {}));
  assert.throws(() => noitaEyes('83', true, { eyeFormat: 'cards' }));
});

test('游戏像素阵列：偏移半格、四边裁切、暗底亮底和未知像素', () => {
  for (const light of [true, false]) {
    const width = 67,
      height = 17,
      data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < data.length; i += 4)
      data.set(light ? [0, 0, 0, 255] : [255, 255, 255, 255], i);
    const rows = ['01234', '4321?'];
    for (const [j, row] of rows.entries())
      for (const [i, digit] of Array.from(row).entries()) {
        if (digit === '?') continue;
        const [dx, dy] = [
          [0, 0],
          [0, -1],
          [1, 0],
          [0, 1],
          [-1, 0],
        ][digit];
        for (const [a, b] of [
          [0, 0],
          [0, -1],
          [1, 0],
          [0, 1],
          [-1, 0],
        ]) {
          const x = 6 + i * 12 + j * 6 + dx + a,
            y = 5 + j * 6 + dy + b;
          data.set(light ? [255, 255, 255, 255] : [0, 0, 0, 255], 4 * (y * width + x));
        }
      }
    const opts = { layout: 'game', lengths: [5, 5], left: 1, top: 2, right: 1, bottom: 2, light };
    assert.deepEqual(readEyeGrid({ data, width, height }, opts), { rows, unsure: 1 });
    assert.throws(() => readEyeGrid({ data, width, height }, { ...opts, left: 30 }));
  }
});

test('眼睛自动定位只用外框，分开上下阵列，兼容整数倍、两种行距和短末行', () => {
  for (const scale of [1, 3])
    for (const light of [true, false]) {
      const width = 98 * scale,
        height = 61 * scale,
        data = new Uint8ClampedArray(width * height * 4);
      const image = { width, height, data };
      const dot = (x, y) => {
        for (let i = x * scale; i < (x + 1) * scale; i++)
          for (let j = y * scale; j < (y + 1) * scale; j++)
            data.set(light ? [255, 255, 255, 255] : [0, 0, 0, 255], (j * width + i) * 4);
      };
      const options = { layout: 'auto', light };
      assert.throws(() => readEyeGrid(image, options), /未定位/);
      const offsets = [
        [0, 0],
        [0, -1],
        [1, 0],
        [0, 1],
        [-1, 0],
      ];
      const template = [
        [4, 5, 6],
        [2, 3, 7, 8],
        [1, 9],
        [0, 10],
        [1, 9],
        [2, 3, 7, 8],
        [4, 5, 6],
      ];
      const arrays = [
        ['20341', '03410', '43', '1'],
        ['023', '1?4'],
      ];
      for (const [k, rows] of arrays.entries())
        for (const [j, row] of rows.entries()) {
          for (const [i, digit] of Array.from(row).entries()) {
            const x = 5 + 12 * i + (j % 2) * 6,
              y = (k ? 41 : 4) + j * (k ? 6 : 7);
            template.forEach((r, h) => r.forEach((w) => dot(x + w, y + h)));
            if (digit === '?') continue;
            const [dx, dy] = offsets[+digit];
            for (const [a, b] of offsets) dot(x + 5 + dx + a, y + 3 + dy + b);
          }
        }
      for (const strip of [1, 2]) {
        assert.deepEqual(readEyeGrid(image, { ...options, strip }), {
          rows: arrays[strip - 1],
          unsure: strip - 1,
          count: 2,
          strip,
        });
      }
      assert.throws(() => readEyeGrid(image, { ...options, strip: 3 }), /序号/);
    }
});

test('Noita 全符文、银河字母的点阵、近似字形及私用区均可双向输入', () => {
  for (const [id, modes] of [
    ['noita-runes', ['matrix']],
    ['galactic', ['matrix', 'pua', 'similar']],
  ]) {
    const { cells } = glyphTable(id);
    assert.equal(cells.length, id === 'noita-runes' ? 59 : 26);
    assert.equal(new Set(cells.map((c) => c.mask)).size, cells.length);
    const chars = cells.map((c) => c.key).join('') + ' ABC ';
    for (const sgaStyle of modes) {
      const options = { sgaStyle, wrap: 6 };
      const a = glyphCodec(id, chars, false, options);
      const b = glyphCodec(id, a.text, true, options);
      assert.equal(b.text, chars);
      const { preview, svg } = drawing(a.diagram);
      assert.match(svg, /viewBox/);
      const white = '<rect width="100%" height="100%" fill="#ffffff"/>';
      assert.ok(svg.includes(white));
      assert.equal(preview, svg.replace(white, ''));
      assert.doesNotMatch(preview, /<rect width="100%"/);
      assert.equal(editGlyph(id, editGlyph(id, '', 'A', options), null, options), '');
    }
  }
  assert.equal(
    glyphCodec('galactic', 'ABC', false, { sgaStyle: 'pua' }).text,
    '\ueb40\ueb41\ueb42',
  );
  assert.throws(() => glyphCodec('noita-runes', '字', false));
});

test('银河字母近似与私用区转写接受 Windows 和旧 Mac 的换行', () => {
  for (const sgaStyle of ['pua', 'similar']) {
    const options = { sgaStyle };
    const coded = glyphCodec('galactic', 'AB CD', false, options).text;
    for (const line of ['\n', '\r\n', '\r'])
      assert.equal(glyphCodec('galactic', coded.replace(' ', line), true, options).text, 'AB CD');
  }
});
test('游戏文字文件按 CR、LF、CRLF 及混合换行读出同一组点阵或眼睛', async () => {
  for (const [id, text, settings] of [
    ['noita-runes', 'AB CDEF'],
    ['galactic', 'AB CDEF'],
    ['fez', 'AB CDEF'],
    ['fez', '1 2 3 10', { fezSet: 'numbers' }],
    ['fez', '↑ RT ↓ A', { fezSet: 'moves' }],
    ['noita-eyes', 'AB CDEF '],
  ]) {
    const options = { wrap: 3, rowLength: 3, ...settings };
    const encoded = await convertPuzzle({ id, text, options });
    for (const separators of [['\r'], ['\n'], ['\r\n'], ['\r', '\r\n', '\n']]) {
      let i = 0;
      const raw = encoded.text.replaceAll('\n', () => separators[i++ % separators.length]);
      if (id === 'noita-eyes') assert.deepEqual(eyeRows(raw), encoded.diagram.rows);
      assert.ok(detectCodecs(raw).has(id), id);
      const file = new File([raw], '图案.txt', { type: 'text/plain' });
      const decoded = await convertPuzzle({ id, file, decode: true, options });
      assert.equal(decoded.text, text, id);
    }
  }
});

test('FEZ 的右起竖排、末列占位、共享字形、异体数字和方块旋转', () => {
  const run = (s, options = {}) => glyphCodec('fez', s, false, options);
  const back = (s, options = {}) => glyphCodec('fez', run(s, options).text, true, options).text;
  assert.deepEqual(run('ABCDE', { wrap: 3 }).diagram.rows, [
    ['D', 'A'],
    ['E', 'B'],
    ['', 'C'],
  ]);
  assert.equal(back('QUIZ'), '[K/Q][U/V]IZ');
  assert.equal(back('[k/q][u/v]iz'), '[K/Q][U/V]IZ');
  for (const s of ['UP down LEFT Right JUMP LT RT', '上下左右 跳跃 LT RT'])
    assert.equal(back(s, { fezSet: 'moves' }), '↑ ↓ ← → A LT RT');
  assert.equal(back('KV', { ambiguity: 'first' }), 'KU');
  assert.equal(
    back('ABCDEFGHIJ KLMNOPQRS TUVWXYZ', { wrap: 4, reading: 'row' }),
    'ABCDEFGHIJ [K/Q]LMNOP[K/Q]RS T[U/V][U/V]WXYZ',
  );
  const numbers = '0 1 2 3 4 5 6 7 8 9 10';
  for (const numberStyle of ['first', 'second'])
    assert.equal(back(numbers, { fezSet: 'numbers', numberStyle }), numbers);
  assert.notEqual(
    run('3', { fezSet: 'numbers' }).text,
    run('3', { fezSet: 'numbers', numberStyle: 'second' }).text,
  );
  for (const moveOrientation of ['straight', 'wall'])
    assert.equal(back('↑ ↓ ← → A LT RT', { fezSet: 'moves', moveOrientation }), '↑ ↓ ← → A LT RT');
  assert.throws(() => run('11', { fezSet: 'numbers' }));
});

test('FEZ 撤回和编码按相同的原文符号分格，保留前文分隔符、字形和换行', () => {
  for (const [fezSet, source, expected] of [
    ['moves', '↑→↓', '↑→'],
    ['moves', '上右下', '上右'],
    ['moves', '左跳跃', '左'],
    ['moves', 'LT，RT，A', 'LT，RT'],
    ['moves', 'UP down LEFT  ', 'UP down'],
    ['numbers', '0,10,3', '0,10'],
    ['numbers', '３，10', '３'],
    ['letters', '[K/Q][u/v]', '[K/Q]'],
    ['letters', 'A  ', 'A '],
    ['letters', 'AB\r\n', 'AB'],
  ]) {
    const opts = { fezSet };
    const rest = undoGlyphInput('fez', source, opts);
    assert.equal(rest, expected);
    const tiles = (s) => glyphCodec('fez', s, false, opts).diagram.rows.flat().filter(Boolean);
    assert.equal(tiles(rest).length, tiles(source).length - 1);
  }
});

test('FEZ 仅允许最左列底部连续补空，转换和编辑都拒绝缺格', () => {
  const opts = { fezSet: 'moves', reading: 'columns', wrap: 3 };
  const row = (mask) =>
    ['110', '110', '000']
      .map((bits) =>
        Array.from(mask, (k) => (k === '-' ? '---' : k === ' ' ? '000' : bits)).join(' '),
      )
      .join('\n');
  const read = (s) => glyphCodec('fez', s, true, opts);
  for (const rows of [
    ['A-A'],
    ['AA', 'A-'],
    ['-A', 'AA'],
    ['AA', '-A', 'AA'],
    ['AA', '--'],
    ['AAA', 'A'],
  ]) {
    const input = rows.map(row).join('\n\n');
    assert.throws(() => read(input), /列.*格.*底部/);
    assert.throws(() => editGlyph('fez', input, 'A', opts), /列.*格.*底部/);
    assert.throws(() => editGlyph('fez', input, null, opts), /列.*格.*底部/);
  }
  for (const last of ['-A', 'A']) {
    const input = [row('AA'), row(last), row(last)].join('\n');
    assert.equal(read(input).text, 'A A A A');
    assert.equal(read(editGlyph('fez', input, 'A', opts)).text, 'A A A A A');
  }
  assert.equal(read(row('A A')).text, 'A   A');
  assert.throws(() => glyphCodec('fez', row('A-A'), true, { ...opts, reading: 'row' }), /竖排末列/);
});

test('Trunic 和 Tuneic 共用 18 元音、24 辅音，全部 864 对顺逆组合往返', () => {
  assert.equal(vowels.length, 18);
  assert.equal(consonants.length, 24);
  for (const c of consonants)
    for (const v of vowels)
      for (const d of [true, false]) {
        const stroke = trunicCode(c[1], v[1], d);
        const ipa = trunic('trunic', stroke, true).text;
        assert.equal(trunic('trunic', ipa, false).text, stroke, ipa);
        const tune = trunic('tuneic', ipa, false, { root: 'D4' }).text;
        assert.equal(trunic('tuneic', tune, true).text, ipa, tune);
      }
  for (const [symbol] of [...vowels, ...consonants]) {
    for (const id of ['trunic', 'tuneic']) {
      const out = trunic(id, symbol, false, { musicOutput: 'degree' });
      assert.equal(trunic(id, out.text, true).text, symbol);
    }
  }
  const score = trunic('tuneic', 'mɪst', false);
  assert.equal(score.text, 'C4 G4 E5 C6 | C4 D4 | C4 E4 A4');
  assert.equal(trunic('tuneic', 'ʒ', false, { musicOutput: 'degree' }).text, '1 3 6 8');
  for (const ipa of ['ɑɹ', 'ɑː', 'ɑːɹ', 'ɑr']) {
    assert.equal(trunic('trunic', ipa, false).text, '⟦000000.11011⟧');
    assert.equal(trunic('tuneic', ipa, false, { musicOutput: 'degree' }).text, "1 3' 6'");
  }
  assert.equal(trunic('trunic', '⟦000000.11011⟧', true).text, 'ɑɹ');
  for (const [source, normalized] of [
    ['/s/', 's'],
    ['/s / t/', 's / t'],
    ['s / t', 's / t'],
  ]) {
    const coded = trunic('trunic', source, false).text;
    assert.equal(trunic('trunic', coded, true).text, normalized);
    assert.equal(trunic('trunic', '/ ' + coded + ' /', true).text, normalized);
  }
  assert.throws(() => trunic('trunic', '///', false), /一次可录入/);
  assert.equal(trunic('tuneic', '1 3’ 6’', true).text, 'ɑɹ');
  assert.equal(trunic('tuneic', '1 3′ 6′', true).text, 'ɑɹ');
  assert.equal(trunic('tuneic', 'C4 Db4', true).text, 's');
  assert.throws(() => trunic('tuneic', 'C4 Db4', true, { flat: false }));
  assert.equal(trunic('trunic', 'ɪ+ɹ', false).text, '⟦010011.11000°⟧');
  assert.throws(() => trunic('trunic', '⟦000000.00000⟧', true));
  assert.throws(() => trunic('tuneic', 'C4 E4 D4', true));
});

test('D’ni 以 25 为进位，保持大数精度，拒绝越界及不完整括号', () => {
  assert.equal(dniInputDigit('', 3), '[3]');
  for (const input of ['1 2', '1,2', '1·2', '[1][2]', '【1】【2】']) {
    const append = (digit) => dni(input + ' ' + dniInputDigit(input, digit), true).text;
    assert.equal(append(3), '678');
    assert.throws(() => append('X'), /独立/);
  }
  assert.equal(dni('25', false).text, '[1] [0]');
  assert.equal(dni('25', false, { special25: true }).text, '[X]');
  assert.equal(dni('[X]', true).text, '25');
  assert.equal(dni('[1][2][3]', true).text, '678');
  for (const n of [0, 24, 25, 26, 624, 625, 2026, 25n ** 800n - 1n])
    assert.equal(dni(dni(String(n), false).text, true).text, String(n));
  for (const s of ['1 25', '[4', '[26]', '[X] [1]', '2.5', '-1']) assert.throws(() => dni(s, true));
  const tiles = new Set(
    Array.from(
      { length: 26 },
      (_, i) => drawing(dni(String(i), false, { special25: true }).diagram).svg,
    ),
  );
  assert.equal(tiles.size, 26);
});

test('动物笛方向和起音修饰、旋律 WAV 的时长和休止', () => {
  const digits = '1 2 3 4 - 5 6 7 8';
  assert.equal(flute('R, R, L, L, D, D, U, U', true).text, '1 1 5 5 3 3 7 7');
  assert.equal(flute('DR UL DR UL', true).text, '2 6 2 6');
  assert.equal(flute('r DR d DL - l UL u UR', true).text, digits);
  assert.equal(flute('R D D5 C#5 ↖️ -', true).text, '1 3 4 3 6 -');
  assert.equal(flute('D#5 D♯5', true, { sharp: true }).text, '4 4');
  assert.throws(() => flute('R DARK', true));
  assert.equal(flute(digits, false).text, '→ ↘ ↓ ↙ - ← ↖ ↑ ↗');
  assert.equal(flute(digits, false, { fluteOutput: 'notes' }).text, 'A4 B4 C#5 D5 - E5 F#5 G#5 A5');
  for (const lower of [true, false])
    for (const sharp of [true, false]) {
      const o = { lower, sharp, fluteOutput: 'notes' };
      const { text, midi } = flute(digits, false, o);
      assert.equal(flute(text, true, o).text, digits);
      assert.equal(midi[0], 69 - (lower ? 12 : 0) + (sharp ? 1 : 0));
      assert.equal(midi[8] - midi[0], 12);
    }
  const wave = melodyBytes([69, -1], 60);
  assert.equal(Buffer.from(wave.slice(0, 4)).toString(), 'RIFF');
  assert.equal(wave.byteLength, 44 + 2 * 2 * 22050);
  assert.ok(wave.slice(44, 44144).some(Boolean));
  assert.ok(wave.slice(44144).every((b) => b === 0));
  assert.throws(() => flute('0', false));
  assert.throws(() => flute('C4', true));
  assert.throws(() => melodyBytes(Array(301).fill(69), 60));
  assert.equal(CODEC_TASKS.filter((t) => t.group === 'game-scripts').length, 8);
});
