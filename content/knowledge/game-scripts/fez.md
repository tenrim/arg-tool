---
capabilityId: "native:fez"
title: "FEZ 文字与数字"
topicGroup: game-scripts
summary: "FEZ 的 Zu 字母、数码和方块按键分别有自己的图形表，共用字形需要结合阅读顺序和上下文判断。"
aliases:
  - "Zu"
  - "祖文字"
  - "菲斯"
  - "FEZ 数字"
  - "FEZ 方块"
  - "Tetromino"
sources:
  - id: chart
    title: "FEZ Alphabet"
    publisher: "dCode.fr"
    url: "https://www.dcode.fr/fez-alphabet"
    language: "en"
    kind: "author-spec"
    locator: "Zu 文字与重合字母"
  - id: font
    title: "FEZ Pixel Font"
    publisher: "TakWolf"
    url: "https://github.com/TakWolf-Deprecated/fez-pixel-font"
    language: "en"
    kind: "author-spec"
    locator: "字符对照与字体，CC0-1.0"
  - id: table
    title: "FEZ 文字与数字 · tables/glyphs.js"
    publisher: "迷雾工具箱"
    url: "/vendor/puzzle-codecs/tables/glyphs.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "runes、zu、galactic 与 moves 字形表"
  - id: impl
    title: "FEZ 文字与数字 · glyphs.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/glyphs.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "readKeys、arrange、flatten 与 decodeKeys"
  - id: game
    title: "FEZ 文字与数字 · drawing.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/drawing.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "drawing，图案坐标与点阵绘制"
---

## 介绍
<!-- sources: chart, font, table -->

《FEZ》中，方形符号可能表示字母，也可能表示数字。Zu 字母使用 24 种字形来表示 26 个英文字母。数字用外框和内部标记排列。另有一类由相连方块组成的图案记录动作，必须先分清表意范围。

## 列序与空位
<!-- sources: chart, impl -->

竖排时从最右列顶部读到该列底部，再向左移动一列。竖排换列只改变格子位置，不会旋转字形。末列比前面短时，其下方留空。转录点阵用全横线表示补齐的格子，全空点则表示实际空格。

:::example 每列两格
[输入]
ABC
[结果]
第一行从左到右为 C、A，第二行为空缺、B。
[说明]
A、B 先填最右列，C 位于左列第一格。按横排阅读会改变字母顺序。
:::

## 共用字形
<!-- sources: chart, font, impl -->

K 和 Q 共用一形，U 和 V 也共用一形。反向转写时保留 [K/Q] 和 [U/V]，可以避免在缺少上下文时误定拼写。英文单词中相邻字母的习惯搭配有助于缩小选择范围。

:::example 同形词首
[输入]
QUIZ
[结果]
[K/Q][U/V]IZ
[说明]
前两格各有两种读法。图形本身无法区分最初写的是哪个字母。
:::

## 数字及异体
<!-- sources: font, table, impl -->

数码有 0 到 10 的单格写法。3 到 7 各有两种构形，所以数字表共 16 格。数字之间的空格分隔两个数。为保留第二种构形，文字输入也接受全角 ３、４、５、６、７。

:::example 并列异体
[输入]
3 ３
[结果]
同一数值的两种写法，读回 3 3。
[说明]
两个数码占两个独立格子。反向只保留表示的数值，若要区分字形应同时保存图案。
:::

## 方块图案与动作
<!-- sources: table, impl, game -->

按键表使用三列三行的方块图案，表示四方向、跳跃 A 和旋转 LT、RT。图案所在墙面的朝向可能改变看到的方向，整体旋转一次后再逐个对照。按键的先后顺序仍由列序决定。

:::example 中央方块
[输入]
110
110
000
[结果]
A
[说明]
四个相连的实格构成正方形，表示跳跃。旋转方块表后，实格在三乘三格中的位置也随之改变。
:::

## 常见误区

- 24 个字形仍能记录 26 个字母，其中两对有歧义。
- 10 可占一格，1 和 0 分写会形成两格。
- 文字的换列方向与按键图案的旋转方向是两个独立条件。
