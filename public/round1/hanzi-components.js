import { hanziReadings } from './hanzi-resources.js';

// Shared by the original Hanzi page and the isolated clue-analysis worker.
export function hanziProperties(text, { pinyin, cc, dict }, limit) {
  return hanziReadings(text, pinyin, limit).map((reading) => {
    const ch = reading.character;
    // The pinned cnchar code tables contain only BMP keys. Its code() encodes
    // each UTF-16 unit as a URL and throws on either half of a surrogate pair.
    const codes = ch.length === 1 ? cc.code(ch)[0] : undefined;
    const order = cc.stroke(ch, 'order', 'name')[0];
    return {
      ...reading,
      stroke: cc.stroke(ch) || '',
      radical: cc.radical(ch)[0]?.radical || '',
      order: Array.isArray(order) ? order.join(' → ') : '',
      sijiao: codes?.sijiao || '',
      fiveStroke: codes?.fiveStroke || '',
      cangjie: codes?.cangjie || '',
      decomposition: dict.get(ch)?.decomposition || '未收录',
      unicode: 'U+' + ch.codePointAt(0).toString(16).toUpperCase(),
    };
  });
}

export function lookupPinyin(cc, text) {
  const syllable = text.trim().toLowerCase().normalize('NFC');
  // Validate the unmarked key in the same dictionary that performs the lookup.
  // Strip only tones: the diaeresis in ü is part of the vowel.
  const decomposed = syllable.normalize('NFD');
  const tonePattern = /[\u0300\u0301\u0304\u030c0-5]/gu;
  const tones = decomposed.match(tonePattern) || [];
  const key = decomposed.replace(tonePattern, '').normalize('NFC').replaceAll('v', 'ü');
  if (
    tones.length > 1 ||
    !/^[a-züêāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜńňǹḿ]+[0-5]?$/u.test(syllable) ||
    !Object.hasOwn(cc.dict.spell, key)
  )
    throw Object.assign(Error('请一次输入一个拼音音节，声调只标一次，例如 shǎn 或 shan3。'), {
      code: 'INPUT_INVALID',
    });
  const options = tones.length ? [] : ['alltone'];
  return [...new Set(cc.spellToWord(syllable, ...options))].join(' ');
}

export function componentMatches(dict, text) {
  const parts = [...text.replace(/\s/g, '')];
  function contains(character, part, seen = new Set()) {
    if (character === part) return true;
    if (seen.has(character)) return false;
    seen.add(character);
    return [...(dict.get(character)?.decomposition || '')].some(
      (next) => next === part || (dict.has(next) && contains(next, part, seen)),
    );
  }
  return [...dict.keys()].filter((character) => parts.every((part) => contains(character, part)));
}
