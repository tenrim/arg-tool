---
capabilityId: "native:custom-base"
title: "自定义 Base-N 编码"
topicGroup: special-encoding
summary: "自定义字表给每个符号指定数值。固定位分组、整体进制转换和逐字节映射分别采用不同的运算单位。"
aliases:
  - "自定义字表"
  - "自定义编码"
  - "字表提取"
  - "BaseX"
  - "Base-N"
  - "词组编码"
  - "自定义进制"
  - "表情字表"
sources:
  - id: rules
    title: "RFC 4648 · Base-N Encodings"
    publisher: "IETF"
    url: "https://www.rfc-editor.org/rfc/rfc4648"
    language: "en"
    kind: "standard"
    locator: "§3–§8，字表、补位和示例"
  - id: basex
    title: "base-x"
    publisher: "CryptoCoinJS"
    url: "https://github.com/cryptocoinjs/base-x"
    language: "en"
    kind: "author-spec"
    locator: "Algorithm，整体进制与前导零"
  - id: extract
    title: "自定义 Base-N 编码 · radix.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/radix.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "extractAlphabet、tokenize 与 customCodec"
  - id: us
    title: "Unicode Standard Annex #29"
    publisher: "Unicode Consortium"
    url: "https://www.unicode.org/reports/tr29/"
    language: "en"
    kind: "standard"
    locator: "§3 Grapheme Cluster Boundaries"
  - id: bits
    title: "自定义 Base-N 编码 · bits.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/bits.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "groups、unpack 与 readFixed"
  - id: radix
    title: "自定义 Base-N 编码 · radix.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/radix.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "radixDigits 与 radixBytes"
  - id: char
    title: "自定义 Base-N 编码 · charset.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/charset.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "encodeText 和 decodeText"
  - id: conv
    title: "自定义 Base-N 编码 · conversion.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/conversion.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "convertBytes、decodeOutput 与字节视图"
---

## 介绍
<!-- sources: rules, basex, extract -->

一张有序字表同时给出了进制和数值的对应次序。表长为 N，第一项对应 0，最后一项对应 N−1。相同一张表可以配合不同运算规则使用。把原始字节按位切分，和先把它们合成一个大整数，所得的符号序列往往不同。

## 字表单位和频数
<!-- sources: us, extract -->

单字符模式按 Unicode 码点分开。Emoji 模式按扩展字素簇划分，将带肤色、连接符或组合标记的图形视为一个单位。词组模式以每行一项给出符号，分隔符另行指定。提取字表时可以按首次出现、出现频数或码点排序。频数相同的多个符号可能有多种次序。

:::example 提取出现次序
[输入]
春夏春秋夏春
[结果]
春 3 次、夏 2 次、秋 1 次。
[说明]
实际出现三种符号并不能证明字表只有三项。某个未出现的符号也可能占用一个数值。
:::

## 固定位数和位序
<!-- sources: bits, rules, extract -->

当 N = 2^k 时，每个符号可以记录 k 位。高位优先从字节左端取位，低位优先从右端取位。最后不足一组时补零。若选择显式填充，就把符号总数补到一个完整块的倍数。每组宽于八位时，同样的末组可能对应不同字节数，这时还需要原始长度。

:::example 位序对比
[输入]
B，字表春夏秋冬
[结果]
高位优先为夏春春秋，低位优先为秋春春夏。
[说明]
B 是 01000010。按两位一组，高位在前依次为 1、0、0、2，低位在前则为 2、0、0、1。
:::

:::example 三位一组
[输入]
A，字表天地玄黄宇宙洪荒，高位优先，自动填充
[结果]
玄天玄=====
[说明]
01000001 切成 010、000、01。最后补成 010，三项的序号为 2、0、2。八个符号正好对应三个字节，故再补五个等号。
:::

## 整体进制与原始零字节
<!-- sources: basex, radix -->

整体进制把非零开头的字节序列按大端方式读为整数，重复除以 N 取得各位余数。每一个原始前导零字节再独立写成一枚零号符号。这个约定使整数值相同、字节长度不同的材料仍能区分。

:::example 十进制汉字表
[输入]
十六进制 00 41，字表零壹贰叁肆伍陆柒捌玖
[结果]
零陆伍
[说明]
0x41 是十进制 65。高位还有一个零字节，需在陆伍之前写一枚零。
:::

## 逐字节替换与原文
<!-- sources: char, extract, conv -->

逐字节映射要求恰好 256 个不同符号。一个字节只查一次表，因此换用 UTF-8、GBK 或 UTF-16 会直接改变符号序列。对文件采用原始字节可以绕过字符集转换。反向查表后，十六进制、二进制和 Base64 只是同一组字节的不同显示方式。

## 解谜中的歧义
<!-- sources: extract, us -->

若“天”和“天地”同时是词组，缺少分隔符时很难确定第一个词应在何处结束。显式分隔能保留这种字表。分隔符自身不能成为词的一部分，填充符也必须和数据符号区分开。按原次序回写一小段已知内容，能检验所选规则是否适合当前材料。

## 常见误区

- 按出现频率排序只给出观察顺序，不会自动还原出题人的排列。
- 逆序字表改变的是符号与数值的关系，低位优先改变的是取位方向。
- 相邻 Emoji 可能组成复合字素。复合符号宜用明确的词组和分隔符。
