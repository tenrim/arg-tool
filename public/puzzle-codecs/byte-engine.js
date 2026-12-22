import { base122, base128, base16384, wideBase, hexagram } from './wide.js';
import { customCodec } from './radix.js';
import { multi, proquint, base36 } from './multibase.js';
import { base256, decodeEcoji, encodeEcoji, variation } from './emoji.js';
import { coreValues, familyNames, telegraph } from './zh.js';
import { requireCodec } from './bits.js';
const functions = {
  base128,
  base122,
  base16384,
  base2048: (x, d) => wideBase(x, d, 11),
  base32768: (x, d) => wideBase(x, d, 15),
  'hexagram-codec': hexagram,
  'custom-base': customCodec,
  ecoji: (x, d, o) => (d ? decodeEcoji(x, o.version) : encodeEcoji(x, o.version)),
  base256emoji: base256,
  'emoji-variation': variation,
  'core-values': coreValues,
  'family-names': familyNames,
  'ccc-cipher': telegraph,
  proquint,
  multibase: (x, d, o) => multi(x, d, o.prefix),
  'base36-bytes': (x, d, o) => base36(x, d, o.upper),
};
export async function byteCodec(id, input, decode = false, opts = {}) {
  requireCodec(Object.hasOwn(functions, id), '未找到此编解码格式。');
  requireCodec(
    decode ? typeof input === 'string' : input instanceof Uint8Array,
    '输入类型与方向不符。',
  );
  requireCodec(
    input.length <= (decode ? 4 * 1024 * 1024 : 1024 * 1024),
    '本地单次最多编码 1 MiB 原始字节或解码 4 Mi 个字符。',
  );
  const result = await functions[id](input, decode, opts);
  requireCodec(result.length <= 8 * 1024 * 1024, '结果过大，请拆分处理。');
  return result;
}
