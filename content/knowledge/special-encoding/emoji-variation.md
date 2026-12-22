---
capabilityId: "native:emoji-variation"
title: "Emoji 变体选择符编码"
topicGroup: special-encoding
summary: "Unicode 变体选择符共有两段连续码位。借用这两段码位，可以在载体字符后逐个记录字节。"
aliases:
  - "Emoji 隐形编码"
  - "表情隐写"
  - "表情藏字"
  - "VS16"
  - "Variation Selectors"
  - "隐形文字"
sources:
  - id: ref
    title: "Smuggling arbitrary data through an emoji"
    publisher: "Paul Butler"
    url: "https://paulbutler.org/2025/smuggling-arbitrary-data-through-an-emoji/"
    language: "en"
    kind: "author-spec"
    locator: "Variation selectors 与字节映射"
  - id: enc
    title: "Emoji encoder · encoding.ts"
    publisher: "Paul Butler"
    url: "https://github.com/paulgb/emoji-encoder/blob/495fa23c979ed8f8ada66f5432ebd50fceed5cc2/app/encoding.ts"
    language: "en"
    kind: "implementation"
    locator: "变体选择符转换函数"
  - id: impl
    title: "Emoji 变体选择符编码 · emoji.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/emoji.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "variationByte、variationRuns 和 variation"
  - id: utf8
    title: "RFC 3629 · UTF-8"
    publisher: "IETF"
    url: "https://www.rfc-editor.org/rfc/rfc3629"
    language: "en"
    kind: "standard"
    locator: "§3 与 §4，UTF-8 字节序列"
  - id: conv
    title: "Emoji 变体选择符编码 · conversion.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/conversion.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "convertBytes、decodeOutput 与字节视图"
---

## 介绍
<!-- sources: ref, enc -->

变体选择符用来请求同一字符的不同显示形式。某些渲染器会忽略没有对应字形的额外选择符。把这些码点依次排在一个看得见的字符之后，就可以在外观变化很小的情况下记录一段字节。显示相同的文字，底层码点序列可能完全不同。

## 两段码位的编号
<!-- sources: ref, impl -->

字节 0～15 对应 U+FE00～U+FE0F。其余 240 个值从 U+E0100 起连续排列，字节 b 的码点为 0xE0100 + b − 16。反向时根据所在区间恢复数值。两个区间合计 256 个码点，正好表示整个字节范围。

:::example 跨过区间边界
[输入]
十六进制 0F 10 FF
[结果]
U+FE0F、U+E0100、U+E01EF
[说明]
第一个值为 15，是基本区间末项。16 落在补充区间首项。255 减去 16 后得到 239，对应最后一项。
:::

## 文字的字节展开
<!-- sources: utf8, ref, impl -->

载体本身不参与原始字节的转换。若需要记录文字，先按约定的字符集得到字节，再把每一项写成选择符。选择符的数量等于字节数，与屏幕上能看到的字符数量没有固定比例。

:::example 一个字母
[输入]
载体 🌫，原文 A
[结果]
U+1F32B 后跟 U+E0131
[说明]
A 的 UTF-8 字节是 65，减去 16 得到 49，即十六进制 31。把它加到 0xE0100 上即可。
:::

## 分段读取
<!-- sources: impl, conv -->

两个选择符区间之外的任何码点都会结束一段连续记录。对照文字中每段的起始位置和长度，能区分散落的样式标记与一段较长的数据。合并多段时按原文的先后顺序连接各段字节。

:::example 分开的两段
[输入]
U+0041 U+E0131 U+0042 U+E0132
[结果]
第一段读 A，第二段读 B，合并读 AB。
[说明]
两个可见字母在这里充当载体。只有它们后面的选择符贡献了 41 和 42 两个字节。
:::

## 正常排版和隐藏数据
<!-- sources: ref, impl -->

单个 U+FE0F 常用于请求表情样式，按字节表读出 0F 也不能说明存在隐藏消息。载体原先就带有选择符时，可能需要跳过已知的样式标记。跨平台转发还可能丢失部分码点，原始纯文本文件能保留更多核对依据。

## 常见误区

- 选择符与零宽空格使用不同的码点和规则。
- 一个看起来没变化的 Emoji 可能包含多个码点。
- 多个分散的单独选择符可能完全来自正常排版，直接拼接会产生误读。
