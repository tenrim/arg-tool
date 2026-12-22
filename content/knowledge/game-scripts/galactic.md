---
capabilityId: "native:galactic"
title: "Minecraft 标准银河字母"
topicGroup: game-scripts
summary: "标准银河字母将 26 个英文字母映射为图形，点阵、近似字符和私用区记号是三种不同的转录形式。"
aliases:
  - "SGA"
  - "Standard Galactic Alphabet"
  - "附魔台"
  - "附魔文字"
  - "我的世界"
  - "Commander Keen"
sources:
  - id: chart
    title: "Standard Galactic Alphabet"
    publisher: "Minecraft Wiki"
    url: "https://minecraft.wiki/w/Standard_Galactic_Alphabet"
    language: "en"
    kind: "author-spec"
    locator: "Alphabet 与游戏中的书写用途"
  - id: pua
    title: "SGA Encoder"
    publisher: "Standard Galactic"
    url: "https://github.com/standardgalactic/sga-encoder"
    language: "en"
    kind: "author-spec"
    locator: "私用区编码约定"
  - id: table
    title: "Minecraft 标准银河字母 · tables/glyphs.js"
    publisher: "迷雾工具箱"
    url: "/vendor/puzzle-codecs/tables/glyphs.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "runes、zu、galactic 与 moves 字形表"
  - id: impl
    title: "Minecraft 标准银河字母 · glyphs.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/glyphs.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "similar、privateUse 与 glyphCodec"
  - id: game
    title: "Minecraft 标准银河字母 · drawing.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/drawing.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "drawing，图案坐标与点阵绘制"
---

## 介绍
<!-- sources: chart, pua -->

标准银河字母常缩写为 SGA。它在《Commander Keen》系列和《Minecraft》的附魔界面中使用图形来代替英文字母。转写可以还原字母顺序，文字的实际含义仍要结合所在作品和场景理解。

## 字形与格子
<!-- sources: chart, table, impl -->

字母位置从 A 到 Z 固定不变。这里的点阵把每枚符号放入七列七行的格子，实点和空点分别记作 1、0。图案按格子排列，单词中的空格也留出一格。格子是本工具的制图约定，不要求原游戏使用同一字号。

:::example 首字母的点阵
[输入]
A
[结果]
0011100
0100010
0100010
0100000
0100000
0100000
1100000
[说明]
先核对上方的弧形，再看向左下方伸出的笔画。外边留白保留了符号相对位置。
:::

## 相似字符
<!-- sources: impl, table -->

常见的文字版会借用多个文字系统中的近似符号。某些字母需要连续两个字符合写。反向转录时按整张对应表拆分，避免把一个图形中的两个部分当成两个字母。

:::example 词的转写
[输入]
MIST
[结果]
ᒲ╎ᓭℸ
[说明]
依次查 M、I、S、T 的近似书写。字体改变会影响外观，码点序列仍由这里所选的表决定。
:::

## 私用区表示
<!-- sources: pua, impl -->

另一种做法将 26 个字母依次放入 Unicode 私用区。采用 U+EB40 为起点时，把从零开始的字母序号加到这个数上即可。私用区的具体字形由配套字体决定。

:::example 区间边界
[输入]
A 和 Z
[结果]
U+EB40 和 U+EB59
[说明]
Z 的序号是十进制 25，也就是十六进制 19。EB40 加 19 等于 EB59。
:::

## 图形转录与使用范围
<!-- sources: chart, impl, game -->

截图中的符号适合对照字形逐一录入，已复制的文字则要先辨认它属于近似字符还是私用区。点阵或导出的图案可以脱离配套字体查看。附魔界面的文字和最终物品效果没有逐字对应的关系。

## 常见误区

- 近似字形来自借用的字符，其原语言读音与银河字母无关。
- 方框或空白可能表示缺少私用字体，不能直接判作空格。
- 字母大小写在转写后合并，附魔台文字也不能用于推算物品效果。
