// Stable broad categories shared by the discovery registry and every shell.
// This module must not import the async registry: registry consumes toolPages.
export const capabilityCategories = [
  {
    id: 'codec',
    title: '编解码与加解密',
    name: '编解码与加解密',
    icon: 'encoding',
    description: '字符与编码转换、古典密码、现代加密、文字处理和密文分析。',
  },
  {
    id: 'reference',
    title: '资料查询',
    name: '资料查询',
    icon: 'countries',
    description: '查阅语言字符、国家与国旗、天文、化学、历法等资料。',
  },
  {
    id: 'media',
    title: '图片音视频与文件处理',
    name: '图片音视频与文件处理',
    icon: 'image',
    description: '检查图像与隐写、分析声音频谱、处理视频、识别与比较文件。',
  },
  {
    id: 'other',
    title: '其他工具',
    name: '其他工具',
    icon: 'turing',
    description: '纸笔解题、棋谱复盘、科学计算、单位换算、代码运行与交互模拟。',
  },
  {
    id: 'knowledge',
    title: '科普',
    name: '科普',
    icon: 'knowledge',
    description: '了解工具的原理、计算公式、操作实例和参考资料。',
  },
];
import { NATIVE_TASKS, appendNativePages } from './capabilities/native-catalog.js';
import { UNIT_DISCIPLINES } from './capabilities/unit-catalog.js';
import { GROUPS } from './chef-tools/catalog.js';
import { GUIDE_PAGES } from './external-guide/catalog.js';
const taskLinks = (keys) =>
  keys.map((key) => [GROUPS[key].panel + '/' + key, GROUPS[key].title, GROUPS[key].hint]);
const section = (id, name, hint, items) => ({ id, name, hint, items });
// Old directory bookmarks should expand the surviving group in the same category.
const formerBrowseGroups = new Map([
  ['media/fragments', 'image'],
  ['media/models', 'video'],
  ['other/sequence-processing', 'maths'],
  ['reference/sequences', 'technical'],
  ['reference/colors', 'characters-reference'],
  ['reference/calendar', 'world'],
  ['reference/geology', 'sky'],
  ['reference/traditions', 'language-reference'],
  ['reference/culture-reference', 'language-reference'],
  ['reference/music-reference', 'language-reference'],
]);
export function resolveBrowseGroup(category, group) {
  return formerBrowseGroups.get(category + '/' + group) ?? group;
}
// These links pin existing bookmark positions. New native pages are added
// automatically from the native catalogue, without another title list.
const nativeLink = (id) => {
  const task = NATIVE_TASKS.find((item) => item.id === id);
  if (!task) throw Error('原生工具书签未登记：' + id);
  return [task.open.route, task.title];
};
const definitions = {
  codec: [
    section('cipher-analysis', '密文识别与分析', '自动识别、统计与单表替换求解', [
      nativeLink('cipher-detect'),
      nativeLink('substitution'),
      ...taskLinks(['statistics']),
    ]),
    section('characters', '字符与数字', 'ASCII、UTF-8、数字进制与字母编号', [
      ['basics', '基础转换'],
      ['basics/ascii', 'ASCII 转换'],
      nativeLink('radix'),
      ['basics/characters', '字符与 UTF-8 字节'],
      ['basics/letters', '字母与数字（A1Z26）'],
      nativeLink('roman'),
      nativeLink('invisible'),
      ...taskLinks(['radix', 'charset']),
    ]),
    section('encoding', '通用与传输编码', 'Base 系列、网页转义与二进制封装', [
      ['encoding', '编码转换'],
      ['basics/escapes', '转义与实体'],
      ...taskLinks(['base', 'webencoding', 'binaryencoding']),
    ]),
    section('classical', '古典密码与密码机', '移位、替换、换位与转子密码', [
      ['crypto', '加解密'],
      ...taskLinks(['classical', 'machines']),
    ]),
    section('game-scripts', '游戏文字与谜题', '符文、图案、数字和音乐语言', []),
    section(
      'special-encoding',
      '特色编码与自定义字表',
      '多语言字表、Emoji、填充位和自定义 Base-N',
      [],
    ),
    section('communication', '符号与通信编码', '摩斯、盲文、敲击码与打孔纸带', [
      ['symbols', '交互符号'],
      nativeLink('tapcode'),
      nativeLink('baudot'),
      ...taskLinks(['symbolic']),
    ]),
    section('modern', '现代加密', '对称、公钥加密与密钥对', taskLinks(['symmetric', 'publickey'])),
    section(
      'authentication',
      '签名、口令与密钥',
      '签名、令牌、派生与证书',
      taskLinks(['signatures', 'credentials', 'derivation', 'certificates']),
    ),
    section('text-language', '文字、语言与提取', '整理、比较、汉字、查词与答案提取', [
      ['textlab', '文字整理与提取'],
      ['language', '语言与文字变体'],
      ['hanzi', '汉字工具'],
      ['words', '查词与搜词'],
      ['extract', '答案提取'],
      ...taskLinks(['clean', 'extract', 'compare', 'language']),
    ]),
    section('formats', '数据格式与排版', 'JSON、CSV、结构查询与图表', [
      ['datalab', '格式与数据'],
      ...taskLinks(['format', 'code', 'charts']),
    ]),
  ],
  reference: [
    section('world', '国家、历法与交通', '国旗、货币、机场、港口、历法与时区', [
      nativeLink('countries'),
      ['currencies', '货币代码资料'],
      nativeLink('airports'),
      nativeLink('ports'),
      nativeLink('placenames'),
      ['calendar', '传统历法'],
    ]),
    section('characters-reference', '字符、信号与颜色', 'Unicode、语言文字、海事信号旗与色名', [
      nativeLink('character-tables'),
      ['unicode', 'Unicode 字符查询'],
      nativeLink('marine'),
      ['colors', '颜色名称查询'],
    ]),
    section('technical', 'IT 与数列资料', '端口、HTTP、文件格式、域名与 OEIS 数列', [
      ['it-reference', 'IT 固定资料'],
      nativeLink('oeis'),
    ]),
    section('matter', '元素、物质与生命', '元素、分子与生物资料', [
      ['chemistry', '元素与化学线索'],
      nativeLink('cod'),
      nativeLink('pubchem'),
    ]),
    section('sky', '天文与地质', '天体目录、天象观测与地质年代', [
      nativeLink('sky'),
      ['astronomy', '天文线索'],
      ['geology', '地质年代查询'],
    ]),
    section(
      'language-reference',
      '字词、典籍与文化百科',
      '字词、诗文、八卦、塔罗、音乐与作品百科',
      [
        nativeLink('zdic'),
        nativeLink('cnkgraph'),
        nativeLink('iching'),
        ['tarot', '塔罗牌查询'],
        nativeLink('pokewiki'),
      ],
    ),
  ],
  media: [
    section('image-stego', '图片隐写与取证', '位平面、隐写提取、PNG 检查与综合分析', []),
    section('image', '图像编辑、识别与处理', '编辑、二维码与条码、元数据、图片比较与拼接', [
      ['image', '图片处理与隐写'],
      ...taskLinks(['imageEdit', 'imageColour', 'imageInspect', 'imageMake']),
      nativeLink('fragments'),
    ]),
    section('files', '文件取证、嵌入与元数据', '识别、字节编辑、元数据与嵌入文件提取', [
      ['file', '文件与压缩包'],
      ['file/hex', '十六进制编辑器'],
      ...taskLinks(['inspect']),
    ]),
    section('audio', '声音与音乐', '频谱、音高、乐器、MIDI 与标签', [
      ['audio', '音频与音乐'],
      ['audio/signal', '声音与频谱'],
      ['audio/music', '乐理与 MIDI'],
      ['audio/play', '乐器模拟'],
      ...taskLinks(['audio']),
    ]),
    section(
      'file-compression',
      '压缩、校验与哈希',
      '压缩包、摘要、校验和与相似哈希',
      taskLinks(['compression', 'hashes']),
    ),
    section('video', '视频、动画与三维模型', '视频与音轨处理、动图拆帧与三维模型观察', [
      ['video', '视频处理'],
      ...taskLinks(['media']),
      nativeLink('model'),
    ]),
  ],
  other: [
    section('pipeline', 'CyberChef 完整处理链', '配方、分支、循环与保留操作', [
      ['cyberchef', 'CyberChef 完整处理链'],
    ]),
    section('programming', '代码与计算模型', '代码运行、图灵机与单步执行', [
      ['code', '代码运行'],
      nativeLink('turing'),
    ]),
    section('logic', '纸笔逻辑', '网格题型、约束与答案提取', [['paper', '纸笔解题']]),
    section('coordinates-time', '坐标与时间换算', '坐标、距离、时间戳与时区', [
      nativeLink('coordinates'),
      ...taskLinks(['time']),
    ]),
    section('network', '网址与网络查询', '网址解析、IP 表示与主动网络查询', [
      ['networklab', '网络数据'],
      ...taskLinks(['network']),
    ]),
    section('maths', '数学与科学计算', '综合计算、函数绘图、生活计算与生物序列处理', [
      nativeLink('qalculate'),
      nativeLink('function-plot'),
      ['mathlab', '数值工具'],
      ...taskLinks(['maths', 'units']),
      ['sequence', '蛋白质与核酸序列'],
    ]),
    section('unit-conversion', '单位换算', '按学科选择物理量、原单位与目标单位', [
      ['unitconvert', '单位换算', UNIT_DISCIPLINES.map((d) => d.title).join('、')],
    ]),
    section('simulation', '交互模拟', '生命游戏、魔方与状态演示', [
      nativeLink('life'),
      ['cube', '魔方模拟'],
    ]),
    section('boards', '棋谱复盘', '围棋、国际象棋与棋谱分支', [
      nativeLink('go'),
      ['chess', '国际象棋复盘'],
    ]),
  ],
};
appendNativePages(Object.values(definitions).flat(), NATIVE_TASKS);
// Learning groups follow the original subject categories instead of maintaining
// a second taxonomy. Function lessons themselves are registered from the cited content model.
definitions.knowledge = capabilityCategories
  .filter((category) => category.id !== 'knowledge')
  .map((category, index) =>
    section(
      'learn-' + category.id,
      category.title + '知识',
      '每项功能的具体规则、步骤、实例与原始依据',
      [
        [
          index ? 'knowledge/' + category.id : 'knowledge',
          index ? category.title + '知识' : '科普阅读',
        ],
      ],
    ),
  );
export const toolGroups = capabilityCategories.map((category) => ({
  ...category,
  sections: definitions[category.id],
  items: definitions[category.id].flatMap((item) => item.items),
}));
const groupIcons = {
  characters: 'basics',
  encoding: 'encoding',
  communication: 'symbols',
  'game-scripts': 'symbols',
  'special-encoding': 'encoding',
  classical: 'crypto',
  modern: 'crypto',
  authentication: 'crypto',
  'cipher-analysis': 'analysis',
  'text-language': 'textlab',
  formats: 'datalab',
  world: 'countries',
  sky: 'astronomy',
  matter: 'chemistry',
  'characters-reference': 'unicode',
  technical: 'it-reference',
  'language-reference': 'hanzi',
  'image-stego': 'analysis',
  image: 'image',
  files: 'file',
  'file-compression': 'file',
  audio: 'audio',
  video: 'video',
  boards: 'go',
  logic: 'paper',
  simulation: 'life',
  programming: 'code',
  maths: 'mathlab',
  'unit-conversion': 'mathlab',
  'coordinates-time': 'coordinates',
  network: 'networklab',
  pipeline: 'cyberchef',
  ...Object.fromEntries(
    capabilityCategories
      .filter((category) => category.id !== 'knowledge')
      .map((category) => ['learn-' + category.id, category.icon]),
  ),
};
export const capabilityGroupDefinitions = toolGroups.flatMap((category) =>
  category.sections.map((section) => ({
    id: section.id,
    category: category.id,
    title: section.name,
    hint: section.hint,
    icon: groupIcons[section.id],
  })),
);
// A root tool is registered once; subroutes stay searchable compatibility links.
export const toolPages = [
  ...new Map(
    toolGroups.flatMap((group) =>
      group.sections.flatMap((section) =>
        section.items
          .filter(([route]) => !route.includes('/'))
          .map(([route, title]) => [route, { route, title, group: group.id, where: section.name }]),
      ),
    ),
  ).values(),
];
export const notebookViews = [
  { id: 'notes', route: 'notebook', title: '笔记' },
  { id: 'mindmap', route: 'notebook/mindmap', title: '思维导图' },
  { id: 'whiteboard', route: 'notebook/whiteboard', title: '线索白板' },
];
export const notebookViewForRoute = (path) =>
  notebookViews.find((view) => view.route === path || (view.id !== 'notes' && view.id === path));
export const sitePages = [
  { route: 'home', title: '首页' },
  {
    route: 'notebook',
    title: '笔记本',
    aliases: ['笔记', '脑图', '思维导图', '白板', '线索白板', 'Excalidraw', 'Mind Elixir'],
  },
  ...GUIDE_PAGES,
  { route: 'about', title: '关于' },
  { route: 'settings', title: '设置' },
];
