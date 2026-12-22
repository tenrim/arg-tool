---
capabilityId: "native:core-values"
title: "核心价值观编码"
topicGroup: special-encoding
summary: "核心价值观编码将每个字节分成两个十六进制位，再借十二个双字词组记录各位的数值。"
aliases:
  - "社会主义核心价值观"
  - "富强民主文明和谐"
  - "Core Values"
sources:
  - id: ref
    title: "Core Values Encoder"
    publisher: "sym233"
    url: "https://github.com/sym233/core-values-encoder"
    language: "en"
    kind: "author-spec"
    locator: "十六进制与双字词组之间的转换"
  - id: impl
    title: "核心价值观编码 · zh.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/zh.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "valueWords 与 coreValues"
  - id: utf8
    title: "RFC 3629 · UTF-8"
    publisher: "IETF"
    url: "https://www.rfc-editor.org/rfc/rfc3629"
    language: "en"
    kind: "standard"
    locator: "§3 与 §4，UTF-8 字节序列"
  - id: conv
    title: "核心价值观编码 · conversion.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/conversion.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "convertBytes、decodeOutput 与字节视图"
---

## 介绍
<!-- sources: ref, impl -->

核心价值观编码从固定顺序的十二个词组中取值。富强、民主、文明、和谐、自由、平等、公正、法治、爱国、敬业依次代表 0 到 9。诚信与友善分别承担两条扩展规则，负责表示十六进制的 A 到 F。

## 原始字节的拆分
<!-- sources: utf8, ref, impl -->

每一个字节都能写成两个十六进制位，先读高四位再读低四位。两位都落在 0 到 9 时，只要依次查表即可。一个零字节仍有两个半字节，不能把开头的零略去。

:::example 数字范围内的两位
[输入]
A
[结果]
自由民主
[说明]
A 的字节是 0x41。高四位等于 4，对应自由；低四位等于 1，对应民主。
:::

## 扩展值的两种写法
<!-- sources: ref, impl -->

对于数值 n 为 10 到 15 的半字节，一种写法先写诚信，再写 n−10 所在的词。另一种写法先写友善，再写 n−6 所在的词。前一种余数为 0 到 5，后一种为 4 到 9。两者还原的数值相同。

:::example 两种前缀
[输入]
十六进制 AF
[结果]
诚信富强诚信平等，或友善自由友善敬业。
[说明]
A 等于 10，余数可以是 0 或 4。F 等于 15，余数可以是 5 或 9。逐位选取不同前缀还会得到其他等价表示。
:::

## 逐词读回
<!-- sources: ref, impl -->

反向时先按两字一组切分。读到扩展词就继续取下一词，判断余数是否在允许范围内，再合并为一个十六进制位。每两个有效数位才构成一个原始字节。

:::example 相邻两个字节
[输入]
自由民主自由文明
[结果]
AB
[说明]
自由民主还原 41，自由文明还原 42。两个字节按 UTF-8 读取得到 A 与 B。
:::

## 识别与复核
<!-- sources: impl, conv -->

连续多个词恰好来自固定表、扩展位置合法、合并后位数为偶数，是判断这种格式的初步依据。常见标语也会使用相同词组。若得到不完整的文字，应保留原始字节查看，避免直接用替代字符覆盖。

## 常见误区

- 诚信和友善都要求后面再有一个余数词。
- 随机选择前缀会改变输出的外观，却不会改变还原的字节。
- 每一对双字词不一定都是一个字节，扩展词会增加长度。
