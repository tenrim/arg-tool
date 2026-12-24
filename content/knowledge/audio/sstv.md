---
capabilityId: native:audio-sstv
title: SSTV
topicGroup: audio
summary: 从模拟慢扫描电视录音的音调和行时序还原静止图像，涵盖 Robot 36、Martin、Scottie、PD 等制式。
aliases:
  - 慢扫描电视
  - Slow Scan Television
  - Martin
  - Scottie
  - Robot
  - Robot 36
  - PD120
  - VIS
sources:
  - id: crac
    title: CRAC SSTV 图像传送演练规则
    publisher: 中国无线电协会业余无线电分会
    url: https://www.crac.org.cn/?p=1088
    language: zh-CN
    kind: official-doc
    locator: 业余无线电的 SSTV 制式与实践
  - id: batc
    title: Slow Scan Television Explained
    publisher: 英国业余电视俱乐部
    url: https://batc.org.uk/wp-content/uploads/Slow-Scan-Television-Explained.pdf
    language: en
    kind: author-spec
    locator: Modes and Systems，印刷页 15–22
  - id: spec
    title: vendor/hunt/sstv/spec.js
    publisher: 迷雾工具箱
    url: /vendor/hunt/sstv/spec.js
    language: zh-CN
    kind: implementation
    locator: VIS_MAP 与各模式行时序
  - id: handbook
    title: SSTV Handbook
    publisher: OK2MNM
    url: https://www.sstv-handbook.com/download/sstv-handbook.pdf
    language: en
    kind: author-spec
    locator: 第 4 章各制式扫描时序与第 5 章 VIS 表
  - id: receiver
    title: SSTV 接收制式表
    publisher: 迷雾工具箱
    url: /sstv/modes.js
    language: zh-CN
    kind: implementation
    locator: SSTV_MODES
---

## 介绍
<!-- sources: crac, batc -->

SSTV 即慢扫描电视，向接收端传递静止图片。它把扫描线和颜色分量串行排进音频，不同音调描述亮度、色差或控制段。接收端需要同时辨别频率与时刻。

## 像素音调和控制音
<!-- sources: batc, spec, handbook -->

常见模拟模式的像素分量以 1500–2300 Hz 表示，1200 Hz 用于行同步。对线性视频分量，可以用 q=(f−1500)/800 计算归一化强度。

:::example 分量中点
[输入]
视频通道的频率为 1900 Hz
[结果]
q=0.5
[说明]
换成八位约为 128。
:::

## VIS 标识
<!-- sources: batc, spec, handbook, receiver -->

常规信号头包含引导音、同步音和制式标识（VIS）。标准 VIS 用 7 个数据位表示模式，另有一位校验，二进制 1 和 0 分别使用约 1100 Hz 和 1300 Hz。部分模式使用扩展 VIS 或窄带 N-VIS。选错模式会改变每行像素时刻甚至通道顺序。

:::example 两个同名系列模式
[输入]
VIS 数据值 44 和 40
[结果]
Martin 1 与 Martin 2
[说明]
Martin 1 的格式为 320×256，依 G、B、R 扫描。
:::

## 时序和扫描长度
<!-- sources: spec, batc -->

以 Martin 1 为例，一行同步脉冲 4.862 ms、起始过渡 0.572 ms，三个分量各有 146.432 ms 扫描和 0.572 ms 分隔。

:::example 累加行时间
[输入]
4.862+0.572+3×(146.432+0.572) ms
[结果]
一行为 446.446 ms；256 行约 114.290 s
[说明]
不含开始的模式头。
:::

## 制式差异和录音判读
<!-- sources: spec, handbook, receiver -->

Robot 36 每行发送亮度，红色差和蓝色差交替发送。两行合在一起才能复原两种色差。若录音从第二行开始，错配色差会造成偏色。PD120 则在一个同步周期内依次传送第一行亮度、两种色差和第二行亮度，共用两种色差复原两行。

:::example Robot 36 的图像时长
[输入]
VIS 8，240 行，每行同步与前沿共 12 ms、亮度 88 ms、分隔 6 ms、色差 44 ms
[结果]
每行 150 ms，图像主体为 36 秒，分辨率为 320×240。
[说明]
录音还可能包含引导音、VIS 和静音，文件时长可以超过 36 秒。
:::

信号头缺失时，仍可根据连续行同步的间距推测部分制式。相同行速可能对应不同的行数和颜色排列，因此需要核对画面或手动指定制式。AVT 图像主体没有逐行同步脉冲，接收时需要保留前面的倒计时同步字。

## 常见误区

- 声谱图是分析音频的视图，不会依 SSTV 扫描时序重新画像。
- 录音变速会同时改动音调与扫描时间。
- VIS 命中仍须核对行同步，不能独立证明图像恢复正确。

