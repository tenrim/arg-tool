---
capabilityId: "native:multibase"
title: "Multibase"
topicGroup: special-encoding
summary: "Multibase 用开头的字符声明后续内容采用的编码，读取时先确定前缀，再按对应字表与填充规则还原。"
aliases:
  - "多进制前缀"
  - "多基编码"
  - "多重基数"
sources:
  - id: spec
    title: "Multibase protocol"
    publisher: "Multiformats"
    url: "https://github.com/multiformats/multibase/blob/d7406cdea189b82a0b3937f5737b440f5fa92f92/README.md"
    language: "en"
    kind: "author-spec"
    locator: "Protocol、Prefix 与 Examples"
  - id: mb
    title: "Multibase Table"
    publisher: "Multiformats"
    url: "https://github.com/multiformats/multibase/blob/d7406cdea189b82a0b3937f5737b440f5fa92f92/multibase.csv"
    language: "en"
    kind: "author-spec"
    locator: "字符、格式名称与登记状态"
  - id: rules
    title: "RFC 4648 · Base-N Encodings"
    publisher: "IETF"
    url: "https://www.rfc-editor.org/rfc/rfc4648"
    language: "en"
    kind: "standard"
    locator: "§3–§8，字表、补位和示例"
  - id: impl
    title: "Multibase · multibase.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/multibase.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "multiFormats 与 multi"
  - id: r45
    title: "RFC 9285 · The Base45 Data Encoding"
    publisher: "IETF"
    url: "https://www.rfc-editor.org/rfc/rfc9285"
    language: "en"
    kind: "standard"
    locator: "§3，Base45 字表、字节组和算例"
  - id: radix
    title: "Multibase · radix.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/radix.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "radixDigits 与 radixBytes"
---

## 介绍
<!-- sources: spec, mb -->

不同字节编码可能共用大量字符。Multibase 约定在数据前放一个标识，用以确定后续解读方式。它本身保留原有编码的规则，解码时先分离标识，再处理剩余符号。注册表中的项目有不同成熟度，保留字符没有可直接执行的映射。

## 大小写与填充
<!-- sources: mb, rules, impl -->

例如 f 和 F 都表示十六进制，编码时分别选择小写和大写。b 表示小写无填充 Base32，c 表示带填充的写法。m 和 M 则分别表示无填充和有填充的标准 Base64。前缀本身区分大小写，不能统一转成小写后再判断。

登记表允许部分 Base32 和 Base36 读入器忽略正文大小写。为发现抄写错误，本站对十六进制、Base32、Base32hex 和 Base36 的成对前缀使用严格校验。以 f486a 和 F486A 为例，两种写法均表示字节 48 6A，交叉写成 f486A 或 F486a 时会提示大小写不符。

:::example 同一字节的两种 Base32 表示
[输入]
A
[结果]
bie 或 cie======
[说明]
0x41 对应的 Base32 为 IE======。去掉等号并使用小写后加 b，保留等号时则加 c。
:::

## 十六进制的外层标记
<!-- sources: mb, impl -->

前缀是独立的一项，不应当和正文一起按两位十六进制拆分。若已确定格式为 Multibase，可以利用后续偶数位长度检查十六进制数据是否缺失。

:::example 七个原始字节
[输入]
f4d495354415247
[结果]
MISTARG
[说明]
先去掉首字符 f，再将 4d、49、53、54、41、52、47 恢复为字节。
:::

## 特殊前缀
<!-- sources: mb, impl, r45 -->

Base256Emoji 的标识为 🚀，即一个 Unicode 码点。Proquint 的登记字符为 p，所用形式以 pro- 开始。Base45 的标识 R 后面可能有空格，因为空格本身就在它的 45 项字表中。自动去掉首尾空白会改变一些记录。

:::example 两字节的 Base45
[输入]
RBB8
[结果]
AB
[说明]
去掉 R，B、B、8 的下标分别为 11、11、8。11 + 45 × 11 + 45² × 8 = 16706，对应十六进制 4142。
:::

## 前导零与反向核对
<!-- sources: mb, radix, impl -->

Base36、Base58 等整串转换还要记录原始前导零。按选定格式复算时，先核对正文的原始字节，再核对前缀大小写和填充规则。自然语言里许多单词恰好以 b、f、m 等字母开头，孤立的第一个字符不足以证明使用了这种封装。

## 常见误区

- 前缀并非统一的一个 UTF-16 码元，火箭需要完整读取。
- z 和 Z 分别选择 Bitcoin 和 Flickr 两套 Base58 字表。
- 注册表中的保留项没有对应的可用字表，不能退回某种默认解码。
