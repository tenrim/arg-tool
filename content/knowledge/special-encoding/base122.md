---
capabilityId: "native:base122"
title: "Base122"
topicGroup: special-encoding
summary: "Base122 以七位读取字节流，用额外的 UTF-8 字符表示六种特殊值和它们的后续分组。"
aliases:
  - "Base 122"
  - "七位转义编码"
sources:
  - id: source
    title: "Base122 implementation"
    publisher: "Kevin Albs"
    url: "https://github.com/kevinAlbs/Base122/blob/b62945c2733fa4da8792a1071e40a8b326e8dd1b/base122.js"
    language: "en"
    kind: "implementation"
    locator: "kIllegals、kShortened、encode 与 decode"
  - id: utf8
    title: "RFC 3629 · UTF-8"
    publisher: "IETF"
    url: "https://www.rfc-editor.org/rfc/rfc3629"
    language: "en"
    kind: "standard"
    locator: "§3 与 §4，UTF-8 字节序列"
  - id: impl
    title: "Base122 · wide.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/wide.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "illegal122、escaped7 与 base122"
  - id: conv
    title: "Base122 · conversion.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/conversion.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "convertBytes、decodeOutput 与字节视图"
---

## 介绍
<!-- sources: source, utf8 -->

Base122 的名称来自 128 个七位值中有 122 个可以直接写出。其余六种值需要经过特殊处理。与对 122 取余的整体进制转换不同，这种规则从头到尾按七位切分，输出以 UTF-8 保存。

## 七位与六个特殊值
<!-- sources: source, impl -->

从最高位开始取七位，最后不足七位时在右侧补零。值 0、10、13、34、38、92 分别对应空字符、换行、回车、双引号、与号和反斜杠。其他值直接作为相应的 ASCII 字符。

:::example 前导空格
[输入]
A
[结果]
两个字符，码点为 U+0020、U+0040。
[说明]
01000001 切出 0100000 和 1。后者补零后为 1000000。十进制 32 是空格，64 是 @，开头空格不能删去。
:::

## 合并相邻分组
<!-- sources: source, impl, utf8 -->

遇到特殊值时，先记下它在六项表中的序号 i。若还有下一组七位值 x，就把两组装入一个码点，数值为 (2i + 1) × 128 + x。这个码点保存为两个 UTF-8 字节，接收方据此还原两个七位组。

:::example 两个零组
[输入]
十六进制 00
[结果]
U+0080，保存为 C2 80。
[说明]
第一个零在特殊表中的序号为 0，第二个七位值也为 0。因此码点等于 128。
:::

## 单独的特殊尾组
<!-- sources: source, impl -->

如果特殊值恰好位于最后，已没有下一组可合并，就用 15 × 128 加该特殊值作为短尾码点。反向时它只贡献一个七位组。对恢复出的位串再按八位组装，舍去合法的末端补零。

:::example 三组零
[输入]
十六进制 00 00
[结果]
U+0080、U+0780
[说明]
十六位产生三个七位组。前两组合并为 U+0080，第三组单独以 U+0780 表示。
:::

## 文本传输的边界
<!-- sources: source, conv -->

七位取值中还有其他控制字符。空格、制表符及看不见的码点在不同聊天窗口中可能被删除。对照编码文件的十六进制视图可以核实第一项是否仍在、特殊值是否保持为同一个 UTF-8 序列。

## 常见误区

- 名称中的 122 不能用作整体整数转换的除数。
- 开头的空格可能属于数据。
- 每个可见符号携带的七位组数不同，无法按字符数直接估算原字节数。
