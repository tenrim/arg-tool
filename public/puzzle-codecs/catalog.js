// Discovery only: no glyph tables, audio code or worker in the startup graph.
const games = [
  [
    'noita-eyes',
    'Noita 眼睛谜题',
    ['Noita Eyes', '诺伊塔', '眼睛阵列', '眼球谜题', '女巫之眼', 'Eye Messages'],
    '文字 → 眼睛',
    '眼睛 → 文字',
  ],
  [
    'noita-runes',
    'Noita 普通符文',
    ['Noita Alphabet', 'Noita Runes', '诺伊塔符文', 'Noita 文字'],
    '文字 → 符文',
    '符文 → 文字',
  ],
  [
    'fez',
    'FEZ 文字与数字',
    ['Zu', '祖文字', '菲斯', 'FEZ 数字', 'FEZ 方块', 'Tetromino'],
    '字母、数字或按键 → 图案',
    '图案 → 字母、数字或按键',
  ],
  [
    'trunic',
    'TUNIC 符文',
    ['Trunic', 'Tunic 文字', '小狐狸', '音素拼字', 'TUNIC 音标'],
    '音标 → 符文',
    '符文 → 音标',
  ],
  [
    'tuneic',
    'TUNIC 音乐语言',
    ['Tuneic', 'TUNIC 琶音', 'TUNIC 旋律', '音乐音素'],
    '音标 → 音符',
    '音符 → 音标',
  ],
  [
    'galactic',
    'Minecraft 标准银河字母',
    ['SGA', 'Standard Galactic Alphabet', '附魔台', '附魔文字', '我的世界', 'Commander Keen'],
    '字母 → 银河文字',
    '银河文字 → 字母',
  ],
  [
    'dni',
    'D’ni 数字系统',
    ["D'ni", 'Myst', 'Riven', '神秘岛', '丹尼数字', '25进制', 'Dni'],
    '十进制 → D’ni',
    'D’ni → 十进制',
  ],
  [
    'animal-flute',
    '动物井动物笛',
    ['Animal Well', 'Animal Flute', '八方向笛子', '动物井笛子', '八音笛'],
    '数字 → 方向或音符',
    '方向或音符 → 数字',
  ],
];
const codecs = [
  [
    'custom-base',
    '自定义 Base-N 编码',
    [
      '自定义字表',
      '自定义编码',
      '字表提取',
      'BaseX',
      'Base-N',
      '词组编码',
      '自定义进制',
      '表情字表',
    ],
  ],
  ['base128', 'Base128', ['Base 128', 'rpuntaie', 'bddjr', 'code4fukui', '7位编码']],
  ['base16384', 'Base16384', ['Base 16384', 'Base14bits', '汉字编码', '一万六千三百八十四']],
  ['base32768', 'Base32768', ['Base 32768', '15位编码']],
  ['base2048', 'Base2048', ['Base 2048', '11位编码']],
  ['ecoji', 'Ecoji', ['Ecoji V1', 'Ecoji V2', '表情编码', 'Emoji 1024']],
  ['base256emoji', 'Base256Emoji', ['Base 256 Emoji', 'Emoji 字节', '表情符号编码']],
  ['hexagram-codec', '六十四卦编码', ['易经编码', '卦象', 'Hexagram', '卦名编码', '八卦编码']],
  ['base122', 'Base122', ['Base 122', '七位转义编码']],
  [
    'emoji-variation',
    'Emoji 变体选择符编码',
    ['Emoji 隐形编码', '表情隐写', '表情藏字', 'VS16', 'Variation Selectors', '隐形文字'],
  ],
  [
    'base-padding',
    'Base64／Base32 填充位检查',
    ['Base64 隐写', 'Base32 隐写', '补位', '填充位提取', 'pad bits', 'Steg64'],
    '写入填充位',
    '检查与提取',
  ],
  ['core-values', '核心价值观编码', ['社会主义核心价值观', '富强民主文明和谐', 'Core Values']],
  ['family-names', '百家姓编码', ['百家姓', '赵钱孙李', '姓氏编码']],
  ['proquint', 'Proquint', ['五字母编码', '可读整数', 'lusab-babad']],
  ['ccc-cipher', '中文电码字符编码', ['ccc-cipher', 'Base32CJK', '电码转汉字编码', 'CJK编码']],
  ['multibase', 'Multibase', ['多进制前缀', '多基编码', '多重基数']],
  ['base36-bytes', 'Base36 字节编码', ['Base36', 'Base 36', '36进制字节', '保留前导零']],
];
function register(rows, group) {
  return rows.map(([id, title, aliases, encode = '编码', decode = '解码']) => {
    const directions = [
      ['encode', encode, '编码'],
      ['decode', decode, '解码'],
    ].map(([key, label, word]) => ({
      id: key,
      label,
      aliases: [
        ...new Set([title, ...aliases.slice(0, 2)].map((name) => name.replace(/编码$/, '') + word)),
      ],
      controls: [{ selector: '#' + id + '-direction', value: key }],
    }));
    if (id === 'noita-eyes' || id === 'base-padding') directions.reverse();
    return { id, title, group, aliases, directions };
  });
}
export const CODEC_TASKS = [
  ...register(games, 'game-scripts'),
  ...register(codecs, 'special-encoding'),
];
export const codecTask = (id) => CODEC_TASKS.find((t) => t.id === id);
