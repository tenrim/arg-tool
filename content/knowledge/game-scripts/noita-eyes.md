---
capabilityId: "native:noita-eyes"
title: "Noita 眼睛谜题"
topicGroup: game-scripts
summary: "交错的眼睛每三只组成一个编号。相同的眼睛组出现在不同位置时，可能表示不同字符。"
aliases:
  - "Noita Eyes"
  - "诺伊塔"
  - "眼睛阵列"
  - "眼球谜题"
  - "女巫之眼"
  - "Eye Messages"
sources:
  - id: deck
    title: "Noita eye messages"
    publisher: "Amon0x"
    url: "https://github.com/Amon0x/noita-eyes/blob/0cf7ebf401bc13a7921bc226ffd2c1c6c142a9e4/solution.md"
    language: "en"
    kind: "author-spec"
    locator: "Reading the triangles 与后续排列更新规则"
  - id: rows
    title: "Nine eye messages"
    publisher: "Amon0x / Noita community"
    url: "https://github.com/Amon0x/noita-eyes/blob/0cf7ebf401bc13a7921bc226ffd2c1c6c142a9e4/eyes.txt"
    language: "en"
    kind: "author-spec"
    locator: "东、西两侧九组逐行方向记录"
  - id: review
    title: "Noita eye messages"
    publisher: "David Oranchak"
    url: "https://doranchak.github.io/misc-crypto-mysteries/noita-eye-messages/"
    language: "en"
    kind: "author-spec"
    locator: "逐字符图示、原始消息和往返对照"
  - id: impl
    title: "Noita 眼睛谜题 · eyes.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/eyes.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "splitEyes、drawRows、noitaEyes"
  - id: scan
    title: "Noita 眼睛谜题 · eye-image.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/eye-image.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "pixelArrays、readEyeGrid 与 sampleCell"
  - id: captures
    title: "Eye Messages"
    publisher: "Noita Wiki"
    url: "https://noita.wiki.gg/wiki/Eye_Messages"
    language: "en"
    kind: "author-spec"
    locator: "East1.png、1x-eyes-east.png 与 1x-eyes-west.png"
  - id: game
    title: "Noita 眼睛谜题 · drawing.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/drawing.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "drawing，图案坐标与点阵绘制"
---

## 介绍
<!-- sources: deck, rows, review -->

《Noita》的眼睛谜题由九段向不同方向注视的眼睛组成。东侧五段、西侧四段，共 86 行、3,108 只眼睛。每三只对应一个字符，因此九段合计 1,036 个字符。普通符文有固定的字母对照，眼睛谜题还要跟踪每个字符出现时的排列。

## 五种方向与交错分行
<!-- sources: rows, deck, impl -->

中心、上、右、下、左依次记作 0、1、2、3、4。把相邻上下两行看成一组，下行向右错开半格。每组三列中，上行记作 a b f，下行记作 c e d。正三角形的读序是 a b c，倒三角形的读序是 d e f。若末尾只有一个正三角形，上行比下行多一只。

:::example 第一组三角形
[输入]
上行 201，下行 032
[结果]
200、231 → 50、66
[说明]
先取上行 2 和 0，再取下行 0。第二个三角形从下行最右的 2 开始，依次取 3、1。
:::

## 三角形的编号
<!-- sources: deck, impl -->

三位方向按五进制读成 25a + 5b + c。理论上有 125 个数值，这套游戏记录只用 0～82。抄录过程中若出现 83 或更大的编号，可以先检查正倒三角形的读序与附近的换行。编号和字符位置是两个量。

:::example 单个正三角形
[输入]
上行 30，下行 0
[结果]
三位 300，编号 75，单独成段时读 A
[说明]
3 × 25 + 0 × 5 + 0 = 75。初始表中的这个编号恰好位于大写 A 所在的位置。
:::

## 段内排列的更新
<!-- sources: deck, review, impl -->

每一段从相同的 83 项次序开始。读出当前编号所在位置对应的字符后，把最后一项移入该位置，原来处在该位置及其后的项随之移动。再把次序分为前 41 项和后 42 项，先取后半的第一项，再取前半的第一项，依次交替取完。段内换行仅改变图形的摆放。

:::example 两次取位
[输入]
三角形编号 75 82
[结果]
Ab
[说明]
首项读 A 后先更新次序，第二项才落在小写 b 的位置。把 82 另起一段读，会失去第一步带来的状态。
:::

## 可逆排版与空格
<!-- sources: rows, impl -->

转写时按字符位置取出当前编号，换成三位五进制，再按正倒三角形的顺序排回两行。英文大小写、数字、空格、句点、逗号和问号有各自的位置。未确认位置不分配替代文字。第四段末尾有一个空格，复制时删去它会少三只眼睛。

:::example 末尾空格
[输入]
大写 A 后接一个空格
[结果]
75 66
[说明]
空格也消耗一步。若只取第一个编号，反向生成的图案会比原图短。
:::

## 截图与逐行校对
<!-- sources: captures, scan, impl, game -->

东侧和西侧的原尺寸阵列图中，一只眼睛占 11 × 7 个像素，同一行相邻中心间隔 12 像素，下一行中心向右错开 6 像素。上缘中央连续三个像素和两端眼角可以确定外框，方向由框内十字形瞳孔相对于中心的偏移确定。按外框定位与按已知原文对照是两步独立的操作。

规则阵列可以根据每行长度和行距划格，以瞳孔相对中心的位置判方向。游戏像素阵列与本站绘制的圆形瞳孔使用不同的采样位置。边框、缩放、背景纹理和裁切都会影响结果。识别不清的位置保留问号，适合先逐行对照，再查看三角形与位置记录。

## 常见误区

- 下行的半格偏移决定三角形的顶点，直接连读两行会改变编号。
- 段落边界才重置顺序，按每行重新开始会改变后续文字。
- 合法编号并不保证抄录正确。前面一个方向错误也能影响后面许多字符。
- 普通符文与眼睛阵列的读法不能互换。
