import {
  surnames,
  valueWords,
  names,
  simplified,
  wuyrNames,
  similar,
  fluteDirections,
  gameRowBreak,
} from './symbol-sets.js';

// Shape hints only. The original converters validate the complete input in a worker.
const surnameSet = new Set(surnames + '褔');
const nameChars = new Set([...names, ...simplified, ...wuyrNames].join(''));
const sga = new Set(similar.join('') + '̣');
const selectors = /[\ufe00-\ufe0f\u{e0100}-\u{e01ef}]+/gu;
const proWord = /^[bdfghjklmnprstvz][aiou][bdfghjklmnprstvz][aiou][bdfghjklmnprstvz]$/i;

function gameShapes(text, flat, add) {
  const multiline = gameRowBreak.test(text);
  if (multiline && flat.length >= 12 && /^[0-5●↑→↓←]+$/u.test(flat) && /[2-4●→↓←]/u.test(flat)) {
    const rows = text
      .trim()
      .split(gameRowBreak)
      .filter((s) => s.trim());
    if (rows.length % 2 === 0) add('noita-eyes', '成对的五方向行，按游戏三角形顺序读取。');
  }
  if (multiline && /^[01█■#·.□-]+$/u.test(flat) && /[1█#■]/u.test(flat)) {
    const lines = text
      .trim()
      .split(gameRowBreak)
      .map((s) => s.replace(/\s/g, ''))
      .filter(Boolean);
    const fits = (w, h) => lines.length % h === 0 && lines.every((s) => s.length % w === 0);
    if (fits(5, 6)) add('noita-runes', '每组为 5×6 的符文点阵。');
    if (fits(7, 7)) add('galactic', '每组为 7×7 的银河字母点阵。');
    if (fits(5, 5)) {
      for (const fezSet of ['letters', 'numbers']) {
        add('fez', '5×5 点阵，按 FEZ 竖列从右向左读。', { fezSet, reading: 'columns' });
        if (lines[0].length > 5)
          add('fez', '5×5 点阵，按横行读。', { fezSet, reading: 'row' }, true);
      }
    }
    if (fits(3, 3))
      for (const moveOrientation of ['straight', 'wall'])
        add('fez', '3×3 方块按键图案。', { fezSet: 'moves', moveOrientation }, true);
  }
  if (/^[\ueb40-\ueb59]+$/u.test(flat))
    add('galactic', '含标准银河字母的私用区码点。', { sgaStyle: 'pua' });
  if (flat.length >= 3 && /[^\x00-\x7f]/u.test(flat) && Array.from(flat).every((c) => sga.has(c)))
    add('galactic', '疑似附魔台文字的 Unicode 近似字形。', { sgaStyle: 'similar' }, true);
  if (/^⟦[01]{6}\.[01]{5}°?⟧/u.test(flat)) add('trunic', '六位与五位笔画构成的 TUNIC 符文。');
  if (
    /[|；;]/.test(text) &&
    /^(?:[A-G][#b♯♭]?\d|[123568])/.test(flat) &&
    /^[A-G#b♯♭\d'‘’′＇|;,，；/]+$/u.test(flat)
  )
    add('tuneic', '分组音符，按相对于起音的音程核对音素。', {}, true);
  if (/^(?:\[(?:\d|1\d|2[0-4])\]){2,}$/.test(flat)) add('dni', '多个 0～24 的方框位值。', {}, true);
  const directions = fluteDirections(text).replace(/[\s,，-]/gu, '');
  if (/^[→↘↓↙←↖↑↗]{8,}$/u.test(directions) && new Set(directions).size >= 3)
    add('animal-flute', '连续八方向符号，可按动物笛键位读取。', {}, true);
}

function multibaseShape(text) {
  if (text.startsWith('🚀')) return text.length >= 4 && !/[A-Za-z0-9\s]/.test(text);
  if (text.startsWith('pro-'))
    return text
      .slice(4)
      .split('-')
      .every((w) => proWord.test(w));
  if (/^7[0-7]{3,}$/.test(text) || /^9\d+$/.test(text) || /^R[0-9A-Z $%*+./:-]{2,}$/.test(text))
    return true;
  if (/^f(?:[\da-f]{2})+$/.test(text) || /^F(?:[\dA-F]{2})+$/.test(text)) return true;
  if (/^[0]([01]{8})+$/.test(text)) return true;
  if (/^[bBh]/.test(text)) {
    // Unpadded Base32 can represent one byte with just two symbols. Keep
    // these weak suggestions, but reject impossible lengths before probing.
    if (((text.length - 1) * 5) % 8 >= 5) return false;
    return /^(?:b[a-z2-7]+|B[A-Z2-7]+|h[ybndrfg8ejkmcpqxot1uwisza345h769]+)$/.test(text);
  }
  if (text.length < 7) return false;
  if (
    !/^[\da-zA-Z+/=_-]+$/.test(text) ||
    (!/\d/.test(text.slice(1)) && !/[=+/_-]/.test(text) && !/[A-Z]/.test(text.slice(1)))
  )
    return false;
  return (
    /^(?:c[a-z2-7]+|C[A-Z2-7]+)=*$/.test(text) ||
    /^(?:[vt][\da-v]+|[VT][\dA-V]+)=*$/.test(text) ||
    /^(?:k[0-9a-z]+|K[0-9A-Z]+)$/.test(text) ||
    /^[mMuU][0-9a-zA-Z+/_-]+=*$/.test(text) ||
    /^[zZ][0-9a-zA-Z]+$/.test(text)
  );
}

function paddingShapes(text, add) {
  if (!text.includes('=') || !/^[\w+/\s=-]+$/.test(text)) return;
  const lines = text.trim().split(/\s+/);
  if (!lines.length || !lines.every((s) => /^[A-Za-z0-9_+/-]+={0,6}$/.test(s))) return;
  if (lines.every((s) => s.length % 4 === 0 && !s.endsWith('==='))) {
    add('base-padding', '检查 Base64 尾部未使用的位。', {
      format: /[-_]/.test(text) ? 'base64url' : 'base64',
    });
  }
  if (
    lines.every((s) =>
      s.includes('=') ? s.length % 8 === 0 : [0, 2, 4, 5, 7].includes(s.length % 8),
    ) &&
    (lines.length >= 2 || lines[0].endsWith('==='))
  ) {
    if (/^[a-z2-7\s=]+$/i.test(text))
      add('base-padding', '检查 Base32 尾部未使用的位。', { format: 'base32' });
    if (/^[a-v\d\s=]+$/i.test(text))
      add('base-padding', '检查 Base32 Hex 尾部未使用的位。', { format: 'base32hex' });
  }
}

function byteShapes(text, flat, add) {
  const trimmed = text.trim();
  let run = 0,
    hits = 0;
  for (const [seq] of text.matchAll(selectors)) {
    run++;
    if (!/[\u{e0100}-\u{e01ef}]/u.test(seq) || Array.from(seq).length < 2) continue;
    add('emoji-variation', '连续变体选择符，第 ' + run + ' 段。', { run });
    if (seq.startsWith('\ufe0f'))
      add('emoji-variation', '跳过载体自带的 VS16，读取第 ' + run + ' 段。', { run, skip: 1 });
    if (++hits === 6) break;
  }
  if (hits > 1) add('emoji-variation', '按原顺序合并全部选择符段。', { run: 0 }, true);
  if (
    (flat.length >= 2 && /^[\u4dc0-\u4dff☯=]+$/u.test(flat)) ||
    (flat.length >= 4 && Array.from(flat).every((c) => nameChars.has(c) || '☯=·、,，'.includes(c)))
  ) {
    add('hexagram-codec', '六十四卦符号或卦名，按爻位次序读取。', { order: 'binary' });
    if (!flat.includes('☯'))
      add('hexagram-codec', '六十四卦符号或卦名，按文王卦序读取。', { order: 'king' });
  }
  if (
    flat.length >= 8 &&
    flat.length % 2 === 0 &&
    !valueWords.join('').includes(flat) &&
    flat.match(/../gu)?.every((word) => valueWords.includes(word))
  )
    add('core-values', '十二组词语成对出现，按词表还原。');
  if (
    flat.length >= 5 &&
    Array.from(flat).every((c) => surnameSet.has(c)) &&
    !surnames.includes(flat) &&
    new Set(flat).size >= 3
  ) {
    add('family-names', '连续姓氏组合，按百家姓字表还原。', {}, true);
    if (flat.includes(surnames.at(-3)))
      add('family-names', '包含百分号对应的姓氏，再还原网址转义。', { surnameMode: 'url' }, true);
  }
  if (
    /^[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\u2600-\u27bf]+$/u.test(
      flat,
    ) &&
    Array.from(flat).length >= 3 &&
    new Set(flat).size >= 3
  ) {
    add('ecoji', '连续图形符号，校验 Ecoji 字表、分组和补位。', { version: 'auto' });
    add('base256emoji', '以单个表情符号为一字节，核对原始字节。', {}, true);
  }
  if (multibaseShape(trimmed)) add('multibase', '按 Multibase 前缀选用对应字表并校验。', {}, true);
  if (trimmed.includes('-') && trimmed.split('-').every((w) => proWord.test(w))) {
    add('proquint', '辅音、元音交替的五字母词组。');
    if (trimmed.length === 11)
      add('proquint', '两个五字母词，也可表示 IPv4。', { quantity: 'ip' }, true);
  }
  paddingShapes(text, add);
  const compact = text.replace(/[\n\r]/g, '');
  if (
    /^[\u4e00-\u8dff]+[\u3d00-\u3d06]?$/u.test(compact) &&
    (compact.length % 4 === 0 || /[\u3d00-\u3d06]$/u.test(compact))
  )
    add(
      'base16384',
      '汉字落在 14 位字表内。检查长度与尾部补位。',
      {},
      !/[\u3d00-\u3d06]$/u.test(compact),
    );
  if (flat.length >= 4 && /^\p{Script=Han}+$/u.test(flat))
    add('ccc-cipher', '按中文电码和 Base32 校验字节。', {}, true);
  // Base2048 uses 8, 9 and Latin letters throughout its main alphabet;
  // 0–7 are reserved for the short final group. The worker checks exact membership.
  if (
    compact.length >= 3 &&
    /^[89A-Za-z\u00c6-\u1055]+[0-7]?$/u.test(compact) &&
    compact.replace(/[\x00-\x7f]/g, '').length * 2 >= compact.length
  )
    add('base2048', '多个文字区段，检查 11 位字表和尾字。', {}, true);
  if (compact.length >= 3 && /^[\u04a0-\ua85f]+[\u0180-\u029f]?$/u.test(compact)) {
    if (!/^[\u4e00-\u9fff]+$/u.test(compact) || compact.length >= 4)
      add('base32768', '检查 15 位字表及末组。', {}, true);
  }
  if (/^# vim: fileencoding=iso-8859-[157]\r?\n/.test(text))
    add('base128', '识别到 rpuntaie 单字节分块文件头。');
  if (
    compact.length >= 5 &&
    /^[0-9A-Za-z\u00a1-\u04ff]+$/.test(compact) &&
    /[^\x00-\x7f]/.test(compact)
  ) {
    for (const [variant, re] of [
      ['latin', /[\u00a1-\u00ff]/],
      ['greek', /[\u0370-\u03ff]/],
      ['cyrillic', /[\u0400-\u04ff]/],
    ]) {
      if (re.test(compact)) add('base128', '7 位字表含扩展字符，核对末尾块长。', { variant }, true);
    }
  }
  if (
    text.length >= 4 &&
    /^[\x00-\u07ff]+$/u.test(text) &&
    /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\u07ff]/u.test(text)
  ) {
    add('base122', '检查七位编码的保留字节转义。', {}, true);
    add('base128', '检查 code4fukui 转义格式。', { variant: 'fukui' }, true);
    if (/^[\x00-\x7f]+$/.test(text)) add('base128', '7 位原始 ASCII。', { variant: 'ascii' }, true);
  }
  if (text.length >= 3 && /^[\x00-\x7f]+$/.test(text)) {
    // The final raw digit is the block remainder, never an ASCII numeral.
    const size = Math.floor(((text.length - 1) * 7) / 8);
    const tail = text.charCodeAt(text.length - 1);
    if (
      tail <= size &&
      tail < 126 &&
      tail % 7 === size % 7 &&
      Math.ceil((size * 8) / 7) === text.length - 1
    )
      add('base128', '7 位原值与末尾块长标记。', { variant: 'raw' }, true);
  }
  if (trimmed.length >= 5 && trimmed[0] === '\x60' && trimmed.at(-1) === '\x60')
    add('base128', '按 bddjr 反引号转义格式读取。', { variant: 'literal' }, true);
}

export function detectCodecs(text) {
  const proposals = new Map();
  if (!text || text.length > 65536) return proposals;
  const flat = text.replace(/\s/g, '');
  function add(id, message, options = {}, weak = false) {
    if (!proposals.has(id)) proposals.set(id, []);
    proposals.get(id).push({
      params: { options, automatic: true, weak },
      evidence: { kind: weak ? 'hypothesis' : 'format', message },
    });
  }
  gameShapes(text, flat, add);
  byteShapes(text, flat, add);
  return proposals;
}
