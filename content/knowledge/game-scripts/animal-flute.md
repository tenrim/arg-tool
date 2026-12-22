---
capabilityId: "native:animal-flute"
title: "动物井动物笛"
topicGroup: game-scripts
summary: "动物笛把八个方位映射到八个音，方向、数字和音名可以按同一顺序相互转录。"
aliases:
  - "Animal Well"
  - "Animal Flute"
  - "八方向笛子"
  - "动物井笛子"
  - "八音笛"
sources:
  - id: controls
    title: "Animal flute"
    publisher: "Animal Well Wiki"
    url: "https://animalwell.wiki.gg/wiki/Animal_flute"
    language: "en"
    kind: "author-spec"
    locator: "音高、方向与肩键作用"
  - id: songs
    title: "Flute songs"
    publisher: "Animal Well Wiki"
    url: "https://animalwell.wiki.gg/wiki/Flute_songs"
    language: "en"
    kind: "author-spec"
    locator: "方向序列与数字记谱"
  - id: impl
    title: "动物井动物笛 · music.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/music.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "fluteRoot、scale、flute"
  - id: game
    title: "动物井动物笛 · drawing.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/drawing.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "drawing，图案坐标与点阵绘制"
  - id: player
    title: "Animal Well Flute Player"
    publisher: "Nius"
    url: "https://github.com/Nius/Animal-Well-Flute-Player"
    language: "en"
    kind: "author-spec"
    locator: "方向及音名对照"
  - id: sound
    title: "动物井动物笛 · playback.js"
    publisher: "迷雾工具箱"
    url: "/puzzle-codecs/playback.js"
    language: "zh-CN"
    kind: "implementation"
    locator: "melodyBytes，时值与 WAV 合成"
---

## 介绍
<!-- sources: controls, songs -->

《动物井》中的动物笛把八个不同方向映射到一个八度范围内的八个音。玩家可以用方向、数字或音名记录旋律。数字说明按键位置，音名还要结合起音和修饰键，才能准确还原演奏时的音高。

## 顺时针次序
<!-- sources: songs, impl, game -->

以正右为 1，从右下、正下、左下、正左、左上、正上依次转到右上 8。方向由此形成一个环。旋律按时间顺序记录，连续按同一方向也应记录相同次数。

:::example 四个方向
[输入]
1 3 5 8
[结果]
→ ↓ ← ↗
[说明]
第 1、3、5 位依次是右、下、左。第 8 位在右上方，相比第 1 位音高多出一个八度。
:::

## 音阶与八度
<!-- sources: player, controls, impl -->

以 A4 为试听起点，依次增加 0、2、4、5、7、9、11、12 个半音，得到 A4、B4、C#5、D5、E5、F#5、G#5、A5。音名记号的八度编号在 C 处改变。两个 A 相隔十二个半音，分别对应不同方向。

:::example 从音名反查
[输入]
A4 C#5 E5 A5
[结果]
1 3 5 8
[说明]
将四个音分别对照八音表。C#5 比 A4 高四个半音，对应第三个位置。
:::

## 升半音和降八度
<!-- sources: controls, impl -->

按住右侧修饰键可以让音高上移一个半音，左侧修饰键可以让音高下移一个八度。两项可以同时使用，净变化为降低十一个半音。改变音高后，方向对应的数字保持不变。

:::example 组合修饰
[输入]
1 8，起点 A4，同时降八度并升半音
[结果]
A#3 A#4
[说明]
先把 A4、A5 各降低十二个半音，再各升高一个半音。两个音仍相隔一个八度。
:::

## 节拍与试听
<!-- sources: sound, impl -->

文字转录用短横线记录一个单位的休止。以每分钟 180 个音为例，每格占三分之一秒，休止同样占用一格。导出的 WAV 用统一音色和时值合成，便于核对方向、重复与停顿。原录音的速度变化需要另行标明。

## 常见误区

- 音级从正右起算，正上对应 7。
- 升半音和降八度都改变音高，但不会把方向移到相邻的格子。
- 只写 A 而省略八度会混淆第 1 与第 8 个音。
