---
capabilityId: op:Haversine%20distance
title: 球面距离
topicGroup: coordinates-time
summary: 从经纬度求大圆短弧，理解半正矢公式、球心夹角与地球半径。
aliases:
  - Haversine distance
  - 大圆距离
  - 半正矢
sources:
  - id: math
    title: geosphere distHaversine
    publisher: Robert J. Hijmans / CRAN
    url: https://search.r-project.org/CRAN/refmans/geosphere/html/distHaversine.html
    language: en
    kind: author-spec
    locator: 半正矢球面距离与半径
  - id: usgs
    title: 经纬度单位距离
    publisher: USGS
    url: https://www.usgs.gov/faqs/how-much-distance-does-a-degree-minute-and-second-cover-your-maps
    language: en
    kind: official-doc
    locator: 经度方向随纬度变化
  - id: engine
    title: CyberChef 球面距离原始实现
    publisher: GCHQ
    url: /vendor/knowledge/cyberchef/src/core/operations/HaversineDistance.mjs
    language: en
    kind: implementation
    locator: run、纬经差、6371000 米球体半径
  - id: arc
    title: 球心夹角与距离
    publisher: 迷雾工具箱
    url: /round2/coordinate-values.js
    language: zh-CN
    kind: implementation
    locator: distanceBearing 的东向分量、北向分量与点积
  - id: metres
    title: 球面距离的输入与半径
    publisher: 迷雾工具箱
    url: /chef-tools/coordinate-format.js
    language: zh-CN
    kind: implementation
    locator: haversine 的坐标顺序与米制半径
---

## 介绍
<!-- sources: math, usgs -->
球面距离以球体近似地球，求两地表点在大圆上的短弧长。大圆所在平面经过球心，弧长为球心夹角乘半径。高度变化、公路绕行和实际椭球的扁率不进入这一模型。

## 半正矢与角度
<!-- sources: math, engine, arc, metres -->
纬度记为 φ，经度记为 λ，先把度数乘 π/180 换成弧度。设 a=sin²(Δφ/2)＋cosφ₁ cosφ₂ sin²(Δλ/2)，夹角为 2atan2(√a,√(1−a))。本项距离以 6 371 000 米为球半径，用它乘夹角。

当两点接近球面正对的位置时，a 非常接近 1，计算 1−a 容易丢失有效数字。另一个等价方法从球心向两点各作一条单位向量，用点积求夹角的余弦，用第二条向量在起点正东、正北方向的分量求出正弦。若这两个分量分别为 E 和 N，点积为 D，则夹角为 atan2(√(E²＋N²), D)。球面距离的单项工具和处理链都按这个夹角计算，结果以米表示。

## 纬度、经度与日界线
<!-- sources: usgs, engine, metres -->
有效纬度为 −90° 至 90°，经度常写为 −180° 至 180°。在赤道，相同的经度差对应较长距离；靠近极点，两条经线趋近。经度差跨 ±180° 时，半正弦平方的周期使结果对应较短的圆弧。

## 四组角距
<!-- sources: math, engine, arc, metres -->
以下四个数按纬度一、经度一、纬度二、经度二排列，距离按米给出。

:::example 赤道上一度
[输入]
0,0,0,1
[结果]
约 111194.927 米
[说明]
夹角为 π/180，乘 6371000。
:::

:::example 跨过 180° 经线
[输入]
0,179,0,-179
[结果]
约 222389.853 米
[说明]
两点位于赤道，较短的圆心角是 2°，不是 358°。
:::

:::example 从赤道到北极
[输入]
0,0,90,0
[结果]
约 10007543.398 米
[说明]
同一条经线上差 90°，距离为半径乘 π/2。
:::

:::example 球面正对的两点
[输入]
8,0,-8,180
[结果]
约 20015086.796 米
[说明]
两点纬度相反，经度相差 180°。球心夹角是 π，弧长等于半圆的长度。
:::

## 精度与用途
<!-- sources: math, usgs -->
相同点的距离为零，对跖点的短弧长度为 πR，但经过它们的大圆有无穷多个。范围较大、用途要求精确时，需用测地线与明确的参考椭球；返回数的显示位数只代表这项计算的舍入程度。

## 常见误区
- 输入是角度，正弦和余弦使用弧度。
- 经度一度的地面距离随纬度变化。
- 大圆距离是球面模型的结果，与沿道路或航线的实际里程不同。
