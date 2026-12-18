# 独立文件分析工具

## 图片隐写综合分析

选择「仅本地检查（不上传）」可在浏览器内完成原图检查。SVG 只在本机处理。部署常规与深入检查时，请使用同一版本的静态文件与分析服务。

每项完成即显示结果卡片。图层可直接对照，文字、诊断、提取文件都在卡片正文，原始报告和日志可展开下载。“进入具体功能”沿用当前图片及该项分析参数，继续上传处理由玩家在单项工具中触发。位平面和重映射进入本地图层工具，StegoVeritas 进入所选子模式。页面使用工具箱原有卡片、按钮、状态标签及路由（本站基线 `7657f180fb7156c8c074ad3ee54c26dd09ff66e7`，`public/ui/layout.js:7`、`public/capabilities/routes.js:2`）。

多媒体工具的图片分类新增“图片隐写综合分析”。常规或深入检查只提交一次原图，按文件头选择 PNG、JPEG、BMP、GIF、WebP 或经典 TIFF 对应的分析器。常规检查包括类型、元数据、通道属性、字符串、位平面、八种随机颜色重映射、签名扫描及适用的格式检查和提取。深入检查增加文件雕刻、Binwalk 提取、格式适用时的 PNG 修复、OutGuess、全部 zsteg 组合、StegoVeritas 图像增强、尾随字节及候选位扫描；GIF 和索引色 PNG 另有调色板索引检查。需要指定通道、位序或载荷的操作仍可从单项页使用。隐写密码只传给需要它的提取器。

复用现有 `POST /api/forensics/run`，请求的 `engine` 为 `image-survey`，`options.depth` 为 `standard` 或 `deep`。校验失败仍返回原 JSON 错误；校验通过后逐行返回 NDJSON 的计划、进度、单项结果和结束统计。同一时间只运行一个隔离容器。上传最多 20 MiB、单引擎文件最多 64 MiB，整批最多 4 分钟，已交付的单项结果 JSON 总量最多 88 MiB（含 Base64）。单项超限会显示原因，其他已返回项可继续下载。断开连接终止当前任务，取消后可查看已经返回的分项。深度、格式和完成状态均体现在本次分析页面。

参考固定源码 Zeecka/AperiSolve `feec31092f0e548513d76545293caa41eb4f1ad8`：`aperisolve/filetype.py:38`（按实际类型分派）、`aperisolve/analyzers/decomposer.py:23`（生成通道图）、`aperisolve/analyzers/color_remapping.py:67`（八种重映射）及 `aperisolve/analyzers/base_analyzer.py:246`（真实状态与诊断）。综合入口直接调用镜像中的分析器；独立位平面工具仍在浏览器内运行。上线需同时更新静态资源与沙箱网关，深入检查需要带 StegoVeritas 的现有镜像。

2026-11-17 新增开发范围：StegoVeritas 分项能力、Steghide 密码列表、元数据二进制标签和原始 XMP；完整去重矩阵、限制及隔离验收见 [StegoVeritas 接入](STEGOVERITAS.md)。新增范围尚未发布正式网站。下方 19 项是原 AperiSolve 固定版本范围。



2026-11-04：已随 V2.0 启用正式服务，并将上传文件上限统一为 20 MB；固定镜像及线上验证见 [V2.0 发布记录](releases/V2.0-发布记录.md)。

用户于 2026-11-03 授权补齐 AperiSolve 分析能力，不启用整套自动分析。按固定版本的 19 个分析模块验收，不把底层程序的其他产品功能（例如隐写写入、密码穷举）冒充本轮分析器范围。

## 实际覆盖

| 模块 | 接入与结果 |
| --- | --- |
| decomposer | 复用原浏览器位平面与图层工具；完整 RGBA 位平面，不上传 |
| color_remapping | 复用原浏览器颜色重映射，不上传 |
| exiftool | 完整分组、重复及未知标签，文本／JSON，保留原始输出 |
| file | libmagic 文件类型识别，原浏览器方式并入同一专题 |
| identify | GraphicsMagick 完整详细图像信息与通道统计 |
| binwalk | 签名扫描、提取、递归；可选择仅扫描与递归深度 |
| foremost | 文件雕刻、完整恢复目录及审计报告 |
| pngcheck | PNG／JNG／MNG 结构与 CRC 检查 |
| pcrt | 原始修复算法、完整 IHDR 常见配置表、尺寸搜索、修复图片和尾部数据 |
| zsteg | 常规检测、全部检测组合、按检测参数提取原始二进制 |
| steghide | 密码、原文件名、JPEG／BMP／WAV／AU 提取 |
| outguess | 密钥提取，空文件不当成成功 |
| jsteg | JPEG 提取，原始二进制 stdout 单独保存 |
| jpseek | JPHide／JPSeek 密码提取，保留部分恢复诊断 |
| openstego | RandomLSB，AES128 与 AES256 尝试，密码与原文件 |
| pdfid | PDF 结构／脚本／动作／嵌入标记统计 |
| pdfinfo | 文档信息、页面框、元数据 XML、URL 和打开密码 |
| strings | 7／8 位、16／32 位大小端、最短长度及偏移基数 |
| spectrogram | FFmpeg 解码、多声道频谱和混合波形，完整图片下载 |

同用途的元数据、PNG、类型识别、嵌入文件、字符串、频谱合并为专题，默认采用范围更广的服务器成员。浏览器方式保留它独有的参数、本地处理和处理链能力。不同隐写格式各自保留，不互相冒充。所有现有深链接由原 registry 别名机制兼容。

## 运行

网站主构建仍离线，无需根目录安装 npm 依赖。原生分析工具需要 Linux Docker：

```sh
docker build -t mist-forensics:20261104-limit20 -f services/forensics/Dockerfile .
FORENSICS_ENABLED=1 npm start
```

运行网站的账户必须能调用 Docker。只向网站进程授权既定环境，不对外暴露 Docker socket。反向代理将 `/api/forensics/run` 转发到原 Node 服务；请求体限制28 MB（含 Base64 和 JSON 开销，原文件仍限 20 MB），代理读取超时至少 260 秒。纯静态 dist 不能运行此接口，未启用时页面明确提示。

Windows 本机没有 Docker 时，开发服务可通过已有 SSH 别名调用测试服务器的隔离镜像：

```powershell
$env:FORENSICS_ENABLED='1'
$env:FORENSICS_TRANSPORT='ssh'
$env:FORENSICS_SSH_HOST='your-sandbox-host'
node scripts/server.mjs --port 16334
```

SSH 严格校验主机密钥，使用既有身份；上述变量不是浏览器参数。开发服务的 SSH 连接共用 9 秒启动间隔，等待期间可取消。生产部署不要求 SSH。默认镜像名 `mist-forensics:20261104-limit20`，可用 `FORENSICS_IMAGE` 指定部署者固定的镜像。`FORENSICS_ORIGINS` 可设置逗号分隔的准确网站源，默认本站两个正式域名；开发仅接受同端口 localhost／127.0.0.1。

## 文件、密码与限制

- 点击才上传，单次只运行当前工具；不调用 AperiSolve 官网、Redis、队列扫描或外部遥测。
- 每项任务一个无网络、只读根文件系统、非 root、无额外 capability 的容器；工作目录使用临时内存文件系统，退出自动删除。
- 文件最多 20 MB，完整结果最多 64 MB，单次 240 秒，服务同时处理一个任务。超限明确失败，不返回裁剪结果充当完整输出。
- 保留上游 binwalk 单文件提取 10 MB／最多 100 文件边界；递归深度可在 1–8 选择。上游频谱图最多 6 声道、8192 时间列，结果保留其限制说明。PNG 穷举也保留上游时限；这些是实际资源边界，不承诺任意大输入。
- 密码在请求体中传给容器，不写数据库、网址或预设。原始命令输出保存在本次结果，命令参数不写入日志。
- 修改文件／参数、离页、点击停止或关闭连接会作废结果并取消容器。仅原控制器持有当前文件与结果，笔记使用原结果租约。
- 结果既保留上游结构化报告，也保留完整 stdout／stderr 原字节、每个恢复文件和归档。JSteg、zsteg 的二进制输出不经文本转码。所有文本按文本显示，不作为 HTML 执行。

## 来源与维护

AperiSolve 固定提交 `feec31092f0e548513d76545293caa41eb4f1ad8`。`upstream/aperisolve-single/SOURCE.json` 记录原始文件摘要；不导入原网站包初始化逻辑，命名空间仅加载分析器及 PNG 算法依赖。`services/forensics/runner.py` 通过继承适配输出、归档、非 root 执行与明确参数，不修改上游字节。

主要参考：上游 `analyzers/base_analyzer.py` 的 `run_command`、`generate_archive`、`analyze`；`analyzers/registry.py` 第 18 行开始的模块发现；`utils/png.py` 第 269–347 行的完整 IHDR 查表与搜索。本地先通过 XERJ 查询 `createOnlineQueryService` 所有者，再查看 `https://github.com/gchq/CyberChef` 固定提交 `11b86fecdb5d8f6244cf931e1f87cec887ec1f1f` 的 `src/core/operations/ExtractFiles.mjs` 第 16 行及其签名扫描／原文件输出，确定保留本地文件提取方式。

实际安装版本见 `public/licenses/forensics/runtime-packages.txt`；每个组件的原始 copyright、COPYING、依赖声明随站保存。JSteg、JPHS 固定提交和 OpenStego 官方包摘要见 `public/licenses/FORENSICS-NOTICE.txt`。镜像 Debian 包版本会随维护源更新，构建后必须重新导出清单并验证；不能把未锁定的整个 apt 依赖树宣称为逐字节可复现。

## 综合分析中的本地图片检查

常规与深入检查仅提交一次原图，并行启动本地检查。选择「仅本地检查（不上传）」后只运行下表适用项，不发起分析请求。SVG 始终只在本机检查。更换图片、口令或分析范围时终止旧任务，撤销旧的下载地址和笔记租约。停止或切离页面只中断在途任务，保留已经完成的卡片、下载和笔记操作。服务端中断不妨碍本地检查。

| 卡片               | 检查与输出                                                                                                                                                                                                                                 | 继续处理                       |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------ |
| 二维码与条形码识别 | 原图像素由本站 ZXing-WASM 2.2.4 读取，同时尝试普通及反色条码。逐码保留制式、原始文本和换行。图像无法解码或超过 1600 万像素时显示原因。                                                                                                     | 将原图带入二维码与条形码工具。 |
| 动图拆帧与帧延迟   | GIF 以及首个 IDAT 前存在 acTL 控制块的 PNG 交给原动画 Worker。保留尺寸、循环次数及其含义、逐帧毫秒数、延迟分布与完整元数据。多帧导出画布尺寸的合成 PNG，累计最多 64 MiB，并显示实际导出数；单帧只给出元数据。帧导出额度不影响延迟表。      | 将原图带入动图拆帧工具。       |
| 化物为图隐藏文件   | PNG/BMP 须为不透明正方形。RGB 前四字节按大端读取正的载荷长度，画布边长须等于 `ceil(sqrt((length + 4) / 3))`，且载荷后 RGB 字节全部为零。匹配后用原解码器导出完整文件、字节数及前 32 字节十六进制；可读文本另显示前 256 字节的 UTF-8 摘要。 | 将原图带入化物为图的还原模式。 |
| 全透明像素的原始 RGB | 对带 Alpha 或 tRNS 的 PNG 读取原始样本。只显示全透明像素中的非零颜色，输出默认图像预览和全部全透明像素 RGB 字节。16 位按大端保留，预览用高 8 位。 | 将原图带入通道与位平面。 |
| PNG 原始调色板与透明索引 | 读取 PLTE、tRNS 和默认图的索引使用量，列出重复颜色、未使用索引及透明和半透明索引。真彩色建议色表不当成索引图。下载色卡、原始色表和透明表。 | 将原图带入图片隐写提取。 |
| SVG 图层与结构检查 | 最多 8 MiB、6000 个子节点和 100 层。只测量安全图形副本，显示行内或属性显式隐藏、超出画框的对象及文本，保留结构 JSON。拒绝 DTD 和实体声明。脚本、外链、样式表不执行，不推断受其影响的布局。 | 将原图带入 SVG 图层与结构检查。 |

透明像素和调色板在独立 Worker 中复用 `public/animation/core.js` 的 pngContainer、pngSamples、encodePNG 及 `public/png-palette.js`。按 PNG 数据块处理，以 IEND 为界。IDAT 有 CRC、滤波、解压长度和尺寸校验，原始样本上限 800 万像素。APNG 的透明像素和色表统计只分析默认图，完整动画另由拆帧项处理。SVG 与交互式检查器共用 `public/material-tools/svg.js` 的 buildStructure。

条码工具与综合分析共用 `public/barcode-reader.js` 及固定的 `public/vendor/hunt/zxing/`。动图调用 `public/animation/client.js` 的 decode 与 frame，元数据及合成算法归 `public/animation/core.js` 的 metadata、framePixels 所有。HideInfo 的格式依据为 `public/fun-tools/image-engine.js:109` 的 fileToPixels 与 pixelsToFile，以及 `upstream/fun-tools/hideinfo/SOURCE.json` 记录的提交 `681f0980fd518a3123070e61cfbc7169c84a76c0`。每张卡片沿用同一个“进入具体功能”按钮。

## 深入检查与结果解释

- 只把最初提交的原图交给单项检查器，不对提取物、拆帧图、变换图或候选文本再发起综合分析。多编码和附件提取在原结果卡内完成，保留原分项入口。
- 字符串使用 `services/forensics/runner.py:105–119` 现有 GNU strings 选项。常规扫描 7 位单字节，深入补 8 位单字节和 16/32 位大小端。宽字符模式按至少 4 个连续、补零的可打印字符筛选，检查所有字节对齐。它不覆盖任意 Unicode 文本。偏移用十六进制，同偏移同内容仅展示一次，原始输出保留。
- 元数据使用 `services/forensics/runner.py:125–133,160–161` 的 ExifTool 二进制 JSON 和原始 XMP。依据分组报告和 XMP 特征选择追加模式，按实际二进制标签导出缩略图、嵌入图及其他原始附件。包容量不足或某个附加模式失败会保留已有结果并标为部分失败。
- 网页和服务端共享 `public/forensics/image-profile.js` 与 `image-plan.js`，按原图颜色模式安排 StegoVeritas。P 索引模式使用调色板分离，RGB/RGBA 可扫描位候选，图像增强限 RGB/RGBA/L/LA。1 位黑白和高位深灰度图不调用不支持其原始模式的增强。GIF 按首帧有效调色板判断，逐项等于索引的灰阶表按灰度处理。未知模式不假设为彩色。OutGuess 使用其支持的 .jpg 文件名，OpenStego 缺口令时跳过。
- 卡片区分检查完成、未检出、不适用、有提示、未能判定、部分失败和检查失败。未返回项目单列未执行。已知未命中诊断按引擎精确匹配，未识别错误保留失败原因。色表重复、透明残色和候选字节都须结合题意判断。仅在展示时合并逐字节相同的预览与重复位候选，按原名下载、原始报告、综合 ZIP 和笔记材料保留各来源。

OpenStego 的 AES128 和 AES256 均返回同一条口令、载荷损坏或算法不支持的多义诊断，且无其他输出时，单列「未能判定」。保留完整日志，不能据此断言原图无隐写。

Steghide 有时只在标准输出里报告当前口令无法提取。综合分析和单项页都核对原始诊断，明确提示口令可能不匹配。空日志、混合报错和超时仍报告失败。

固定版 `upstream/aperisolve-single/aperisolve/analyzers/zsteg.py:22–32` 会将非空标准错误流计为失败。本站在综合卡片与独立工具共用 `public/forensics/zsteg-output.js`。如果唯一诊断是 PNG 的 IEND 后有额外数据，且偏移、字节数、原始结束块、诊断日志和扫描输出均相符，则显示「有提示」和扫描内容。原始状态、日志及文件保留。缺证据或同时有其他错误仍报告检查失败。

## 验证入口

- `node --test tests/image-survey.test.mjs tests/image-survey-evidence.test.mjs` 检查格式分派、HideInfo 结构边界及服务端流。
- `node scripts/browser-image-survey-local.mjs` 使用真实 Chrome、ZXing WASM 与动画 Worker，检查本地产物、下载及任务失效。服务端不可用场景由测试注入。
- `node scripts/browser-image-evidence.mjs` 验证透明 RGB、调色板、SVG、原图交接、下载、不发起上传及外链请求。
- `node scripts/test-image-supplements.mjs` 需要隔离执行镜像，使用自造 JPEG 核对缩略图、原始 XMP 字节及 GNU strings 六种模式。
- `node scripts/browser-image-survey-tools.mjs` 检查原有服务端分项入口与原图交接。
- `node scripts/browser-image-survey.mjs` 需在已配置隔离镜像的测试机上单独运行，用合成 PNG 核对真实深度分析、图层数量、尾随数据和打包下载。追加 `--jpeg` 可单独运行含缩略图、原始 XMP、六种字符串模式和口令诊断的合成 JPEG。


- `node --test --test-isolation=none tests/forensics.test.mjs`：请求校验、隔离参数、并发、断开取消。
- `node scripts/browser-forensics.mjs`：17 个新服务端入口、合并成员、真实许可文件、错误恢复和 320px。
- `services/forensics/fixtures.py`：生成带已知原始字节的各方案载体，不使用玩家文件。
- `node scripts/test-forensics-engines.mjs`：19 模块共 21 个真实正例；可附引擎名复测，保留其他已验记录。
- `node scripts/test-forensics-options.mjs`：新增字符串编码／偏移、JSON、扫描模式、PDF 信息选项与特殊后缀文件导出；只在已配置隔离镜像时显式运行。
- `node scripts/browser-forensics-live.mjs`：实际接口上传、ZIP 字节、密码错误、PNG 图像及停止。需要已配置独立测试镜像和测试夹具。

测试输出位于 `outputs/forensics-build/`，不作为产品文件提交。构建测试镜像不等于发布正式网站；Git、线上发布和版本公告分别按当前授权执行。
