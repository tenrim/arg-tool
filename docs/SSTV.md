# SSTV 声音还原图片

在声音与音乐中选择 `native:audio-sstv`，导入浏览器可解码的音频。默认混合声道，立体声抵消时可单独选左声道或右声道。默认从 0 秒寻找信号，连续录音可把起点设到下一幅图的引导音之前。每次接收一幅，支持下载 PNG 和保存到笔记本。操作在浏览器内完成。

## 手动选择模式

点击「手动选择模式」，选定制式，再点「强制解码」。制式只取自当前选项，信号头仍可提供画面起点与频偏。缺少可靠同步时按指定制式的固定行长试绘，可能出现错位、偏色或噪点。缺少 AVT 倒计时同步字时，可将起点直接设到图像首行。切换接收方式会停止当前任务并清除旧图，保留已载入的音频。点击「自动识别」恢复默认接收方式。

## 接收范围

下表的 87 个选项包含彩色、黑白、窄带、隔行等变体。图像主体的估算时长不含信号头和静音。SSTV 单独允许 96 MB、8 分钟，足够装下常见 48 kHz 双声道 16 位 Pasokon P7 WAV。其他声音工具保留原有导入限制。

| 系列            | 可选择的接收方式                                                                          |
| --------------- | ----------------------------------------------------------------------------------------- |
| Robot           | 12、24、36、72 彩色与 8、12、24、36 黑白                                                  |
| Martin、Scottie | Martin 1–4、Scottie 1–4、DX、DX2                                                          |
| PD              | 50、90、120、120W、160、180、240、290                                                     |
| Wraase          | SC1 的 24、48、48Q、96 彩色与 8、16、16Q、32 黑白，SC2 的 30、60、120、180                |
| Pasokon         | P3、P5、P7                                                                                |
| MMSSTV          | MP73/115/140/175、MR73/90/115/140/175、ML180/240/280/320、MP73/110/140-N、MC110/140/180-N |
| AVT             | 24、90、94、188、125 黑白，每种均有普通、窄带、QRM 隔行及窄带隔行                         |
| 其他            | FAX480、JB60、SP-17、经典 7.2 秒与 8 秒黑白、MSCAN TV-1/2                                 |

DX2 与 MSCAN TV-1/2 为实验项。DX2 依据手册行速和 Scottie 同步结构，MSCAN 按 SC2-180 和 Martin 1 时序接收四个分场，场序取 0、2、1、3。尚缺独立录音确认。早期设备存在行宽和扫描变体。JB60 实现亮度差还原与色差采样，未复刻指定接收机的锐化或降噪处理。Martin HQ1/2、Kenwood FAST FM、Vester Color FAX 和 Proskan J120 只提示可辨认的 VIS 名称，缺少经验证的完整接收时序。数字 DRM SSTV 不在模拟接收范围。

## 实现和判断依据

- `public/media-workspace/audio.js` 持有源声道。解码前先读容器采样率，再按该采样率在离线上下文中解码，避免设备输出采样率改变信号。无法确定源采样率时会在界面标出实际解码采样率。给 `public/hunt-media.js` 的是独立的单声道快照，转交 Worker 后原始音频仍可重新使用。输入、方向、制式和时间变化会使旧结果失效。
- `audio-model.js` 按 RIFF 块定位 WAV 采样率。MP3、FLAC 和 Ogg 复用 `public/vendor/fun-tools/spectrum-audio.js:1772–1830`。AAC 仅在需要时加载 `audio-rate.js`，按 [W3C AAC WebCodecs Registration 第 4 节](https://www.w3.org/TR/webcodecs-aac-codec-registration/) 读取最多三个 ADTS 帧的实际解码采样率。M4A 仅采信音轨描述中明确无 SBR 且不矛盾的 AAC-LC 配置，参考项目固定解码器 `public/vendor/fun-tools/aac-worker.js:1126–1182` 的容器及音轨描述结构。不支持探测或配置不明确时会提示未确认源采样率，按 48 kHz 解码。
- `public/sstv/signal.js` 使用正交解调和相邻复数样本的相位差估计频率。6000 Hz 至不足 8000 Hz 的录音在解调前以加窗 sinc 插值至三倍采样率，减小低采样率下镜像频率对颜色的干扰。原采样点、时间位置和导出音频保持不变。8000 Hz 及以上沿用原解调路径。从引导音估计频偏，读取标准 VIS、扩展 VIS、N-VIS 或 AVT 同步字。AVT 188 和 Scottie DX 共用 76，AVT 125 和 Scottie DX2 共用 80，需用倒计时和行同步区分。
- `public/sstv/sync.js` 从连续行同步估算实际行长并平滑位置，避免整幅图按固定采样点数累积偏斜。没有信号头时，接收器沿已锁定的行速向前后查找同步，只在中间仍有载波时连接短暂的同步缺口。Scottie 手动与自动接收都以蓝、红分量之间的周期同步为准。遇到相同行速的多种制式可手动重试。AVT 自动接收需要倒计时。VIS 校验失败且收不到对应倒计时时，继续按行同步推测制式。
- 接收器排除末尾静音并检查每个扫描分量末端的载波。1500 Hz 的黑色像素仍是有效信号。缺损录音只计完整扫描行，交替色差和双行制式只计完整行组。下载图片的高度与实际恢复行数一致。
- `public/sstv/modes.js` 保存毫秒时序，`decoder.js` 按分量重建。Robot 36 的 VIS 为 8，每行 150 ms，邻行交替携带 Cr 和 Cb。PD 每次接收两行，Scottie 在蓝色与红色之间同步，FAX480 可含 20 行白色定相段。接收在 `worker/decoder.js` 中执行。

## 时序来源

- [Martin Bruchanov，Image Communication on Short Waves](https://www.sstv-handbook.com/download/sstv-handbook.pdf) 第 4、5 章，特别是 4.2.5、4.3.1、4.4.1、4.4.4 及 VIS 表。历史文献不一致时，常用模式取下列实际发射实现的时序。[制式参考表](https://sstv.org.uk/docs/spec-sheet/) 辅助核对参考项与制式冲突。
- [Equinoxis/sstv-decoder](https://github.com/Equinoxis/sstv-decoder/blob/2b1f236a394faad784b273f5aeeb3ec637ac8749/src/spec.js#L12) 的 `src/spec.js` 第 12 行起。本地只导入固定版本的经典制式参数。
- [QSSTV-Experimental](https://github.com/jbdubbs/QSSTV-Experimental/blob/725dda89d237a53dc22655955da6649c69d20e71/src/sstv/sstvparam.cpp#L258-L314) 的 `src/sstv/sstvparam.cpp` 第 258–314 行、同目录 `sstvtx.cpp` 第 52–108、120–194、254–275 行，`modes/moderobot2.cpp` 第 47–88 行、`modepd.cpp` 第 45–97 行、`modejb60.cpp` 第 31–42、673–692 行。参考信号定义和发送时序。
- [PySSTV](https://github.com/dnet/pySSTV/blob/c264d6a3c198af852d87df8af737ffb1443f610e/pysstv/color.py#L35-L250) 的 `pysstv/color.py` 第 35–250 行、`grayscale.py` 第 20–37 行、`sstv.py` 第 90–110 行，核对 Scottie 双分隔和 Robot 黑白时序。
- [Robot36](https://github.com/xdsopl/robot36/blob/096d5d6310eb87ff76b9e712a8d4627676b4decd/app/src/main/java/xdsopl/robot36/Decoder.java#L101-L121) 的 `Decoder.java` 第 101–121 行与同目录 `RGBModes.java` 第 21–45 行，核对模式与分量次序。

## 回归范围

`node --test tests/sstv.test.mjs` 用独立时序生成 44.1/48 kHz Robot 36 彩色信号，检查偏频、行漂移、无头奇偶行、截断及错误输入。另有按制式表生成的短波形、AVT 隔行和 FAX480 定相检查。表驱动测试只能证明程序内部一致。运行 `node scripts/browser-hunt-media-smoke.mjs` 验证已有 Scottie MP3 与独立 Robot 36 WAV 的真实页面工作流。

本轮另用 19 个 PySSTV 完整帧、带前置静音的 Robot 36 MP3、QSSTV 的 AVT 90 测试发生器、原有 Scottie 1 样本以及用户提供的 Robot 36 录音核对接收。未将用户录音、还原图或外部测试发生器纳入仓库。
