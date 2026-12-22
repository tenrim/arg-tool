---
capabilityId: "native:noita-runes"
title: "Noita 普通符文"
topicGroup: game-scripts
summary: "Noita 普通符文按固定字表转写。字形可以拆成等宽点阵，数字和标点也占据各自的格子。"
aliases:
  - "Noita Alphabet"
  - "Noita Runes"
  - "诺伊塔符文"
  - "Noita 文字"
sources:
  - id: chart
    title: "Noita Alphabet"
    publisher: "dCode.fr"
    url: "https://www.dcode.fr/noita-alphabet"
    language: "en"
    kind: "author-spec"
    locator: "Noita 对照表、数字和标点，CC BY"
  - id: table
    title: "Noita 普通符文 · tables/glyphs.js"
    publisher: "迷雾工具箱"
    url: "/vendor/puzzle-codecs/tables/glyphs.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "runes、zu、galactic 与 moves 字形表"
  - id: impl
    title: "Noita 普通符文 · glyphs.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/glyphs.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "glyphTable、matrixRows 与 parseMatrix"
  - id: game
    title: "Noita 普通符文 · drawing.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/drawing.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "drawing，图案坐标与点阵绘制"
---

## 介绍
<!-- sources: chart, table -->

《Noita》的常规文字可以用固定的符号表与拉丁字母相互转写。这里按 dCode.fr 的 Noita Alphabet 对照图重新记录了 26 个字母、10 个数字和 23 个标点符号。图中的一枚符号单独对应一个位置，前一个符号不会改变后一个符号的含义。

## 单格的读法
<!-- sources: table, impl -->

每格宽五列、高六行。实点用 █ 或 1 表示，空点用 · 或 0 表示。每行从左向右取五个值，再从上到下排列六行。将各行连成 30 位的序列，便能与字表逐格比较。

:::example 字母 A
[输入]
A
[结果]
█·█··
··█··
█·█··
··█·█
··█··
··█·█
[说明]
第一行的两个实点在第 1 和第 3 列，第二行只有第 3 列。六行一起决定字形。
:::

## 字母与排版
<!-- sources: chart, impl, game -->

这一套字母没有独立的小写字形。英文字母先统一为大写。相邻符号横向排列，格间的分隔空白不属于笔画。一个全空的五列格子用来记录词间空格。超过指定的每行符号数后另起六行点阵。

:::example 用数字转录一格
[输入]
11111
10001
10001
10010
10100
10000
[结果]
N
[说明]
前一行填满，后五行左边都保留实点。右侧逐步向左移的笔画使它与其他字形区分开。
:::

## 数字与标点
<!-- sources: chart, table -->

数字也有独立字形。辨认短横线时，横线所在行和长度都是记录的一部分。裁去空行、把字形压缩到最小外接矩形，都会丢失原本可用于区分数字和标点的信息。

:::example 零的横线
[输入]
0
[结果]
·····
·····
·····
█████
·····
·····
[说明]
零的五个实点在第 4 行。保留上下空白才能确定横线的相对位置。
:::

## 解谜中的转录
<!-- sources: impl, game -->

题图只给出图案时，可以先按完整的格子边界逐个点选。题图中若有连续几个相同符号，它们转换后的字母也应相同。遇到查不到的形状，可以先记录行、列，再检查格子是否少了一列或把两个字的空隙当成笔画。

## 常见误区

- 小写转入符文后无法从字形恢复原来大小写。
- 点阵中的整行空点有定位作用，不能随意删去。
- 普通符文使用固定查表，五方向眼睛另有一套分组规则。
