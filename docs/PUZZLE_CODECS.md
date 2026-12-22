# 游戏文字与谜题、特色编码与自定义字表

## 独立入口与使用

目录位于「编解码与加解密」。`#browse/codec/game-scripts` 包含 8 项，`#browse/codec/special-encoding` 包含 17 项。每项都能独立使用、按方向搜索、打开示例和查看相关科普，计算在浏览器中完成。服务端不用安装引擎，图片、文件和字表不会为转换而上传。

| 工具 | 读写约定 |
| --- | --- |
| Noita 眼睛谜题 | 可从 9 组原题、眼睛按钮、0～4 数字行、三角形编号或截图开始。载入只填题面，点击转换才显示文字。编号、行长、错位和缺字可逐行核对，保留空格。可按指定宽度重排并导出 PNG、SVG 和逐步记录。 |
| Noita 普通符文 | 5 × 6 点阵，按对应字形点选，支持英文字母、数字和字表中的符号。 |
| FEZ 文字与数字 | 右起竖读或横读。保留 K/Q、U/V 的两种可能，支持 3～7 的异形数字与按键图案的两个方向。 |
| TUNIC 符文、TUNIC 音乐语言 | 共用音素对照。输入英语音标、组合笔画或录入分组音名和相对音级。结果包括发音、笔画、琶音、图案及合成试听。转写以实际发音为准。 |
| Minecraft 标准银河字母 | 7 × 7 点阵、近似字形、私用区三种表示法。附魔内容不会由装饰性字母推断。 |
| D’ni 数字系统 | 点选图形、读取 25 进制位值及交叉符号，整数按 BigInt 计算。 |
| 动物井动物笛 | 八方向、数字、音名转换，支持低八度、升半音、休止、试听及 WAV。 |
| Base128、Base122 | Base128 区分 rpuntaie 分块字表与文件、code4fukui 转义、bddjr 七位和模板文本。自动比较列出不同的字节结果。Base122 单独处理保留字符和短尾。 |
| Base16384、Base32768、Base2048 | 分别校验 14 位、15 位、11 位分组和各自的末组规则。保留整组长度标志的兼容选项。 |
| Ecoji、Base256Emoji、Emoji 变体选择符编码 | Ecoji 区别 V1/V2，Base256Emoji 可以处理未带前缀的字节图标。变体选择符可分段、合并、跳过载体自带的选择符。 |
| 六十四卦编码、核心价值观编码、百家姓编码、中文电码字符编码 | 分别提供爻位和文王序、词组余数前缀、直接映射和百分号转义、中文电码与 Base32 组合。 |
| 自定义 Base-N 编码 | 单字符、字素、逐行词组。支持字符频数、按顺序提取或粘贴字表、固定位分组、整体进制、逐字节、反向字表、低位优先、自定义填充与分隔符。 |
| Base64／Base32 填充位检查 | 支持标准、URL 安全和 Base32 Hex 等四种形式。逐段给出空余位、整字节和残余位，可写入、导出规范编码和提取字节。 |
| Proquint、Multibase、Base36 字节编码 | Proquint 读写 16 位一组的数据、整型和 IPv4。Multibase 有 25 个可选前缀，保留前导零。Base36 字节形式与普通数值进制换算分开。 |

### Noita 图像与原题

先检查期望的输入。选择原题会填入对照行长，按「载入所选原题」才覆盖当前输入。直接拖入 PNG、JPEG 或 WebP 时会保留当前文字，显示预览和识别设置。自动模式按轮廓检测两行以上的像素阵列。首行至少两只眼睛，支持原尺寸、等比例整数倍放大及 6 或 7 像素行距。上下排列的多组图可以选组。自动模式不读取原题数据来补齐未知眼睛。识别后的问号表示未判明方向，手动修正再转换。

手动网格可指定四边裁切、行长和明暗。本站的导出图需选「本站导出的图案」并提供行长。非整数缩放、背景干扰、透视和重度压缩均可能造成错位。公开文字表有未确定的位置，遇到这些位置报告对应组号。未预填原文，亦不猜测未收录字符。

### 边界

- 文件输入至多 4 MiB，字节编解码一般最多编码 1 MiB、读取 4 Mi 个编码字符，整体大整数转换限制为 64 KiB。单独的眼睛截图上限 16 MiB、1600 万像素。WAV 合成上限五分钟，图案和转换记录独立于音频生成。
- 输入文字可选 UTF-8、GBK、UTF-16 LE/BE、Latin-1，原字节使用文件、十六进制、Base64 或二进制输入。对限定字符范围的格式按自身规则处理。长结果预览节制，下载和复制取完整值。不可打印的字节显示十六进制，原文件可直接下载。宽于 8 位的自定义分组若有两种可能的字节长度，需填写原字节数。
- 未知字表、校验失败、缺少数据和空结果有分别的反馈。模板字符串只解析约定的字面转义。文本线索只接收文字，转换工具不依赖分析入口或解锁状态。

## 代码与数据归属

- `public/puzzle-codecs/catalog.js` 是目录来源。`page.js` 注册工具面板，首次访问才载入 `workbench.js`。使用 `public/ui/conversion.js:62` 的 ConversionWorkbench、`public/fun-tools/client.js:5` 的 createJob、`public/result-recording.js:6` 的 resultRecording。输入变更和停止使上一次运行失效，离开时取消在途任务、停止播放，保留已完成的结果。
- `engine.js` 为统一入口。`eyes.js`、`eye-image.js`、`glyphs.js`、`dni.js`、`trunic.js`、`music.js` 实现游戏规则。`conversion.js` 管理源字节及结果，`byte-engine.js` 调度各个独立格式。`../vendor/puzzle-codecs/tables/` 只放字表和原题数据。`drawing.js` 只从受限的点阵和坐标绘图。
- `public/clue-analysis/codec-adapters.js` 和 `public/round1/analysis-conditions.js` 分别注册候选和已知条件，入口共用 `options.js` 和 `form.js`。`recognition.js` 做形状判断，`clue.js` 委托同一转换器。仅把输入和参数在内存中交给具体工具。参见 [文本线索分析](CLUE_ANALYSIS.md)。
- 文章源在 `content/knowledge/game-scripts/`、`content/knowledge/special-encoding/`。各文章分别列明格式定义、例子及实现位置。项目与授权登记在 `sources.js`、`public/licenses/puzzle-codecs/`。修改后分别运行 `npm run build:knowledge` 与 `npm run build:ui` 更新对应生成物。

## 参考记录

本地归属核对以仓库 `7657f180fb7156c8c074ad3ee54c26dd09ff66e7` 及工作区原有修改为起点。参考库本地 CyberChef `11b86fecdb5d8f6244cf931e1f87cec887ec1f1f` 的 `src/core/operations/ToBase64.mjs:13,41` 用于核对现有 Base64 操作边界。新格式与填充位报告没有替换原操作。

| 来源 | 固定版本与位置 | 使用范围 |
| --- | --- | --- |
| Amon0x/noita-eyes | [`eyes.txt#L1-L103`](https://github.com/Amon0x/noita-eyes/blob/0cf7ebf401bc13a7921bc226ffd2c1c6c142a9e4/eyes.txt#L1-L103) | 原题数列，另见同提交 solution.md 第 13～25、82～106、123～149 行。只使用公开游戏规则与原题数据，未移植上游程序。 |
| TakWolf-Deprecated/fez-pixel-font | [`assets/glyphs`](https://github.com/TakWolf-Deprecated/fez-pixel-font/tree/79489663f3c69d0548ebcd164233b7574672a094/assets/glyphs) | 字母和数字的像素转写，使用 CC0 图形数据，不引入字体或构建代码。 |
| KonoTyran/KonoTyran.github.io | [`js/core.js#L17-L30`](https://github.com/KonoTyran/KonoTyran.github.io/blob/260c088bf7dc2c3d7ee210ddee20233c8bd6a62e/js/core.js#L17-L30) | 音位和笔画，另见第 198～227、328～475 行。按 Bunkle 对照表核对音高，保留 /ʒ/。 |
| standardgalactic/sga-encoder | [`index.js#L1-L91`](https://github.com/standardgalactic/sga-encoder/blob/310a70f19507bfd91a2041d2f0caba81a5a84d4d/index.js#L1-L91) | 私用区字母约定，显示点阵在本站绘制。 |
| rpuntaie/base128 | [`base128/base128.py#L130-L158`](https://github.com/rpuntaie/base128/blob/11adfaf80a913bbf6959c05e0700417e1d036384/base128/base128.py#L130-L158) | 三种字表，另见第 241～276、323～346 行的分块和单字节文件写法。 |
| code4fukui/Base128 | [`Base128.js#L1-L118`](https://github.com/code4fukui/Base128/blob/a75829e90ede9625942211baff03abbb6307f51f/Base128.js#L1-L118) | 特殊字符和末尾转义。 |
| bddjr/base128 | [`src/pure.mjs#L16-L218`](https://github.com/bddjr/base128/blob/5d2c673cc406e383f776c6d8aa61d119e692a6d3/src/pure.mjs#L16-L218) | 七位 ASCII 与第 228 行起的模板转义。只读取指定的字面语法。 |
| kevinAlbs/Base122 | [`base122.js#L28-L111`](https://github.com/kevinAlbs/Base122/blob/b62945c2733fa4da8792a1071e40a8b326e8dd1b/base122.js#L28-L111) | 六个保留字符，另见第 185 行起的读回约定。 |
| fumiama/base16384 | [`README.md#L8-L19`](https://github.com/fumiama/base16384/blob/81898adfb76a451fd461b2098385b71ae3db1787/README.md#L8-L19) | 14 位、余数和示例，独立实现。另支持 shigma 的整组结束标志。 |
| qntm/base2048 | [`src/index.js#L11-L15`](https://github.com/qntm/base2048/blob/a78a9d04e9f04a7e071d26d6b56b9b985a7b588b/src/index.js#L11-L15) | 3.0.0，11 位主表和短尾表。 |
| qntm/base32768 | [`src/index.js#L11-L15`](https://github.com/qntm/base32768/blob/643bc7b8a30de1253bb35ec321c0835a9da5238e/src/index.js#L11-L15) | 5.0.1，15 位主表和短尾表。 |
| keith-turner/ecoji | [`docs/encoding.md#L1-L61`](https://github.com/keith-turner/ecoji/blob/4fa89caba4061009a0398db6916fadf4ace3b109/docs/encoding.md#L1-L61) | V1、V2 两份 emojisV*.txt 顺序及 v2/mapping.go 第 7～11 行的短尾。 |
| multiformats/js-multiformats | [`src/bases/base256emoji.ts#L3`](https://github.com/multiformats/js-multiformats/blob/aeec6f760f2c2c539093651833cc7a3fa4beef14/src/bases/base256emoji.ts#L3) | 14.0.8，按码点映射单字节。 |
| multiformats/multibase | [`multibase.csv#L2-L30`](https://github.com/multiformats/multibase/blob/d7406cdea189b82a0b3937f5737b440f5fa92f92/multibase.csv#L2-L30) | 核对前缀和名称，同时对照 tests 中四组 CSV。 |
| paulgb/emoji-encoder | [`app/encoding.ts#L11-L61`](https://github.com/paulgb/emoji-encoder/blob/495fa23c979ed8f8ada66f5432ebd50fceed5cc2/app/encoding.ts#L11-L61) | 两段变体选择符范围。 |
| qntm/hexagram-encode | [`src/index.js#L1-L26`](https://github.com/qntm/hexagram-encode/blob/808ffd1853dfb83f4350450167f8f9c937fc9a4d/src/index.js#L1-L26) | 爻位顺序和填充。 |
| wuyr/HexagramDecoder | [`app/src/main/java/com/wuyr/hexagram/Hexagram.kt#L97-L227`](https://github.com/wuyr/HexagramDecoder/blob/6f6c957fabc49be4d6501ab3c9d7f1943b4c465d/app/src/main/java/com/wuyr/hexagram/Hexagram.kt#L97-L227) | 文王序与异体卦名。 |
| mondain-dev/ccc-cipher | [`Base32CJK.py#L9-L78`](https://github.com/mondain-dev/ccc-cipher/blob/c7fb1327db5505f4f5e0a2226fa622877b18d747/Base32CJK.py#L9-L78) | CCC_Unicode.csv 对应关系，双字符和末单字符分组。 |

其余规则对照 [dCode 的 Noita 字表](https://www.dcode.fr/noita-alphabet)、[Noita 社区原图](https://noita.wiki.gg/wiki/Eye_Messages)、[FEZ 方块与字形](https://www.dcode.fr/fez-alphabet)、[Tuneic 音位图](https://tunic.wiki/uploads/images/gallery/2025-02/scaled-1680-/tuneic-reference-sheet.png)、[D’ni 位值](https://dnidesk.mystlibrary.org/math1.html)、[动物笛](https://animalwell.wiki.gg/wiki/Animal_flute)、[Proquint 原文](https://arxiv.org/html/0901.4016)、[RFC 4648 第 3.5 节](https://www.rfc-editor.org/rfc/rfc4648#section-3.5)、[字素边界](https://www.unicode.org/reports/tr29/)、[核心价值观编码](https://github.com/sym233/core-values-encoder)和[姓氏对应表](https://gist.github.com/RockmanJim/e9b3705557c1519331fb5de16300bf1e)。按规则独立编写的转换不引入这些网站的运行时代码。

### 本地读取、交接与授权边界

- 本地归属核对沿用上述工作区版本。输入快照参照 `public/basics/session.js:149–190`、`public/chef-tools/task-view.js:721–745`。非游戏编码接受最新兼容输入，保留文件、结果字节及编辑前的 CRLF。文件选择不进入参数记忆和预设。Noita 截图面板与普通文件框指向同一个图片入口时只派发一次。
- `byte-io.js` 只处理输入和结果的字节表现形式，`units.js` 对字表按码点、字素或非空行计数。普通编码界面不会预载游戏组件或大字表。反向示例用原工作线程生成，和正式运行共用取消与失效机制。页面使用透明图形，下载使用白底。
- 字节中间结果参照上述 CyberChef 提交的 `src/core/operations/FromBase64.mjs:26,138–141` 和本站 `public/clue-analysis/puzzle-worker.js:44–53`。保留原字节以供后续解压和字符集读取。
- 动物笛可直接读 R、DR、D、DL、L、UL、U、UR，带八度的音名另按音高解析。FEZ 方块接受上下左右及英文方向词。TUNIC 的 car 记为 /ɑɹ/，兼容 /ɑː/ 和 /ɑːɹ/。相对音级兼容直撇号、弯撇号和高音符号 ′。
- [登记表说明](https://github.com/multiformats/multibase/blob/d7406cdea189b82a0b3937f5737b440f5fa92f92/README.md#license)第 221–225 行标注文档 CC BY-SA 3.0、代码 MIT。本站按成对前缀严格检查十六进制、Base32、Base32hex 及 Base36 正文大小写，严于登记表允许的部分宽松读法。Base45 只去除包围整段输入的空白，保留内部空格。Base256Emoji 字表采用 [js-multiformats 上游](https://github.com/multiformats/js-multiformats/blob/aeec6f760f2c2c539093651833cc7a3fa4beef14/LICENSE) 提供的 Apache-2.0，另附独立许可文本。材料与参考分列于 [第三方说明](../THIRD_PARTY.md)。

## 验收

- `node --test tests/puzzle-codecs.test.mjs tests/puzzle-scripts.test.mjs tests/capabilities.test.mjs tests/clue-analysis.test.mjs` 检查固定向量、全字节、原题行列、音位、错误边界和手动条件。
- `node scripts/browser-puzzle-codecs.mjs` 在独立 Chromium 中点击页面按钮，校验正反向、文件拖放、笔记实际写入、截图、字节下载、音频、停止、窄屏及线索回填。`CHROMIUM_PATH` 可指定本机浏览器。
- 外部图像人工复核可用 Noita Wiki 的 `East1.png`、`1x-eyes-east.png` 和 `1x-eyes-west.png`。按自上向下第 1～5 和 1～4 组分别读取并对照 E1～E5、W1～W4。仓库未收录第三方截图，无需联网跑单测。
