// The manual workbench and the known-format chooser use the same option schema.
import { wideAlphabet } from './units.js';
const select = (name, label, choices, value = choices[0][0]) => ({ name, label, choices, value });
const number = (name, label, value, min, max) => ({ name, label, value, min, max, type: 'number' });
const text = (name, label, value = '', multi = false) => ({
  name,
  label,
  value,
  type: multi ? 'area' : 'text',
});
const check = (name, label, value = false) => ({ name, label, value, type: 'checkbox' });
const wrap = (value = 16) => number('wrap', '每行或每列符号数', value, 1, 64);
const tempo = number('tempo', '每分钟音数', 180, 40, 600);
const root = text('root', '试听起音', 'C4');
export const variants128 = [
  ['latin', 'rpuntaie · 拉丁'],
  ['cyrillic', 'rpuntaie · 西里尔'],
  ['greek', 'rpuntaie · 希腊'],
  ['raw', 'rpuntaie · 7 位原值'],
  ['custom', 'rpuntaie · 自定义'],
  ['fukui', 'code4fukui · 转义'],
  ['ascii', 'bddjr · 7 位 ASCII'],
  ['literal', 'bddjr · JS 模板文本'],
];
const prefixes = '0 7 9 f F v V t T b B c C h k K R z Z m M u U p 🚀'.split(' ');
const names =
  'base2 base8 base10 base16 base16upper base32hex base32hexupper base32hexpad base32hexpadupper base32 base32upper base32pad base32padupper base32z base36 base36upper base45 base58btc base58flickr base64 base64pad base64url base64urlpad proquint base256emoji'.split(
    ' ',
  );
const formats = prefixes.map((p, i) => [p, p + ' · ' + names[i]]);
export const charset = select('charset', '原文字集', [
  ['utf-8', 'UTF-8'],
  ['gbk', 'GBK'],
  ['utf-16le', 'UTF-16 LE'],
  ['utf-16be', 'UTF-16 BE'],
  ['latin1', 'Latin-1'],
]);
export const units = select('unit', '字表单位', [
  ['char', '单字符'],
  ['emoji', 'Emoji／字素'],
  ['words', '词组'],
]);
export const sortOrder = select('order', '提取顺序', [
  ['first', '首次出现'],
  ['freq', '频数从多到少'],
  ['unicode', '字符码点'],
]);
export function codecFields(id, decode, condition = false) {
  const yes = decode;
  const definitions = {
    'noita-eyes': [
      select('eyeFormat', '排列格式', [
        ['rows', '方向或 0～4 分行'],
        ['cards', '三角形编号 0～82'],
      ]),
      number('rowLength', '每两行三角形数', 26, 1, 80),
    ],
    'noita-runes': [wrap()],
    fez: [
      select('fezSet', '符号表', [
        ['letters', 'Zu 字母'],
        ['numbers', '数字'],
        ['moves', '方块与按键'],
      ]),
      select('reading', '读写顺序', [
        ['columns', '从右向左逐列向下'],
        ['row', '横向逐行'],
      ]),
      wrap(8),
      select('moveOrientation', '按键图方向', [
        ['straight', '正向'],
        ['wall', '旋转 90°'],
      ]),
      yes
        ? select('ambiguity', '共用字形', [
            ['both', '保留两种读法'],
            ['first', '固定取 K 和 U'],
          ])
        : select('numberStyle', '数字 3～7 写法', [
            ['first', '第一种'],
            ['second', '第二种'],
          ]),
    ],
    galactic: [
      select('sgaStyle', '文字形式', [
        ['matrix', '点阵'],
        ['similar', 'Unicode 近似字形'],
        ['pua', '私用区 U+EB40 起'],
      ]),
      wrap(),
    ],
    dni: [!yes && check('special25', '25 单独写作交叉符号')],
    trunic: condition ? [] : [root, tempo],
    tuneic: [
      !condition && root,
      !condition && tempo,
      yes
        ? check('flat', '允许非八度音降半音', true)
        : select('musicOutput', '输出记法', [
            ['notes', '科学音高记号'],
            ['degree', '相对音级'],
          ]),
    ],
    'animal-flute': [
      number('octave', '起始八度', 4, 1, 7),
      check('lower', '降八度'),
      check('sharp', '升半音'),
      !condition && tempo,
      !yes &&
        select('fluteOutput', '输出记法', [
          ['arrows', '方向'],
          ['notes', '音名'],
        ]),
    ],
    base128: [
      select(
        'variant',
        '实现与字表',
        yes && !condition ? [['auto', '自动比较各实现'], ...variants128] : variants128,
        yes && !condition ? 'auto' : 'latin',
      ),
      { ...number('chunk', '分块字节数（7 的倍数）', 7, 7, 126), step: 7 },
      text('alphabet', '128 字符字表', '', true),
    ],
    base16384: [
      !yes &&
        select('marker', '长度标记', [
          ['partial', '仅不足整组时'],
          ['always', '每次写入 · shigma'],
        ]),
    ],
    ecoji: [
      select('version', 'Ecoji 版本', [
        ...(yes ? [['auto', '自动区分 V1／V2']] : []),
        ['2', 'V2'],
        ['1', 'V1'],
      ]),
    ],
    'hexagram-codec': [
      select('order', '卦序', [
        ['binary', 'qntm · 爻位'],
        ['king', '文王卦序'],
      ]),
      !yes &&
        select('display', '表示方式', [
          ['symbol', '六十四卦符号'],
          ['simple', '简体卦名'],
          ['trad', '繁体卦名'],
          ['wuyr', 'wuyr 字形'],
        ]),
    ],
    'emoji-variation': yes
      ? [
          number('run', '取第几段（0 合并）', 1, 0, 65536),
          number('skip', '跳过开头选择符', 0, 0, 65536),
        ]
      : [text('carrier', '载体', '🌫')],
    'base-padding': [
      select('format', '检查格式', [
        ['base64', 'Base64'],
        ['base64url', 'Base64 URL'],
        ['base32', 'Base32'],
        ['base32hex', 'Base32 Hex'],
      ]),
      !yes &&
        select('secretMode', '写入内容形式', [
          ['text', 'UTF-8 文字'],
          ['bits', '二进制位串'],
          ['hex', '十六进制'],
        ]),
      !yes && text('secret', '写入内容', 'A', true),
    ],
    'core-values': [
      !yes &&
        select('policy', 'A～F 前缀', [
          ['random', '随机'],
          ['ten', '诚信'],
          ['eleven', '友善'],
        ]),
    ],
    'family-names': [
      select('surnameMode', '映射方式', [
        ['direct', '直接映射'],
        ['url', '先做百分号转义'],
      ]),
    ],
    'ccc-cipher': [
      select('cccMode', '原文形式', [
        ['bytes', '字节经 Base32 转换'],
        ['digits', '直接读写 Base32 字符'],
      ]),
      !yes &&
        select('variantGlyph', '同码字', [
          ['first', '第一个'],
          ['random', '随机'],
        ]),
      !yes && check('wrap', '每 16 字换行'),
    ],
    proquint: [
      select('quantity', '原文形式', [
        ['bytes', '原始字节'],
        ['number', '十进制整数'],
        ['ip', 'IPv4 地址'],
      ]),
    ],
    multibase: [!yes && select('prefix', 'Multibase 格式', formats, 'b')],
    'base36-bytes': [!yes && check('upper', '使用大写字母')],
    'custom-base': [
      select('mode', '规则', [
        ['fixed', '固定位分组'],
        ['integer', '整体进制'],
        ['bytes', '逐字节映射'],
      ]),
      units,
      text('alphabet', '字表（词组每行一项）', '春夏秋冬', true),
      text('separator', '符号间隔（可空）'),
      check('reverse', '反转字表顺序'),
      check('little', '低位优先'),
      select('padType', '填充', [
        ['none', '无填充'],
        ['auto', '自动补等号'],
        ['custom', '指定填充符'],
      ]),
      text('padding', '填充符', '='),
      yes && number('byteLength', '原字节数（宽字表）', 0, 0, 8388608),
    ],
  };
  return (definitions[id] || []).filter(Boolean);
}
export function visibleOption(id, name, values, decode) {
  if (id === 'base128') {
    if (name === 'alphabet') return values.variant === 'custom';
    if (name === 'chunk') return !['fukui', 'ascii', 'literal'].includes(values.variant);
  }
  if (id === 'noita-eyes' && name === 'rowLength') return !decode || values.eyeFormat === 'cards';
  if (id === 'fez') {
    if (name === 'numberStyle') return values.fezSet === 'numbers';
    if (name === 'moveOrientation') return values.fezSet === 'moves';
    if (name === 'ambiguity') return values.fezSet === 'letters';
  }
  if (id === 'custom-base') {
    if (name === 'padding') return values.mode === 'fixed' && values.padType === 'custom';
    if (name === 'byteLength')
      return values.mode === 'fixed' && wideAlphabet(values.alphabet || '', values.unit);
    if (['little', 'padType'].includes(name)) return values.mode === 'fixed';
  }
  return true;
}
export function codecDefaults(id, decode = false) {
  return Object.fromEntries(codecFields(id, decode).map((field) => [field.name, field.value]));
}
