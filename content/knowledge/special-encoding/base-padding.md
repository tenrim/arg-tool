---
capabilityId: "native:base-padding"
title: "Base64／Base32 填充位检查"
topicGroup: special-encoding
summary: "Base64 和 Base32 最后一个数据字符可能含未用低位。逐段读出这些位，可以检查编码是否规范。"
aliases:
  - "Base64 隐写"
  - "Base32 隐写"
  - "补位"
  - "填充位提取"
  - "pad bits"
  - "Steg64"
sources:
  - id: rules
    title: "RFC 4648 · Base-N Encodings"
    publisher: "IETF"
    url: "https://www.rfc-editor.org/rfc/rfc4648"
    language: "en"
    kind: "standard"
    locator: "§3–§8，字表、补位和示例"
  - id: impl
    title: "Base64／Base32 填充位检查 · padding.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/padding.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "inspectPadding、paddingReport 与 embedPadding"
  - id: bits
    title: "Base64／Base32 填充位检查 · bits.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/bits.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "groups、unpack 与 readFixed"
---

## 介绍
<!-- sources: rules, impl -->

Base64 以六位表示一个数据字符，Base32 以五位表示一个数据字符。原始数据按整字节计数，末组有时用不满最后一个字符。RFC 4648 第 3.5 节要求规范编码将未使用的位设为零。宽松解码器可能舍弃这些位，于是两种不同的字符串可以还原出相同字节。

## 等号和空余位
<!-- sources: rules, bits, impl -->

末尾的等号负责把整个编码补到完整的字符块。可以额外取出的位位于最后一个非等号字符的低位。设数据字符数为 n，每个字符宽 k 位，则未用位数为 nk 除以 8 的余数，前提是 n 符合完整字节的分组长度。

:::example 相同的明文
[输入]
TQ== 和 TR==
[结果]
两段的普通字节都是 4D，即 M。低四位依次为 0000 和 0001。
[说明]
T 是 010011，Q 是 010000，R 是 010001。取前八位都得到 01001101。规范形式均为 TQ==。
:::

## Base32 的末组
<!-- sources: rules, impl -->

Base32 的完整块包含五个字节、八个字符。剩余一、二、三、四个字节时，非等号字符分别为二、四、五、七个，未使用位依次为二、四、一、三位。切换成 Base32 Hex 后，宽度相同，字表顺序不同。

:::example 两位容量
[输入]
IE====== 与 IF======
[结果]
都还原为 A。末两位依次是 00 和 01。
[说明]
I 的下标是 8，二进制 01000。E 和 F 对应 00100、00101。拼接后前八位为 01000001。
:::

## 逐段拼接
<!-- sources: rules, impl -->

每个独立编码段各自计算剩余位数。按段落顺序从左到右连接低位，保留所有零。满八位的部分可以转为字节，不足八位的部分单独记录。仅用于排版的折行需要先合为同一段。

:::example 提取一个字节
[输入]
TU==
TR==
[结果]
0100 0001 → 41 → A
[说明]
第一段的 U 是 010100，低四位为 0100。第二段的 R 贡献 0001。两段各自的规范形式仍为 TQ==。
:::

## 容量与规范化
<!-- sources: rules, impl -->

给定多段载体，总容量等于各段未用位数之和。写入时先保留每个末字符中属于原文的高位，再放入附加位串。未用完的容量补零。将载体正常解码后再规范编码，这些额外位就会消失。异常补位也可能来自不规范的实现，需结合题目验证。

## 常见误区

- 等号的数量不等于可以提取的位数。
- 整块编码没有额外容量，强行取末位会读到原文。
- 尾部的零可能是有效数据，缺少长度信息时不能自动去掉。
