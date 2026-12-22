---
capabilityId: "native:base36-bytes"
title: "Base36 字节编码"
topicGroup: special-encoding
summary: "Base36 字节编码把字节流的有效部分视为大端整数，并为每个前导零字节保留一个独立零字符。"
aliases:
  - "Base36"
  - "Base 36"
  - "36进制字节"
  - "保留前导零"
sources:
  - id: ref
    title: "base-x"
    publisher: "CryptoCoinJS"
    url: "https://github.com/cryptocoinjs/base-x"
    language: "en"
    kind: "author-spec"
    locator: "Algorithm 与 leading zeroes"
  - id: mb
    title: "Multibase Table"
    publisher: "Multiformats"
    url: "https://github.com/multiformats/multibase/blob/d7406cdea189b82a0b3937f5737b440f5fa92f92/multibase.csv"
    language: "en"
    kind: "author-spec"
    locator: "字符、格式名称与登记状态"
  - id: impl
    title: "Base36 字节编码 · multibase.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/multibase.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "base36、integerCodec 与 k、K 前缀"
  - id: radix
    title: "Base36 字节编码 · radix.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/radix.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "radixDigits 与 radixBytes"
  - id: conv
    title: "Base36 字节编码 · conversion.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/conversion.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "convertBytes、decodeOutput 与字节视图"
---

## 介绍
<!-- sources: ref, mb -->

Base36 使用十个数字和二十六个英文字母。字节形式既要表示大小，还要区分前导零。它约定把字节流的有效部分转成三十六进制，同时把开头每个值为 0 的字节写成字符 0。

## 字表和整数
<!-- sources: impl, radix -->

数字 0～9 的值不变，a～z 依次对应 10～35。原始序列按大端方式合成整数，即每读入一个字节，就将已有值乘以 256 再加新字节。之后反复除以 36，将余数倒序写成字符。

:::example 单字节
[输入]
A
[结果]
1t
[说明]
A 的字节值是 65。65 = 1 × 36 + 29，下标 29 对应 t。
:::

## 保留长度信息
<!-- sources: ref, radix -->

普通整数中的前导零不会改变数值，但原始文件 41、00 41 与 00 00 41 的长度不同。将零字节独立计数后，即使有效整数相同也能在解码时恢复各自的长度。

:::example 带零字节
[输入]
十六进制 00 00 41
[结果]
001t
[说明]
开头有两个完整的零字节，余额 41 转为 1t。转回时先写两个 00，再接 41。
:::

## 反向读取
<!-- sources: impl, radix -->

先取出所有前导零。余下各字符按 36 倍累加得到整数，把整数按最少需要的字节数拆回大端序列。若全部都是零字符，原始数据就只有对应数量的零字节，无需另加一个数值零。

:::example 两个连续字节
[输入]
cw2
[结果]
41 42，即 AB。
[说明]
c、w、2 分别表示 12、32、2。12 × 36² + 32 × 36 + 2 = 16706，分成两个字节恰为 65、66。
:::

## 区分数据来源
<!-- sources: mb, conv, impl -->

将十进制数 65 换成三十六进制，得到 1t。若输入的是两个可见字符 6、5，对应的 UTF-8 字节却是 36 35，不能按十进制 65 理解。Multibase 另加 k 或 K 标明 Base36 格式，独立字节形式不使用这个标识。

## 常见误区

- 单个 0 代表一个完整零字节，不能按一位二进制零处理。
- 同一数值的字节序与十进制数字字符串通常产生不同结果。
- 大写和小写在这张表中表示相同数值，不能把它当成区分大小写的 Base62。
