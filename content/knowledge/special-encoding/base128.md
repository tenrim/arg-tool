---
capabilityId: "native:base128"
title: "Base128"
topicGroup: special-encoding
summary: "Base128 的基本单位是七位。不同项目在尾组、字表和转义上的约定决定了数据能否互通。"
aliases:
  - "Base 128"
  - "rpuntaie"
  - "bddjr"
  - "code4fukui"
  - "7位编码"
sources:
  - id: r
    title: "base128 · Python implementation"
    publisher: "Roland Puntaier"
    url: "https://github.com/rpuntaie/base128/blob/11adfaf80a913bbf6959c05e0700417e1d036384/base128/base128.py"
    language: "en"
    kind: "implementation"
    locator: "utf8859、_encode_chunk、encode 与 --chunksize"
  - id: f
    title: "Base128.js"
    publisher: "code4fukui"
    url: "https://github.com/code4fukui/Base128/blob/a75829e90ede9625942211baff03abbb6307f51f/Base128.js"
    language: "en"
    kind: "implementation"
    locator: "escapechr、encode、decode"
  - id: b
    title: "base128-ascii · Pure JS"
    publisher: "bddjr"
    url: "https://github.com/bddjr/base128/blob/5d2c673cc406e383f776c6d8aa61d119e692a6d3/src/pure.mjs"
    language: "en"
    kind: "implementation"
    locator: "encode、toJSTemplateLiterals、parseJSTemplateLiterals"
  - id: impl
    title: "Base128 · wide.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/wide.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "base128 与 escaped7"
  - id: literal
    title: "Base128 · template.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/template.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "packLiteral 与 unpackLiteral"
  - id: conv
    title: "Base128 · conversion.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/conversion.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "convertBytes、decodeOutput 与字节视图"
---

## 介绍
<!-- sources: r, f, b -->

一个七位数可以表示 0～127。输入为八位字节时，七个字节共 56 位，恰好切成八个七位数。Base128 这一名称描述了字表容量，但没有指定字表次序、末组计数和特殊字符的保存办法。相同的一段数据因而有多种互不通用的写法。

## 分块与尾数
<!-- sources: r, impl -->

rpuntaie 的实现把字节流从高位依次切开，最后不足七位的数直接按已有位数取值。末尾另写原始字节数除以块长所得的余数。块长取小于 128 的正七倍数，库默认值为 7，命令行默认值为 70。拉丁表开头是数字、英文字母，随后才是扩展字符。

命令行生成分块文件时，文件头可声明 ISO-8859-1、5 或 7。写入数据的字节表使用同一份 defaultchars。将这些字节送给不同的字符集显示，与直接按公开的西里尔或希腊字符表选字并不总是一致。遇到无法显示的字节，应保留原文件，避免文本编辑器以替代字符覆盖原值。

:::example 拉丁表的短组
[输入]
A，块长 7
[结果]
W11
[说明]
A 的字节为 01000001，前七位 0100000 等于 32，对应 W。余下的一位为 1，最后再写原始长度余数 1。
:::

:::example 完整的七字节
[输入]
MISTARG，拉丁表，块长 7
[结果]
cÏgrY5aÄ0
[说明]
56 位产生八个数据字符，最后的 0 表示原始长度是块长的整数倍。在块长 70 的约定下，最后一位会是 7。
:::

## 七位直写和转义
<!-- sources: f, b, impl -->

bddjr 的 ASCII 形式把最后一组缺失的低位补零，再将每个七位数作为 ASCII 值写出。code4fukui 会把空字符、制表、换行等指定值与下一个七位数组合，用扩展字符记录。只有特殊值且末组不完整时，使用单独的短尾标记。

:::example 一个零字节
[输入]
十六进制 00
[结果]
bddjr 为 00 00 两个字节，code4fukui 为 U+0080，rpuntaie 拉丁表为 001。
[说明]
两组零在直写时各占一个字节。转义形式合并这两组，拉丁表还会增加长度字符。
:::

## 模板字面量
<!-- sources: b, literal -->

原始 ASCII 中可能出现回车、反斜杠、反引号和零值。模板形式额外加上定界符，并按规则转义可能改变文本含义的部分。解读时只还原字符转义。带插值表达式或其他脚本的输入不属于这种数据格式。

## 格式判断
<!-- sources: conv, impl -->

自动比较会按不同规则检查字表范围、尾组和补位。多个实现能给出完全相同的字节时，可以合并显示；若给出不同字节，则需要保留全部读法。自定义表需要知道 128 个字符的准确顺序。原值中有回车或空字节时，文件比复制框更能保留细节。

## 常见误区

- Atom128 是替换字母表的 Base64，单组仍为六位。
- 块长用于解释结尾的长度信息，不能仅看主体字符确定。
- 七位直写仍可能含控制字符。文本框中的可见字数不能代替字节长度。
