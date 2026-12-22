---
capabilityId: "native:tuneic"
title: "TUNIC 音乐语言"
topicGroup: game-scripts
summary: "Tuneic 将 Trunic 的音素映射到不同音区的五声音阶琶音，音程关系与演奏方向共同记录读音。"
aliases:
  - "Tuneic"
  - "TUNIC 琶音"
  - "TUNIC 旋律"
  - "音乐音素"
sources:
  - id: tune
    title: "TUNIC · Tuneic"
    publisher: "TUNIC Wiki / Bunkle"
    url: "https://tunic.wiki/books/secrets/page/tuneic"
    language: "en"
    kind: "official-doc"
    locator: "Arpeggios 与 Tuneic reference sheet"
  - id: kt
    title: "Trunic and Tuneic converter"
    publisher: "KonoTyran"
    url: "https://konotyran.github.io/tunic/tuneic.html"
    language: "en"
    kind: "author-spec"
    locator: "音素、笔画与音程对照"
  - id: masks
    title: "TUNIC 音乐语言 · trunic.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/trunic.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "vowels、consonants 与 parsePhonemes"
  - id: music
    title: "TUNIC 音乐语言 · music.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/music.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "noteName 与 midiNote，带八度的音名"
  - id: audio
    title: "音符与波形合成 · playback.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/playback.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "melodyBytes，音高与播放频率的换算"
---

## 介绍
<!-- sources: tune, kt -->

《TUNIC》中的一部分旋律使用与书写系统相同的音素。一个琶音由若干个依次奏出的音组成。比较这些音相对于组内最低音的位置，可以查到相应的辅音和元音。每组音的分界和升降方向都需要保留。

## 相对音级和半音距离
<!-- sources: tune, masks, music -->

以组内最低音为 1，第一层的 1、2、3、5、6、8 分别高出 0、2、4、7、9、12 个半音。更高一层的 2′、3′、5′、6′、8′ 分别高出 14、16、19、21、24 个半音。输入时可用半角撇号标记高音区。

:::example 相同的相对音程
[输入]
C4 D4 或 D4 E4
[结果]
s
[说明]
两组最低音相差两个半音，组内也都相差两个半音。两者都是音级 1、2，读作 /s/。
:::

## 两个音区
<!-- sources: tune, kt, masks -->

最低音为共同参照。较低音区决定辅音，较高音区记录元音。单独的元音仍需要保留最低参照音。只有低音区出现额外音时，可能表示独立辅音。

:::example 音素配对
[输入]
mɪ，最低音 C4
[结果]
C4 G4 E5 C6
[说明]
/m/ 的音级为 1、5，/ɪ/ 加入高音区的 3′、8′。相对于 C4 的距离依次是 0、7、16、24 个半音。
:::

## 琶音的方向
<!-- sources: tune, masks -->

上行琶音先读辅音再读元音。下行琶音对应符文下方的小圆圈，先读元音。把一组音从低到高排序有助于核对音程，但必须另记原本的演奏方向。

:::example 逆向琶音
[输入]
C6 E5 G4 C4
[结果]
ɪm
[说明]
最低音仍为 C4，两个音区的音级没有变化。此组从高往低播放，因而读作 /ɪm/。
:::

## 分组和变音
<!-- sources: tune, masks, music -->

以竖线分开相邻琶音，斜线分词，避免将多个音素连成一条过长的音阶。部分音在图表中允许低半音，非八度目标音可按此约定匹配。严格检查时关闭该选项。起音与八度本身不按这条容差移动。

:::example 连续三组
[输入]
C4 G4 E5 C6 | C4 D4 | C4 E4 A4
[结果]
mɪ s t
[说明]
按竖线依次读出带元音的 /mɪ/ 和两个独立辅音 /s/、/t/。
:::

## 试听与转录
<!-- sources: masks, music, audio -->

音名由字母、升降号和八度组成。以 A4 为 440 Hz 时，向上 n 个半音的频率是 440 × 2^(n/12) Hz。录入的音程可以从选定起音重新演奏，统一的节拍和音色便于比对。若线索还包含节奏和乐器变化，需要另行记录。

## 常见误区

- 只按音名的字母比较会漏掉八度，C4 与 C5 相差十二个半音。
- 同一组内改变演奏方向会改变读音次序。
- 重建的旋律用统一的基准音和节拍，不能据此恢复原配乐的全部细节。
