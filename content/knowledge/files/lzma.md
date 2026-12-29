---
capabilityId: pair:LZMA%20Compress
title: LZMA 压缩与解压
topicGroup: file-compression
summary: 解释 LZMA 的字典匹配与范围编码，识别 LZMA-Alone 外层。
aliases:
  - LZMA Compress
  - LZMA Decompress
  - LZMA-Alone
  - LZMA 字典
sources:
  - id: sdk
    title: LZMA Specification
    publisher: Igor Pavlov / LZMA SDK
    url: https://github.com/jljusten/LZMA-SDK/blob/master/DOC/lzma-specification.txt
    language: en
    kind: author-spec
    locator: LZMA 数据流模型、范围解码和头部结构
  - id: xz
    title: XZ File Format
    publisher: Lasse Collin / XZ Utils
    url: https://tukaani.org/xz/xz-file-format.txt
    language: en
    kind: author-spec
    locator: XZ 容器标识与独立块结构
  - id: alone
    title: The .lzma File Format
    publisher: XZ Utils
    url: https://github.com/tukaani-project/xz/blob/master/doc/lzma-file-format.txt
    language: en
    kind: author-spec
    locator: Uncompressed Size、End of Payload Marker 与旧版解码器兼容性
  - id: engine
    title: CyberChef 11.5.0 压缩模块
    publisher: GCHQ
    url: /vendor/cyberchef/modules/Compression.js
    language: en
    kind: implementation
    locator: LZMA Compress 的模式、字典和压缩数据流
  - id: bytes
    title: LZMA-Alone 字节读写
    publisher: 迷雾工具箱
    url: /chef-tools/lzma-bytes.js
    language: zh-CN
    kind: implementation
    locator: withEndMarker、lzmaBytes
---

## 介绍
<!-- sources: sdk, xz -->
LZMA 利用先前出现的数据作为字典，以距离和长度表示重复序列，再用范围编码压缩这些符号。LZMA 数据可以被多种文件容器包裹，单一 .lzma 与 .xz 的文件结构并不一样。

## 头部与字典配置
<!-- sources: sdk, alone, bytes -->
LZMA-Alone 的头部占 13 字节。第一个字节是模型属性，随后四字节记录字典大小，接着八字节记录未压缩长度。两个整数采用小端顺序。长度字段的八个字节全为 FF 时表示长度未知，解码器读到结束标记时停止。头部之后是实际的 LZMA 数据流。

## 模式与兼容性
<!-- sources: sdk, xz, alone, engine, bytes -->
压缩模式影响字典大小等编码策略。LZMA-Alone 可同时给出已知长度和结束标记，部分解码器会拒绝这种组合。本站保留压缩数据和结束标记，把长度字段置为未知。解压时兼容带明确长度的旧文件和长度未知的文件。

## 小字节样本
<!-- sources: sdk, engine, bytes -->
以下样本按模型属性、字典大小和未压缩长度分组列出头部。

:::example 五字节正文
[输入]
HELLO，模式 1
[结果]
头部 5D 00000100 FFFFFFFFFFFFFFFF，总长 28 字节
[说明]
字典大小为 65536 字节，解压得到 5 字节的 HELLO。
:::

:::example 调高模式
[输入]
HELLO 重复五次，模式 9
[结果]
头部 5D 00000002 FFFFFFFFFFFFFFFF，总长 30 字节
[说明]
小端字典字段为 0x02000000，解压得到 25 字节。
:::

:::example 保留不可打印样本
[输入]
00 01 FF 00，模式 1
[结果]
压缩后为 27 字节，解压得到 00 01 FF 00
[说明]
零字节和 FF 都属于原始内容。比较二进制文件时需检查解压后的完整字节序列。
:::

## 使用外部解码器核对
<!-- sources: sdk, alone, bytes -->
外部解码器应选择 LZMA-Alone 格式。用 liblzma 直接解压上述三份导出文件，依次得到 5、25 和 4 字节。压缩结果的总长度包含头部，不能从文件总长直接推算正文的字节数。

## 常见误区
- LZMA 是算法，XZ 是专门的封装格式。
- 长度字段全为 FF 表示长度未知，空文件解压后的字节数才是零。
- 不同压缩模式的流可还原为同一份数据。
