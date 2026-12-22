---
capabilityId: "native:base256emoji"
title: "Base256Emoji"
topicGroup: special-encoding
summary: "Base256Emoji 将每个字节独立替换为一个表情，外层 Multibase 的火箭前缀需要单独识别。"
aliases:
  - "Base 256 Emoji"
  - "Emoji 字节"
  - "表情符号编码"
sources:
  - id: table256
    title: "Base256Emoji · base256emoji.ts"
    publisher: "Multiformats"
    url: "https://github.com/multiformats/js-multiformats/blob/aeec6f760f2c2c539093651833cc7a3fa4beef14/src/bases/base256emoji.ts"
    language: "en"
    kind: "implementation"
    locator: "alphabet 与 prefix"
  - id: mb
    title: "Multibase Table"
    publisher: "Multiformats"
    url: "https://github.com/multiformats/multibase/blob/d7406cdea189b82a0b3937f5737b440f5fa92f92/multibase.csv"
    language: "en"
    kind: "author-spec"
    locator: "字符、格式名称与登记状态"
  - id: impl
    title: "Base256Emoji · emoji.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/emoji.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "base256 与 emoji256"
  - id: conv
    title: "Base256Emoji · conversion.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/conversion.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "convertBytes、decodeOutput 与字节视图"
---

## 介绍
<!-- sources: table256, mb -->

Base256Emoji 的 256 个表情与字节 0 到 255 一一对应。独立字节之间没有进位，也没有跨越相邻表情的位拼接。Multibase 还为这种形式指定了一个前缀。逐字节编码和前缀封装因而可能相差一枚表情。

## 单字节查表
<!-- sources: table256, impl -->

先将文字转换为字节。每个字节的无符号数值直接用作从零开始的下标。例如英文字母通常占一个 UTF-8 字节，多字节文字就会产生多枚表情。转回时，每枚表情也只产生一个字节。

:::example 相邻两个字节
[输入]
AB
[结果]
💗💚
[说明]
A、B 分别为十六进制 41、42，即下标 65 和 66。两枚表情按相同的先后顺序写出。
:::

## 前导零和火箭
<!-- sources: table256, impl -->

表中第一项是 🚀。原始字节为零时，这枚表情本身就是有效数据。连续的零会被逐个写出，反向转换必须保留它们。

:::example 零值前缀
[输入]
十六进制 00 41
[结果]
🚀💗
[说明]
直接映射时第一枚火箭对应 00，后面的心形对应 41。若错误地去掉火箭，会少一个零字节。
:::

## Multibase 形式
<!-- sources: mb, table256, conv -->

Multibase 通过首字符声明后续字表。在这种确定有外层封装的材料中，首枚火箭用于分派规则，从第二枚开始才是数据。对没有上下文的材料，两种解释都有可能。

:::example 带外层标记
[输入]
MISTARG，用 Multibase 的 Base256Emoji
[结果]
🚀🙈😀😜💋💗❣🤩
[说明]
首字符只说明格式，剩余七枚对应七个字节。直接在逐字节表中编码相同原文，只会得到后七枚。
:::

## 码点和显示差异
<!-- sources: impl, table256 -->

屏幕上看起来相同的表情可能包含不同数量的 Unicode 码点。多出的变体选择符或拼接符没有自己的字节对应。保留原文、核对码点比逐个在系统表情键盘中重新选择更可靠。

## 常见误区

- 一枚数据表情对应一个字节，不必追加等号。
- 只有确定外层使用 Multibase，才应移除第一枚火箭。
- 不能按 JavaScript 字符串的单个 UTF-16 码元切开表情。
