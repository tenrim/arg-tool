---
capabilityId: "native:ecoji"
title: "Ecoji"
topicGroup: special-encoding
summary: "Ecoji 让四个表情承载五个字节。V1 与 V2 在部分字表和末组的写法上不同。"
aliases:
  - "Ecoji V1"
  - "Ecoji V2"
  - "表情编码"
  - "Emoji 1024"
sources:
  - id: spec
    title: "Ecoji encoding standard"
    publisher: "Keith Turner"
    url: "https://github.com/keith-turner/ecoji/blob/4fa89caba4061009a0398db6916fadf4ace3b109/docs/encoding.md"
    language: "en"
    kind: "author-spec"
    locator: "Encoding、New lines 与兼容性"
  - id: enc
    title: "Ecoji v2 · encode.go"
    publisher: "Keith Turner"
    url: "https://github.com/keith-turner/ecoji/blob/4fa89caba4061009a0398db6916fadf4ace3b109/v2/encode.go"
    language: "en"
    kind: "implementation"
    locator: "末组编码与四字节尾符"
  - id: impl
    title: "Ecoji · emoji.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/emoji.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "encodeEcoji、ecoGroup 与 decodeEcoji"
---

## 介绍
<!-- sources: spec, enc -->

Ecoji 用 1,024 种表情表示十位数。五个字节等于四十位，刚好可以分成四组。两版均以这个大小为完整块，另有一个咖啡杯和四个用于表示特定末尾的符号。读取时要按 Unicode 码点确定表情的序号。

## 整组对照
<!-- sources: spec, impl -->

把五个字节按高位在前连成一串，每十位取一个值，分别查当前版本的字表。表情的外观和名称都不参与数值计算。V1 与 V2 有部分表情相同且位置一致，但两个版本的完整表并不相同。

:::example 五字节整块
[输入]
ABCDE
[结果]
V1 为 🏓🇹🎞🌋，V2 为 🏓🛕🧆🌋。
[说明]
开头和末尾的十位数在两版中映射到相同表情，中间两项的表情不同。
:::

## 不足四字节的尾组
<!-- sources: enc, impl -->

剩下一至三个字节时，以 0 补足所需的十位组。V1 把末组剩余位置全部填成 ☕，V2 只写一个 ☕。解码必须同时看数据表情数和咖啡杯数。

:::example 一个字节
[输入]
A
[结果]
V1 为 🏒☕☕☕，V2 为 🏒☕。
[说明]
0x41 后补两位 0，得到序号 260。只需一枚数据表情即可容纳这八位。
:::

## 四字节的末两位
<!-- sources: enc, impl -->

四个字节共有三十二位。先按正常字表记录三十位，最后两位共四种取值，用四个特殊尾符之一记录。它们表示的仍是有效数据，不能像普通的填充字符一样直接去掉。

:::example 尾数为零
[输入]
ABCD，V2
[结果]
🏓🛕🧆🥷
[说明]
D 的字节为 0x44，最低两位是 00，第四位因此写为 V2 这组尾符中的第一项。
:::

## 换行与版本
<!-- sources: spec, impl -->

换行可用于长串排版。按组核对时，每一组内的表情和尾符必须来自一套相容的规则。拼接了多段完整编码的材料可以逐组读回。若聊天软件额外插入了选择符，目测数量可能与实际码点数量不同。

## 常见误区

- 咖啡杯的个数与版本有关，统一删掉会破坏末组长度。
- 四字节的第四枚符号保存两位数据。
- 同样是一串表情，Ecoji 和逐字节的 Base256Emoji 使用不同字表和组宽。
