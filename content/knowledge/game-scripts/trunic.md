---
capabilityId: "native:trunic"
title: "TUNIC 符文"
topicGroup: game-scripts
summary: "Trunic 以英语音素作为书写单位，一枚符文由外框、内线及可选的底圈组成。"
aliases:
  - "Trunic"
  - "Tunic 文字"
  - "小狐狸"
  - "音素拼字"
  - "TUNIC 音标"
sources:
  - id: lang
    title: "Trunic"
    publisher: "TUNIC Wiki"
    url: "https://tunic.wiki/books/secrets/page/trunic"
    language: "en"
    kind: "author-spec"
    locator: "音素组合、外框与阅读次序"
  - id: kt
    title: "Trunic and Tuneic converter"
    publisher: "KonoTyran"
    url: "https://konotyran.github.io/tunic/tuneic.html"
    language: "en"
    kind: "author-spec"
    locator: "音素、笔画与音程对照"
  - id: masks
    title: "TUNIC 符文 · trunic.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/trunic.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "vowels、consonants 与 parsePhonemes"
  - id: game
    title: "TUNIC 符文 · drawing.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/drawing.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "drawing，图案坐标与点阵绘制"
  - id: tune
    title: "TUNIC · Tuneic"
    publisher: "TUNIC Wiki / Bunkle"
    url: "https://tunic.wiki/books/secrets/page/tuneic"
    language: "en"
    kind: "official-doc"
    locator: "Arpeggios 与 Tuneic reference sheet"
---

## 介绍
<!-- sources: lang, kt, masks -->

《TUNIC》的 Trunic 按声音组织文字。字母组合 sh 通常读作一个辅音 /ʃ/，一个字母也可能随单词读出不同的元音。将音标转换为图形和从图形还原音标，都需要先找到实际发音。这里的表包含 24 个辅音和 18 个元音。

## 外框与内线
<!-- sources: lang, kt, game, masks -->

横线作为书写基线。外部轮廓有五段可选线，表示元音。内部有六段可选线，表示辅音。为便于在纯文本中交换，六位辅音掩码和五位元音掩码用句点隔开，最右一位代表各自的第一笔，1 表示该笔出现。

:::example 两个音合写
[输入]
mɪ
[结果]
⟦101000.11000⟧
[说明]
/m/ 取内线第 4、6 位，/ɪ/ 取外框第 4、5 位。两组线段画在同一格中。
:::

## 发音次序
<!-- sources: lang, masks, game -->

同格同时有辅音和元音时，通常先读辅音。底部的小圆圈表示两者次序对调。转录用 ° 记录底圈。圈只作用于所属的那一枚符文，相邻符文的先后次序不变。

同一串音标可能有两种分法。例如 ɪɹ 可以整体记成一个带卷舌音色的元音，也可以将 ɪ 与 ɹ 分开记录。转录时用 ɪ+ɹ 明确指定后者。此时外框写 ɪ，内线写 ɹ，并用底圈表示先读元音。

:::example 相同笔画的两种读音
[输入]
⟦101000.11000°⟧
[结果]
ɪm
[说明]
内外两部分仍分别表示 /m/ 和 /ɪ/。圈把元音调到前面，读音相当于英语 him 去掉开头的 h。
:::

## 连续音素的分组
<!-- sources: kt, masks -->

相邻的辅音与元音可以配成一格，连续的两个辅音各占位置。/tʃ/、/dʒ/ 和 /aɪ/ 等由多个字符写出的音素需要整体读取。空格可以显式结束一格，斜线标出词界。

:::example 连续辅音
[输入]
mɪst
[结果]
⟦101000.11000⟧ ⟦011011.00000⟧ ⟦010101.00000⟧
[说明]
第一格读 /mɪ/。后面的 /s/ 与 /t/ 都没有外部元音笔画，各自成格。
:::

## 符文与旋律的对应
<!-- sources: tune, masks -->

相同的音素还可以表示成 Tuneic 琶音。图形中的内外笔画分别查表，得到两个音区中的音级，再按有无底圈确定上行或下行。图形里相邻的两条笔画并不一定对应相邻音高，两套表的编号不能直接互换。

## 从读音还原词义
<!-- sources: lang, masks -->

读出音标后，词界、语音习惯和上下文会进一步限制拼写。英语中的同音词可以写成相同图案。音标表中的例词用于说明发音，例如 bit 的元音是 /ɪ/，bee 的元音是 /iː/，两者的外框不同。

## 常见误区

- 英语拼写与音素不一一对应，直接把字母逐个代入会改变读音。
- 底圈改变同一格的先后次序，不会把整行倒读。
- 列出的笔画组合有实际字表限制，任选五条外线并不一定对应一个元音。
