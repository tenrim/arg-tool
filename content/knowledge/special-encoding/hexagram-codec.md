---
capabilityId: "native:hexagram-codec"
title: "六十四卦编码"
topicGroup: special-encoding
summary: "六十四个卦象可以表示六位数。卦序决定了每个数对应的图案，卦名也能用来转录同一序列。"
aliases:
  - "易经编码"
  - "卦象"
  - "Hexagram"
  - "卦名编码"
  - "八卦编码"
sources:
  - id: q
    title: "hexagram-encode"
    publisher: "qntm"
    url: "https://github.com/qntm/hexagram-encode/blob/808ffd1853dfb83f4350450167f8f9c937fc9a4d/src/index.js"
    language: "en"
    kind: "implementation"
    locator: "alphabet 与 Base64 字符替换"
  - id: k
    title: "Hexagram.kt"
    publisher: "wuyr"
    url: "https://github.com/wuyr/HexagramDecoder/blob/6f6c957fabc49be4d6501ab3c9d7f1943b4c465d/app/src/main/java/com/wuyr/hexagram/Hexagram.kt"
    language: "en"
    kind: "implementation"
    locator: "卦象表和卦名互转"
  - id: rules
    title: "RFC 4648 · Base-N Encodings"
    publisher: "IETF"
    url: "https://www.rfc-editor.org/rfc/rfc4648"
    language: "en"
    kind: "standard"
    locator: "§3–§8，字表、补位和示例"
  - id: impl
    title: "六十四卦编码 · wide.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/wide.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "hexagram、parseNames 和异体卦名"
---

## 介绍
<!-- sources: q, k, rules -->

六位二进制数共有 64 种可能，恰与六十四卦的数量相同。把三个字节的二十四位分成四组，即可用四个卦象写出。卦象在这里充当数码。不同编码者选取的卦序会改变每一项的数值。

## 爻位次序
<!-- sources: q, impl -->

qntm 表的开头是 ䷁、䷗、䷆、䷒，末项为 ䷀。输入从高位开始分组，末组不足六位时向右补零。需要补齐四个位置的部分用 ☯ 标出，与 Base64 中等号所处的位置相同。

:::example 全零字节
[输入]
十六进制 00
[结果]
䷁䷁☯☯
[说明]
前六位是零，剩余两位补四个零，仍为下标 0。两项都是坤，余下两格为填充。
:::

## 文王卦序
<!-- sources: k, impl -->

按文王卦序排列时，乾、坤、屯、蒙位于开头。相同下标因此可能对应完全不同的卦象。按这一顺序书写的材料可以省去等号，必要的尾长信息通过分组长度推定。

:::example 同一字节的两套卦序
[输入]
A
[结果]
爻位表 ䷇䷇☯☯，文王卦序的简体卦名为随随。
[说明]
01000001 分为 010000 和 01，第二组补零后也是 010000。两次查下标 16，在两套表里分别得到比与随。
:::

## 卦名的切分
<!-- sources: k, impl -->

有些卦名占一个汉字，有些占两个。先识别完整名称再换成卦象。例如“小畜”占一个六位组。繁简写法和部分项目沿用的字形，如復、复、複，也可指向同一个卦象。

:::example 三个卦名
[输入]
随噬嗑小畜，文王卦序
[结果]
AB
[说明]
逐项查下标得到 16、20、8，恢复 010000 010100 001000，去掉最后两个补零位得到 41 42。
:::

## 对照与复算
<!-- sources: rules, q, impl -->

三字节整组无需填充。只剩一个或两个原始字节时分别需要两个或三个数据卦。原文 MISTARG 共七字节，按爻位表得到 ䷻䷦䷕䷻䷾䷎䷣䷜䷂䷓☯☯。材料中有阴阳符号时，可把它作为格式依据，再检查还原出的字节与题意是否吻合。

## 常见误区

- 同一卦象在两套字表中的下标可能不同。
- 卦名的字数和数据组数不能直接画等号。
- 末尾只有一个六位数据组无法组成完整字节。
