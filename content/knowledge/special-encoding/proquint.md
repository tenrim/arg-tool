---
capabilityId: "native:proquint"
title: "Proquint"
topicGroup: special-encoding
summary: "Proquint 每五个字母记录十六位数据，以辅音和元音交替的方式书写整数、地址或字节。"
aliases:
  - "五字母编码"
  - "可读整数"
  - "lusab-babad"
sources:
  - id: spec
    title: "A Proposal for Proquints · Identifiers that are Readable, Spellable, and Pronounceable"
    publisher: "Daniel S. Wilkerson"
    url: "https://arxiv.org/html/0901.4016"
    language: "en"
    kind: "author-spec"
    locator: "Design、字母表及 IPv4 示例"
  - id: impl
    title: "Proquint · multibase.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/multibase.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "proquint 与 multibase 的 pro- 前缀"
  - id: conv
    title: "Proquint · conversion.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/conversion.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "convertBytes、decodeOutput 与字节视图"
  - id: mb
    title: "Multibase Table"
    publisher: "Multiformats"
    url: "https://github.com/multiformats/multibase/blob/d7406cdea189b82a0b3937f5737b440f5fa92f92/multibase.csv"
    language: "en"
    kind: "author-spec"
    locator: "字符、格式名称与登记状态"
---

## 介绍
<!-- sources: spec -->

Proquint 将二进制数转成容易拼读的五字母组。每组使用三个辅音和两个元音，顺序固定为辅音、元音、辅音、元音、辅音。长标识符可以分组听写，再用连字符标明组与组的边界。

## 音节和位宽
<!-- sources: spec, impl -->

辅音表 b d f g h j k l m n p r s t v z 有十六项，每项占四位。元音表 a i o u 有四项，每项占两位。依次按 4、2、4、2、4 切分，合计十六位，恰好表示两个字节。

:::example 最小与最大值
[输入]
十六进制 00 00 和 FF FF
[结果]
babab 和 zuzuz
[说明]
全零时每个位置都取各自字表的首项。全一时辅音取下标 15 的 z，元音取下标 3 的 u。
:::

## 由两个字节构词
<!-- sources: spec, impl -->

一组中的第一个字节为高八位，第二个字节为低八位。中间的辅音横跨两个字节，必须在合并后按位取出。逆向时各位置按自身位宽补足前导零，再从左到右合并。

:::example 字母转成字节
[输入]
AB
[结果]
hajaf
[说明]
0x4142 写成 0100 00 0101 00 0010，分别取下标 4、0、5、0、2，得到 h、a、j、a、f。
:::

## 四字节地址
<!-- sources: spec, conv -->

IPv4 的四个十进制字段各占八位。相邻两段组成一个十六位数，于是一个完整地址由两个 Proquint 词表示。反向恢复地址时，要保留第二组高位的零。

:::example 回环地址
[输入]
127.0.0.1
[结果]
lusab-babad
[说明]
7F 00 得到 lusab，00 01 得到 babad。十进制整体值为 2130706433。
:::

## 数值和字节长度
<!-- sources: impl, conv, mb -->

十进制非负整数按最少的完整十六位组展开。原始字节模式要求长度为偶数，能保留开头为零的整个词组。Multibase 的 Proquint 写法在首组前加 pro-，独立转换时只需要五字母组本身。

## 常见误区

- 并非所有英文字母都在两张字表中。
- 一个五字母组只表示十六位，不能自动表示任意长度的单词。
- 十进制值不记录额外的前导零。需要逐字节还原时应保留完整词组。
