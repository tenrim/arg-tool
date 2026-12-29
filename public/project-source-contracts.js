import { FILE_TASKS } from './file-workbench/catalog.js';
import { ANALYSIS_SOURCES } from './clue-analysis/sources.js';
import { FUN_SOURCES } from './fun-tools/sources.js';
import { CODEC_SOURCES } from './puzzle-codecs/sources.js';
import { SERVER_LANGUAGES } from './coderunner/server-catalog.js';
import { serverLanguageSources } from './coderunner/sources.js';
import { FORENSICS_TASKS } from './forensics/catalog.js';
import { forensicSources, APERI_SOURCE } from './forensics/sources.js';
import { PRACTICAL_TASKS } from './practical/catalog.js';
import { UNIT_DISCIPLINES } from './capabilities/unit-catalog.js';
import { COMPLETION_SOURCES } from './completion/sources.js';
// Actual integrated dependencies, separate from reference documents and engines.
// Every new task must declare sources explicitly, including [] for original code.
import { REFERENCE_TOOLS, referenceToolSources } from './reference/catalog.js';
const cipher = 'https://github.com/philippica/cipher_machine';
const chinese = 'https://github.com/philippica/ChinesePuzzleTool';
const elements = 'https://github.com/Bowserinator/Periodic-Table-JSON';
const quickjs = 'https://github.com/justjake/quickjs-emscripten';
const pngRoles = {
  'https://github.com/photopea/UPNG.js': '共享图片输入读取 PNG 时逐行还原滤波后的原始像素。',
  'https://github.com/nodeca/pako': '对 PNG 的压缩图像数据进行有界解压校验和解码。',
};
const pngSources = Object.keys(pngRoles);
const tiffRole = {
  'https://github.com/gchq/CyberChef': '读取经典 TIFF 时，在本机将首图解码为 PNG 像素。',
};
const sharedImageRoles = { ...pngRoles, ...tiffRole };
const sharedImageSources = Object.keys(sharedImageRoles);
const entry = (id, panel, urls, roles = {}) => [
  'native:' + id,
  Object.freeze({ panel, urls: Object.freeze(urls), roles: Object.freeze(roles) }),
];
const classical = [
  'playfair',
  'adfgx',
  'adfgvx',
  'trifid',
  'autokey',
  'beaufort',
  'columnar',
  'nihilist',
];
const numbers = ['integer'];
const codeProjects = {
  brainfuck: ['https://github.com/nilaymaj/esolang-park', 'Brainfuck 的真实执行、纸带与单步引擎。'],
  ook: [
    'https://github.com/nilaymaj/esolang-park',
    'Ook! 语法经本站适配后交给 Brainfuck 执行、纸带与单步引擎。',
  ],
  befunge: ['https://github.com/nilaymaj/esolang-park', 'Befunge-93 二维指针、栈与单步执行引擎。'],
  deadfish: ['https://github.com/nilaymaj/esolang-park', 'Deadfish 真实指令执行与单步状态引擎。'],
  whitespace: [
    'https://github.com/susisu/Whitespace-JS',
    'Whitespace 执行引擎，含原 loquat 与 co 依赖许可。',
  ],
  malbolge: ['https://github.com/zb3/malbolge-vm', 'Malbolge 虚拟机与单步状态。'],
  python: [
    'https://github.com/pyodide/pyodide',
    '本地 Python 标准库运行，含 CPython 及其独立历史许可。',
  ],
  javascript: [quickjs, '独立 QuickJS 虚拟机执行 JavaScript，不使用网页宿主执行用户代码。'],
  lua: ['https://github.com/ceifa/wasmoon', '本地 Lua 运行包，含 Lua 核心许可。'],
  sql: [
    'https://github.com/sql-js/sql.js',
    '本地 SQLite 查询与数据库导入导出，保留 SQLite 公有领域声明。',
  ],
};
export const TASK_PROJECT_SOURCES = Object.freeze(
  Object.fromEntries([
    ...Object.entries(FUN_SOURCES).map(([id, urls]) => entry(id, id, urls)),
    ...Object.entries(CODEC_SOURCES).map(([id, urls]) => entry(id, id, urls)),
    ...FORENSICS_TASKS.map((t) =>
      entry(t.id, t.id, forensicSources(t), {
        ...(t.engine === 'image-survey' ? tiffRole : {}),
        [APERI_SOURCE]: '固定版本的单项分析器与结果适配，不调用官网自动扫描。',
        [t.url]: t.description,
        'https://github.com/101arrowz/fflate': '将完整结果文件在浏览器内打包下载。',
      }),
    ),
    entry('cipher-detect', 'analysis', ANALYSIS_SOURCES),
    entry('function-plot', 'function-plot', []),
    entry(
      'character-tables',
      'character-tables',
      ['https://github.com/unicode-org/unicodetools', 'https://github.com/unicode-org/cldr-json'],
      {
        'https://github.com/unicode-org/unicodetools':
          'Unicode 17.0.0：完整选定文字系统的 Script／Script_Extensions、标准名称与码点；保留全部现代韩文音节及完整 DerivedNumericValues 数值字符，精确保留整数与分数值。',
        'https://github.com/unicode-org/cldr-json':
          'CLDR 48.2.0：ja、ko、el、ru、he、ar、th、hi 的完整主字符、辅助字符及索引集合；日语汉字与韩语汉字限于这些集合。',
      },
    ),
    entry('braille', 'symbols', ['https://github.com/kfarnung/puzzle-lib'], {
      'https://github.com/kfarnung/puzzle-lib':
        '复用六点盲文字母映射；字符按键仅列 A–Z 与数字标记，逐点输入仍保留全部六点组合，两种方式共用选择。',
    }),
    ...FILE_TASKS.map((t) =>
      entry(t.id, t.id, ['https://github.com/101arrowz/fflate'], {
        'https://github.com/101arrowz/fflate':
          '复用固定 fflate 0.8.3，读取 ZIP 内文件或打包批量处理结果。',
      }),
    ),
    ...PRACTICAL_TASKS.map((t) =>
      entry(
        t.id,
        t.id,
        ['geometry', 'bmi'].includes(t.id)
          ? [
              'https://github.com/Qalculate/libqalculate',
              'https://gmplib.org/',
              'https://www.mpfr.org/',
              'https://gitlab.gnome.org/GNOME/libxml2',
              'https://github.com/emscripten-core/emscripten',
            ]
          : ['meeting', 'countdown'].includes(t.id)
            ? [
                'https://www.iana.org/time-zones',
                'https://github.com/python/tzdata',
                'https://github.com/unicode-org/cldr-json',
                'https://github.com/nk2028/opencc-js',
              ]
            : [],
        {
          'https://github.com/Qalculate/libqalculate':
            t.id === 'bmi'
              ? '使用完整内核的 BMI 函数及原生长度、质量单位定义。'
              : '使用完整内核的几何函数与任意精度表达式计算。',
          'https://www.iana.org/time-zones':
            '用固定完整 TZif 资料解析所选日期的真实偏移、跳时和回拨；未来规则为快照预测。',
        },
      ),
    ),
    ...UNIT_DISCIPLINES.map((d) =>
      entry(
        'units-' + d.id,
        'unitconvert',
        [
          'https://github.com/Qalculate/libqalculate',
          'https://gmplib.org/',
          'https://www.mpfr.org/',
          'https://gitlab.gnome.org/GNOME/libxml2',
          'https://github.com/emscripten-core/emscripten',
        ],
        {
          'https://github.com/Qalculate/libqalculate':
            '按当前学科提供完整随包单位定义、前缀和真实换算；货币为固定快照。',
        },
      ),
    ),
    entry('chemistry', 'chemistry', [elements], {
      [elements]: '完整 118 元素数据与全部原始字段。',
    }),
    entry('chemistry-formula', 'chemistry', [elements], {
      [elements]:
        '完整 118 元素的原子量、符号和中文名称，用于摩尔质量、原子数及质量占比；语法解析与计数为本站实现。',
    }),
    entry('chemistry-molecule', 'chemistry', ['https://github.com/rdkit/rdkit']),
    entry('qalculate', 'qalculate', [
      'https://github.com/Qalculate/libqalculate',
      'https://gmplib.org/',
      'https://www.mpfr.org/',
      'https://gitlab.gnome.org/GNOME/libxml2',
      'https://www.gnuplot.info/',
      'https://github.com/emscripten-core/emscripten',
    ]),
    ...COMPLETION_SOURCES.map(([id, urls]) => entry(id, id, urls)),
    entry(
      'video-animation',
      'video',
      [
        'https://github.com/matt-way/gifuct-js',
        'https://github.com/photopea/UPNG.js',
        'https://github.com/matt-way/jsBinarySchemaParser',
        'https://github.com/nodeca/pako',
        'https://github.com/101arrowz/fflate',
      ],
      {
        'https://github.com/101arrowz/fflate':
          '完整动画 ZIP 打包，保存全部原始帧、合成帧、参数和原文件。',
      },
    ),
    ...[
      'concat',
      'replace-audio',
      'crop',
      'detect',
      'segments',
      'sync',
      'channels',
      'clip',
      'mute',
      'resize',
      'rotate',
      'speed',
      'subtitle',
      'inspect',
      'capabilities',
    ].map((mode) => entry('video-' + mode, 'video', ['https://github.com/ffmpegwasm/ffmpeg.wasm'])),
    entry('video-native', 'video', ['https://github.com/ffmpegwasm/ffmpeg.wasm'], {
      'https://github.com/ffmpegwasm/ffmpeg.wasm':
        '固定本地 FFmpeg 核心的原生命令、格式、编解码器、滤镜及完整帮助；只处理显式选择的本机文件。',
    }),
    entry('radix', 'basics', []),
    entry('image-steg', 'image', ['https://github.com/Ge0rg3/StegOnline', ...sharedImageSources], {
      ...sharedImageRoles,
      'https://github.com/Ge0rg3/StegOnline':
        '浏览器内多位隐写提取、原生数据与图像嵌入、完整调色板及 RGBA 导出。',
    }),
    ...REFERENCE_TOOLS.map((tool) => {
      const sources = referenceToolSources(tool);
      return entry(
        tool.id,
        tool.id,
        sources.map(([, url]) => url),
        Object.fromEntries(sources.map(([, url, role]) => [url, role])),
      );
    }),
    entry('it-ports', 'it-reference', [
      'https://www.iana.org/protocols',
      'https://github.com/nk2028/opencc-js',
    ]),
    entry('it-http', 'it-reference', [
      'https://www.iana.org/protocols',
      'https://github.com/mdn/translated-content',
      'https://github.com/nk2028/opencc-js',
    ]),
    entry('it-formats', 'it-reference', [
      'https://www.iana.org/protocols',
      'https://github.com/jshttp/mime-db',
      'https://github.com/mdn/translated-content',
      'https://github.com/nk2028/opencc-js',
    ]),
    entry('it-domains', 'it-reference', [
      'https://github.com/publicsuffix/list',
      'https://github.com/nk2028/opencc-js',
    ]),
    entry('cod', 'cod', ['https://www.crystallography.net/cod/']),
    entry('pubchem', 'pubchem', ['https://pubchem.ncbi.nlm.nih.gov/']),
    entry('placenames', 'placenames', ['https://dmfw.mca.gov.cn/']),
    entry('zdic', 'zdic', ['https://www.zdic.net/']),
    entry('cnkgraph', 'cnkgraph', ['https://cnkgraph.com/']),
    entry('pokewiki', 'pokewiki', ['https://wiki.52poke.com/']),
    entry('oeis', 'oeis', ['https://oeis.org/'], {
      'https://oeis.org/':
        '主动联网查询得到的 OEIS 数列条目数据与元数据；经本站服务器转发，未打包离线数列库或 OEIS 软件引擎。',
    }),
    entry('timezones', 'timezones', [
      'https://www.iana.org/time-zones',
      'https://github.com/python/tzdata',
      'https://github.com/unicode-org/cldr-json',
      'https://github.com/nk2028/opencc-js',
    ]),
    entry('constellations', 'constellations', [
      'https://iauarchive.eso.org/public/themes/constellations/',
      'https://github.com/nk2028/opencc-js',
    ]),
    entry('eclipses', 'eclipses', [
      'https://eclipse.gsfc.nasa.gov/',
      'https://github.com/nk2028/opencc-js',
    ]),
    entry('birds', 'birds', [
      'https://www.avilist.org/checklist/v2025b/',
      'https://www.worldbirdnames.org/new/ioc-lists/master-list-2/',
      'https://github.com/unicode-org/cldr-json',
      'https://github.com/nk2028/opencc-js',
    ]),
    entry('classical-music', 'classical-music', [
      'https://openopus.org/',
      'https://www.wikidata.org/',
      'https://github.com/nk2028/opencc-js',
    ]),
    entry(
      'image-barcode',
      'image',
      [
        'https://github.com/Sec-ant/zxing-wasm',
        'https://github.com/zxing-cpp/zxing-cpp',
        ...sharedImageSources,
      ],
      {
        'https://github.com/Sec-ant/zxing-wasm':
          '本地 WASM 多制式条码读取接口；输入为原始图片或明确选择的当前视图像素。',
        'https://github.com/zxing-cpp/zxing-cpp': '实际二维码与条形码定位、纠错和内容解码核心。',
        ...sharedImageRoles,
      },
    ),
    entry(
      'image-qr',
      'image',
      [
        'https://github.com/Merricx/qrazybox',
        'https://github.com/cozmo/jsQR',
        ...sharedImageSources,
      ],
      {
        'https://github.com/Merricx/qrazybox':
          '二维码结构、格式、RS 错误／擦除恢复、码字编辑、解除掩码与填充恢复。',
        'https://github.com/cozmo/jsQR': '本地 Worker 中的二维码定位、纠错与修复矩阵解码。',
        ...sharedImageRoles,
      },
    ),
    ...Object.entries(codeProjects).map(([language, [url, role]]) =>
      entry(language === 'brainfuck' ? 'code' : 'code-' + language, 'code', [url], { [url]: role }),
    ),
    ...Object.entries(SERVER_LANGUAGES).map(([id, language]) =>
      entry(
        'code-' + id,
        'code',
        serverLanguageSources(id),
        Object.fromEntries(
          serverLanguageSources(id).map((url) => [
            url,
            url === language.url
              ? `${language.name} 的服务器隔离编译／执行环境；只在明确提交后处理代码与标准输入。`
              : `${language.name} 程序实际使用的服务器运行时及标准库。`,
          ]),
        ),
      ),
    ),
    ...classical.map((id) => entry('classical-' + id, 'classical-' + id, [])),
    ...numbers.map((id) =>
      entry('number-' + id, 'number-' + id, ['https://github.com/alpertron/calculators']),
    ),
    entry('morse-audio', 'morse', ['https://github.com/ggerganov/ggmorse']),
    entry('score', 'score', [
      'https://github.com/paulrosen/abcjs',
      'https://github.com/Tonejs/Midi',
    ]),
    entry('element-spelling', 'element-spelling', [elements], {
      [elements]: '118 个元素的符号、原子序数与名称数据；拆分与计数由本站实现。',
    }),
    entry('element-words', 'element-spelling', [elements, cipher], {
      [elements]: '完整 118 元素数据，用于校验单词的元素符号组成。',
      [cipher]: '用于元素单词筛选的完整英文词库。',
    }),
    entry('stroke-endpoints', 'stroke-endpoints', [chinese]),
    ...['sudoku', 'magicSquare', 'mine', 'nonogram', 'drop', 'custom'].map((id) =>
      entry('hunt-constraints-' + id, 'hunt-constraints', [cipher], {
        [cipher]: '原始中文规则解析、约束传播与搜索引擎，以及单词约束使用的完整词库。',
      }),
    ),
    entry('dictionary-substitution', 'dictionary-substitution', [cipher], {
      [cipher]: 'SubstitutionSolver 字典约束替换求解器、完整词库与词类数据。',
    }),
    ...['qwerty', 'ninekey'].map((id) =>
      entry('keyboard-' + id, 'keyboard', [cipher], {
        [cipher]: '完整 12 行键盘与符号映射模板，以及实际转换参数。',
      }),
    ),
    ...[
      'words',
      'words-wildcard',
      'words-letters',
      'words-regex',
      'words-fuzzy',
      'words-contains',
      'word-grid',
      'word-boggle',
    ].map((id) =>
      entry(id, 'words', [cipher], {
        [cipher]: '真实查词与网格搜词算法、完整六类英文词库及词类数据。',
      }),
    ),
    entry('words-code', 'words', [cipher, quickjs], {
      [cipher]: '完整六类英文词库与词类数据。',
      [quickjs]: '在独立受限环境执行用户查词谓词，不在网页宿主中执行代码。',
    }),
    entry('words-chinese', 'words', [chinese], {
      [chinese]: '原始中文条件查询、完整词语与成语库、字属性、部件与拼音数据。',
    }),
  ]),
);
export const OPERATION_PROJECT_SOURCES = Object.freeze({
  'Parse QR Code': Object.freeze({
    panel: 'image',
    urls: Object.freeze(['https://github.com/gchq/CyberChef', ...pngSources]),
    roles: Object.freeze({
      'https://github.com/gchq/CyberChef': '当前二维码识别操作的官方本地处理引擎。',
      ...pngRoles,
    }),
  }),
});
export const NOTEBOOK_PROJECT_SOURCES = Object.freeze([
  'https://github.com/Vanessa219/vditor',
  'https://github.com/88250/lute',
  'https://github.com/cure53/DOMPurify',
  'https://github.com/KaTeX/KaTeX',
  'https://github.com/highlightjs/highlight.js',
  'https://github.com/mermaid-js/mermaid',
  'https://github.com/apache/echarts',
  'https://github.com/markmap/markmap',
  'https://github.com/adrai/flowchart.js',
  'https://github.com/mdaines/viz.js',
  'https://github.com/wavedrom/wavedrom',
  'https://github.com/paulrosen/abcjs',
  'https://github.com/reymond-group/smilesDrawer',
]);
