// The editor and worker must count the same symbols. A word alphabet uses
// one item per line; the separator only applies to encoded/source material.
export function* alphabetUnits(value, unit) {
  if (unit === 'words') {
    for (const [word] of value.matchAll(/[^\r\n]+/gu)) yield word;
  } else if (unit === 'emoji') {
    const segments = new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(value);
    for (const part of segments) yield part.segment;
  } else yield* value;
}

export function wideAlphabet(value, unit) {
  let count = 0;
  for (const _ of alphabetUnits(value, unit)) if (++count > 256) return true;
  return false;
}
