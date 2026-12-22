import { convertPuzzle } from './engine.js';
import { printable } from './bits.js';
import { inferredStride } from './blocks128.js';

export async function readCodecClue(
  id,
  text,
  { options = {}, automatic = false, weak = false } = {},
) {
  if (id === 'base-padding') {
    const { inspectPadding } = await import('./padding.js');
    const { whole, odd, tails, spare, usable } = inspectPadding(text, options.format);
    const value = odd && whole.length ? printable(whole) : null;
    const message =
      usable +
      ' 段有空余位，其中 ' +
      odd +
      ' 段含非零补位。' +
      (spare ? '末尾剩余 ' + spare.length + ' 位：' + spare + '。' : '');
    if (!value?.trim()) {
      return {
        text:
          message +
          (odd ? '补位序列：' + tails + '。暂未读到完整可打印文本。' : '未发现非零补位。'),
        eligible: !!odd,
        observation: true,
        message,
      };
    }
    return { text: value, message };
  }
  if (
    automatic &&
    id === 'base128' &&
    ['latin', 'cyrillic', 'greek', 'raw'].includes(options.variant)
  ) {
    const chunk = inferredStride(text, options.variant);
    if (chunk) options = { ...options, chunk };
  }
  const result = await convertPuzzle({ id, text, decode: true, options });
  if (result.binary) {
    const note = automatic && weak ? '仅按字表和格式试读，普通文字也可能吻合。' : '';
    return {
      binary: true,
      bytes: result.bytes,
      eligible: true,
      message: note + '保留 ' + result.bytes.length + ' 个原始字节供后续分析。',
      options,
    };
  }
  if (result.alternatives) return { text: result.text, eligible: false, observation: true };
  const value = result.text;
  const weakHan = ['base16384', 'base32768', 'base2048', 'ccc-cipher'].includes(id);
  // A pair of Han characters carries at least six UTF-8 bytes. Keep short
  // phrases without accepting a single coincidental ideograph or punctuation.
  const trimmed = value.trim();
  const eligible =
    !!trimmed &&
    value !== text &&
    (!automatic ||
      !weakHan ||
      (!/[\p{Cn}\p{Co}\p{Cs}\uFFFD]/u.test(value) &&
        !/^\p{Script=Han}$/u.test(trimmed) &&
        ((id === 'base16384' && /[\u3d00-\u3d06]$/u.test(text.trim())) ||
          /^\p{Script=Han}{2}$/u.test(trimmed) ||
          Array.from(trimmed).length >= 3) &&
        /[\p{L}\p{N}\p{Extended_Pictographic}]/u.test(value)));
  return { text: value, eligible, message: result.note, options };
}
