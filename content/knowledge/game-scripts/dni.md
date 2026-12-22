---
capabilityId: "native:dni"
title: "D’ni 数字系统"
topicGroup: game-scripts
summary: "D’ni 数字每格有 25 种常规取值，一格内叠合两套笔画，多格之间按 25 的幂进位。"
aliases:
  - "D'ni"
  - "Myst"
  - "Riven"
  - "神秘岛"
  - "丹尼数字"
  - "25进制"
  - "Dni"
sources:
  - id: ref
    title: "D’ni Mathematics"
    publisher: "The D’ni Desk Reference"
    url: "https://dnidesk.mystlibrary.org/math1.html"
    language: "en"
    kind: "author-spec"
    locator: "0～24 数表、旋转构形与特殊 25"
  - id: impl
    title: "D’ni 数字系统 · dni.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/dni.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "dni，大整数与二十五进制数位"
  - id: game
    title: "D’ni 数字系统 · drawing.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/drawing.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "drawing，图案坐标与点阵绘制"
---

## 介绍
<!-- sources: ref, impl -->

《Myst》和《Riven》中的 D’ni 数码按二十五进制组织。一个常规数位可以表示 0 到 24。识别图案时，先在每一个方框里读出一个数值，再按方框所在的位置计算总值。

## 同一格内的两组笔画
<!-- sources: ref, game -->

数字 1 到 4 的笔画构成基本形状。对应形状逆时针转九十度后，分别代表 5、10、15、20。把两者叠放在同一框内，就可以用 5q + r 表示一个数位，其中 q 和 r 均从 0 到 4。零单独写成框中的一点。

:::example 一格中的叠合
[输入]
17
[结果]
[17]
[说明]
17 = 3 × 5 + 2。把基本形 3 逆时针转九十度，再叠上基本形 2。两部分共用同一个框。
:::

## 跨格进位
<!-- sources: ref, impl -->

最右一格权重是 1，向左一格为 25，再向左一格为 625。读数时从最左格开始，把已经读出的值乘以 25，再加上下一格的值。每一格都按这个步骤处理，始终使用整数运算。

:::example 两格合读
[输入]
[1] [17]
[结果]
42
[说明]
左边的 1 在二十五位，右边的 17 在个位，计算 1 × 25 + 17 得到 42。
:::

## 十进制反向分解
<!-- sources: ref, impl -->

把十进制整数反复除以 25，每次记录余数。最先得到的是最右格，最后一次除法的余数位于最左格。中途出现的零余数也有位置意义，不能略去。

:::example 三格读数
[输入]
2026
[结果]
[3] [6] [1]
[说明]
2026 除以 25 商 81 余 1，81 除以 25 商 3 余 6。倒序写出 3、6、1，复核 3 × 625 + 6 × 25 + 1 = 2026。
:::

## 特殊的二十五
<!-- sources: ref, game, impl -->

单独表示 25 时还可以见到方框中的交叉符号。它有自己的用法，普通多位数仍按 0 到 24 进位。转录用 [X] 标出这个独立符号，可以与表示数值的两格写法区分开。

:::example 两种表示
[输入]
25
[结果]
[1] [0] 或独立的 [X]
[说明]
第一种写法保留个位的零，第二种只占一个特殊框。625 的常规表示为 [1] [0] [0]。
:::

## 常见误区

- 框内笔画叠合使用五的倍数，方框之间则按二十五进位。
- 中间和末尾的零会改变高位权重。
- 交叉符号表示独立的 25，不能在多位数中任意充当普通数位。
