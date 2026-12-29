# 字词、读音和符号录入

## 英文查词和网格

- 单词通配和两词拼接使用相同的符号约定。小写字母和方括号字符组用于指定字母，`#` 和 `?` 各占一位，重复的大写字母代表相同的字母，`*` 可以匹配零个或多个字母。两词拼接时，`*` 可以同时覆盖第一词的末尾和第二词的开头。例如词表 `salt mine stone sun` 查 `*e` 得到八组。
- `public/expansion/hunt-matches.js` 按完整符号划分两词，重复字母的位置能从两端确定时按字母分组。两个星号之间的字母可能有多个合法位置，保留到整串匹配时确认。结果按实际 UTF-8 字节计数。可以确定整组都匹配时，先核算大小，超过 32 MiB 报错并保留原输入。
- 一格对应原输入的一个 Unicode 码点。直线和转弯都在完整消费一格后记录命中。起点、终点、高亮和最少字数从同一条路径取得。同一次转弯搜索单独记录已经经过的格子，网格里的 `0` 仍然是有效字符。
- 网格最少字数为 2～30 的整数。相似词的编辑距离为 1～3 的整数。页面和 Worker 都调用 `public/expansion/hunt-data.js` 校验当前模式的参数。

## 键盘和符号

- 九键的项间分隔符可以含空白。例如分隔符为 ` - ` 时，`52 - 32 - 93` 还原为 `key`。读取顺序为先识别完整分隔符，再跳过普通空白。按项处理的映射中，项间分隔符、词间标记和映射项互相冲突时，两个方向都在转换前提示。
- `public/round1/symbols.js` 共用一份录入文字。侧栏在旗语、七段等任务间切换后，原请求失效，当前可见的文字重新交给笔记和白板按钮。清空录入后两个按钮均不可用。

## 汉字读音

逐字属性、整段拼音和普通汉字的声韵提取共用 `public/round1/hanzi-resources.js`。先让原词库按完整上下文判断，再提取逐字信息。标点、换行及其他文字不会因为只查询汉字而被提前移除。

“得”的三种用法见[教育部《國語小字典》](https://dict.mini.moe.edu.tw/SearchIndex/word_detail?breadcrumbs=Search_&wordID=D0002532)。[《國語辭典簡編本》的轻声读法](https://dict.concised.moe.edu.tw/dictView.jsp?ID=7458&q=1)和[表示必须的读法](https://dict.concised.moe.edu.tw/dictView.jsp?ID=7583&la=0&powerMode=0)分别对应 `de0` 和 `dei3`。例如“你说得对，我得先得到许可”依次读 de、děi、dé。原词库返回 dé 时，按常见的动词或形容词加补语、主语或副词加谓语两类上下文补选读音。规则覆盖有限，未识别的搭配沿用词库结果。反查仍保留三种读音。

## 实现依据与回归

- 本地代码以 `7657f180fb7156c8c074ad3ee54c26dd09ff66e7` 及工作区原有变动为起点。查词参考 philippica/cipher_machine `29fa4ee1c60873484688c250b37c87d93f54cae4`。本地固定副本 `public/vendor/expansion/hunt/one-word.js:75–169,325–326` 用于核对通配符和相似词。沿用 `public/vendor/hunt/cipher-machine/word-search/wordSearch.js:26–106` 的起点和直线方向，按 `public/vendor/hunt/cipher-machine/common/Trie.js:14–23` 的 UTF-16 节点逐格推进，在本站适配层管理已访问格子。
- 读音使用项目固定的 pinyin-pro 3.29.4。其 `public/vendor/round1/pinyin-pro/dist/esm/core/pinyin/handle.mjs:10–17,33–89` 处理单字默认音和词组，`core/pinyin/middlewares.mjs:153–179` 生成逐字声韵数据。采用原词库给出的备选音，避免调用 `core/custom/index.mjs:9–36` 将单次输入的判断写入全局词表。
- 回归位于 `tests/expansion-models.test.mjs`、`tests/expansion-keyboard.test.mjs`、`tests/hanzi-resources.test.mjs`。页面对应 `scripts/browser-hunt-smoke.mjs` 和 `scripts/browser-round-one.mjs`。按实际变更选择涉及的条目。
