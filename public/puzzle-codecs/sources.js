// Bundled correspondences and direct format adaptations only. Reading
// references for independently implemented rules belong in the articles.
import { CODEC_TASKS } from './catalog.js';
const rows = [
  ['r128', 'rpuntaie/base128', 'MIT', '三种文字字表、分块与末尾长度约定。'],
  ['fukui', 'code4fukui/Base128', 'MIT', '转义值和短尾标志。'],
  ['literal', 'bddjr/base128', 'Unlicense', 'ASCII 分组、模板字面量格式。本站只解析文本。'],
  ['base122', 'kevinAlbs/Base122', 'MIT', '六个特殊字符和短尾编码。'],
  ['base2048', 'qntm/base2048', 'MIT', '11 位字表与短尾字表。'],
  ['base32768', 'qntm/base32768', 'MIT', '15 位字表与 7 位短表。'],
  ['hexagrams', 'qntm/hexagram-encode', 'MIT', '按爻位排列的六十四卦与阴阳填充。'],
  ['wuyr', 'wuyr/HexagramDecoder', 'Apache-2.0', '文王卦序及卦名异体对应。'],
  ['ecoji', 'keith-turner/ecoji', 'Apache-2.0', '两代 1024 项 Emoji 字表与末组转换。'],
  [
    'multibase',
    'multiformats/multibase',
    'CC BY-SA 3.0（文档）／MIT（代码）',
    '采用登记表的前缀与名称，按公开样例核对。转换逻辑由本站实现。',
  ],
  [
    'emoji256',
    'multiformats/js-multiformats',
    'Apache-2.0',
    'Base256Emoji 的 256 项一一对应字表。',
  ],
  ['variation', 'paulgb/emoji-encoder', 'MIT', '变体选择符与任意字节的转换约定。'],
  ['ccc', 'mondain-dev/ccc-cipher', 'MIT', '中文电码数据、同码字及 Base32 分组。'],
  [
    'fez',
    'TakWolf-Deprecated/fez-pixel-font',
    'CC0-1.0',
    'FEZ 字母及数字字体的像素转写，保留重形与异体。',
  ],
  [
    'tunic',
    'KonoTyran/KonoTyran.github.io',
    'MIT',
    '音标、符文线段及琶音音位对应。另按 Bunkle 的对照修订 /ʒ/。',
  ],
  ['galactic', 'standardgalactic/sga-encoder', 'MIT', '私用区转写约定。点阵独立绘制。'],
  [
    'runes',
    'https://www.dcode.fr/noita-alphabet',
    'CC BY（来源未注明版本）',
    '据 dCode.fr 的 Noita Alphabet 表格转录并重绘符号。',
  ],
  [
    'changes',
    'Amon0x/noita-eyes',
    '公开谜题事实，未引入上游代码',
    '九段方向记录与游戏中固定的次序，本站独立实现并重绘。',
  ],
];
const record = Object.fromEntries(
  rows.map(([key, name, license, role]) => [
    key,
    {
      name: key === 'runes' ? 'dCode.fr · Noita Alphabet' : name,
      url: name.startsWith('https:') ? name : 'https://github.com/' + name,
      license,
      role,
      notices: [
        key,
        ...(['wuyr', 'ecoji', 'emoji256', 'tunic'].includes(key) ? ['changes'] : []),
        ...(key === 'emoji256' ? ['Apache-2.0'] : []),
        ...(key === 'multibase' ? ['CC-BY-SA-3.0'] : []),
      ].map((n) => 'licenses/puzzle-codecs/' + n + '.txt'),
    },
  ]),
);
export const CODEC_LICENSES = Object.values(record);
const uses = {
  base128: ['r128', 'fukui', 'literal'],
  'ccc-cipher': ['ccc'],
  'hexagram-codec': ['hexagrams', 'wuyr'],
  base256emoji: ['emoji256'],
  multibase: ['multibase', 'emoji256'],
  'noita-eyes': ['changes'],
  'noita-runes': ['runes'],
  trunic: ['tunic'],
  tuneic: ['tunic'],
  'emoji-variation': ['variation'],
};
export const CODEC_SOURCES = Object.fromEntries(
  CODEC_TASKS.map(({ id }) => [
    id,
    (uses[id] || (record[id] ? [id] : [])).map((k) => record[k].url),
  ]),
);
