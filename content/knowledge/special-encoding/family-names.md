---
capabilityId: "native:family-names"
title: "百家姓编码"
topicGroup: special-encoding
summary: "百家姓编码用固定顺序的姓氏表示数字、英文字母和部分符号，原始字表与百分号转义应分开处理。"
aliases:
  - "百家姓"
  - "赵钱孙李"
  - "姓氏编码"
sources:
  - id: ref
    title: "百家姓加密解密 demo · baijiaxing_test.py"
    publisher: "RockmanJim"
    url: "https://gist.github.com/RockmanJim/e9b3705557c1519331fb5de16300bf1e"
    language: "zh-CN"
    kind: "implementation"
    locator: "姓氏与字符的双向对应表"
  - id: impl
    title: "百家姓编码 · zh.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/zh.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "surnames、asciiNames 与 familyNames"
  - id: pct
    title: "RFC 3986 · URI Generic Syntax"
    publisher: "IETF"
    url: "https://www.rfc-editor.org/rfc/rfc3986"
    language: "en"
    kind: "standard"
    locator: "§2.1 Percent-Encoding"
  - id: utf8
    title: "RFC 3629 · UTF-8"
    publisher: "IETF"
    url: "https://www.rfc-editor.org/rfc/rfc3629"
    language: "en"
    kind: "standard"
    locator: "§3 与 §4，UTF-8 字节序列"
---

## 介绍
<!-- sources: ref, impl -->

百家姓编码取一组常见姓氏充当符号表，按固定次序对应十进制数字、小写字母、大写字母和少数标点。完整表有 73 项。每个被替换的 ASCII 字符只占一个姓氏，姓氏读音和实际人口分布都不参与换算。

## 数字与大小写
<!-- sources: ref, impl -->

表的前十项从赵到陈，对应 0 到 9。随后是两段各 26 项的英文字母表。大写字母和小写字母的下标相差 26，因此直接把原文整体变成一种大小写会改变转写结果。

:::example 分段边界
[输入]
012aAzZ
[结果]
赵钱孙褚福喻罗
[说明]
前面三项对应 0、1、2。褚和福分别是 a、A，喻和罗分别是 z、Z。
:::

## 直接映射
<!-- sources: ref, impl -->

剩余十一项按 . - _ + = / ? # % & * 的顺序对应。直接映射保留这些字符原来的含义，遇到冒号、空格或其他表外字符时不能继续逐项查找。

:::example 大写字母
[输入]
AB
[结果]
福水
[说明]
A、B 在大写段中相邻，对应福、水。反向时逐个查询姓氏即可，无需拆分拼音。
:::

## 百分号转义
<!-- sources: pct, impl, utf8 -->

为了记录字表以外的文字，可以先把 UTF-8 字节写成百分号和两位十六进制数，再按相同的姓氏表转写。此处将其作为额外的可选步骤。反向时先恢复百分号文本，再将合法序列读回。

:::example 汉字的间接写法
[输入]
迷，启用百分号转义
[结果]
尹云冯尹水苏尹水王
[说明]
迷的 UTF-8 字节为 E8 BF B7。%E8%BF%B7 共有九个 ASCII 字符，因而映射成九个姓氏。
:::

## 判断可读结果
<!-- sources: impl, pct -->

材料中若本就含有百分号，应先保留直接映射得到的字符串，再判断是否需要百分号解读。普通姓氏名单也能满足局部查表条件。能够还原出连续的字母、符合结构的网址片段或已知题面词组，才提供进一步的判断依据。

## 常见误区

- 同一姓氏在其他排序的字表中可能表示不同字符。
- 不能把所有汉字都当成姓氏表的成员。
- 原文中已经存在百分号时，多做一次反转义会改变内容。
