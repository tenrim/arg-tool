---
capabilityId: "native:ccc-cipher"
title: "中文电码字符编码"
topicGroup: special-encoding
summary: "ccc-cipher 将相邻的 Base32 数码组合成索引，再借中文电码表中的汉字保存这些索引。"
aliases:
  - "ccc-cipher"
  - "Base32CJK"
  - "电码转汉字编码"
  - "CJK编码"
sources:
  - id: ref
    title: "Base32CJK.py"
    publisher: "mondain-dev"
    url: "https://github.com/mondain-dev/ccc-cipher/blob/c7fb1327db5505f4f5e0a2226fa622877b18d747/Base32CJK.py"
    language: "en"
    kind: "implementation"
    locator: "Base32ToCodePoint、CodePointToCJK 和 CJKToCodePoint"
  - id: ccc
    title: "CCC_Unicode.csv"
    publisher: "mondain-dev"
    url: "https://github.com/mondain-dev/ccc-cipher/blob/c7fb1327db5505f4f5e0a2226fa622877b18d747/CCC_Unicode.csv"
    language: "en"
    kind: "implementation"
    locator: "中文电码、Unicode 码点及同码字"
  - id: rules
    title: "RFC 4648 · Base-N Encodings"
    publisher: "IETF"
    url: "https://www.rfc-editor.org/rfc/rfc4648"
    language: "en"
    kind: "standard"
    locator: "§3–§8，字表、补位和示例"
  - id: impl
    title: "中文电码字符编码 · zh.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/zh.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "codeTables 与 telegraph"
  - id: conv
    title: "中文电码字符编码 · conversion.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/conversion.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "convertBytes、decodeOutput 与字节视图"
---

## 介绍
<!-- sources: ref, ccc, rules -->

中文电码原本用数字标识汉字。ccc-cipher 的字符转换层借用这张表，把 Base32 的数码组合映射成汉字。原始材料可以是一串字节，也可以是已写好的 Base32 字符。两种起点相差一次 Base32 转换。

## 两个数码合并
<!-- sources: ref, rules -->

Base32 字表从 A 到 Z，再从 2 到 7，共 32 项。除去末尾填充后，依次取相邻两个字符的下标 a 和 b，得到 32a + b。两位合起来覆盖 0 到 1023。最后单剩一位时用另一个区间记录。

:::example 两个数码
[输入]
直接输入 Base32 字符 IE
[结果]
偶
[说明]
I 和 E 的下标为 8 和 4，8 × 32 + 4 = 260。电码 0260 对应偶。
:::

## 单字符尾组
<!-- sources: ref, ccc, impl -->

若只剩一个下标 a，就用 1024 + a 表示。因此单字符索引从 1024 到 1055。反向时先判断是否已经进入这个区间，再决定恢复一个字符还是两个字符。

:::example 单独一个数码
[输入]
直接输入 Base32 字符 A
[结果]
堃
[说明]
A 的下标为 0，单个数码的索引是 1024。表中电码 1024 的字是堃。这里只交换数码，没有把单字符误读成完整字节。
:::

## 从索引查电码
<!-- sources: ref, ccc, impl -->

两种索引合计 1,056 项。查表从原索引开始，若该电码没有汉字，就依次增加 1,056，直到找到有记录的电码。还原时用电码除以 1,056 的余数取回索引。相同电码下还可能有几种不同的写法。

:::example 索引为零
[输入]
直接输入 Base32 字符 AA
[结果]
洳
[说明]
两个 A 的下标均为 0。在收录的表中先找到电码 3168，3168 = 3 × 1056，反向取余仍得 0。
:::

## 完整字节与数码的区别
<!-- sources: rules, impl, conv -->

原始字节模式先把 A 写成 Base32 的 IE======，移除填充后得到 IE，再映射为偶。直接读写数码时，字母 A 本身就是一位，结果为堃。反向读出数据后核对 Base32 的有效位数，可区分这两种情况。

## 常见误区

- 相同的一个字母作为原文或作为 Base32 数码，结果可能不同。
- 直接把汉字转成四位十进制电报码，还没有完成取余和拆组。
- 同码字可能有多个，逐字保存转写形式与保存还原字节是不同需求。
