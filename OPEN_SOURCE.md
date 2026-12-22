# 原创代码开源范围与分支维护

## 授权声明

Copyright (C) 2026 musicraft and contributors.

除另有明确许可、版权或来源声明的文件与内容外，本仓库中由迷雾工具箱作者及贡献者拥有版权的原创程序代码，按 GNU General Public License 第 3 版或（由使用者选择）任何后续版本授权，SPDX 标识为 `GPL-3.0-or-later`。完整条款见 [LICENSE](LICENSE)。

本程序是自由软件：你可以依照上述许可再分发和修改。本程序按现状提供，不提供任何保证，包括适销性或特定用途适用性的默示保证。具体权利、条件和责任限制以许可证原文为准。

该授权涵盖符合上述归属条件的页面与交互代码、原创工具算法、组件、Worker、适配与构建脚本、测试代码。代码中已有的第三方声明优先适用；路径位于 public、scripts 或 tests 内，不代表其中全部内容都属于本站原创。对第三方作品的修改还必须遵守原作品的许可，本声明不替第三方重新授权。

## 第三方内容不改许可证

以下内容不因根目录的 GPL 声明而被统一改为 GPL：

- upstream、public/vendor 中的第三方源码、运行包、派生文件及其内嵌依赖。
- 字体、词典、星表、元素数据、地图、牌面、图片及其他第三方数据和素材，包括被复制到其他路径的内容。
- 带有独立版权、许可证或来源声明的代码片段与生成内容。

第三方的完整原文、版权和 NOTICE 必须保留。具体来源、版本、修改及使用范围见 [THIRD_PARTY.md](THIRD_PARTY.md)、[许可登记](public/project-licenses.js) 和 [固定来源清单](upstream-manifest.json)。这些记录不代替各组件实际附带的许可证。

尤其注意：FFmpeg 核心为 GPL-2.0-or-later；cubing.js 选择 MPL-2.0，Pyodide 与公共后缀列表也有 MPL 义务；Make Me a Hanzi 字典及 CyberChef 内附的 es6-polyfills 有 LGPL 义务；HYG、OpenNGC、OEIS 与元素派生数据保留各自 CC BY-SA 许可。Glucose/Syrup 的独立条件继续适用。

本次授权只针对原创程序代码，不为未明确授权的独立文章、品牌名称、标志或第三方素材新增授权。此范围说明不限制 GPL 已经授予的代码复制、修改、商业使用及再分发权利，也不表示对衍生版本的官方背书。

## 独立源码发行版

`codex/open-source` 从 main 的 `6ab6aea` 功能快照整理，采用独立根提交，不携带原站部署分支的历史。之前的完整分支仅在本地备份为 `codex/open-source-full-history`，不应发布该备份。

保留原创页面、工具、Worker、适配、构建与维护脚本和测试，包括 `upstream/round3/board_bridge.rs` 等原创桥接代码。第三方源码、运行包、字典、数据和字体从源码树分离，由 `dependencies.lock.json` 固定到单独的依赖 ZIP，安装后被 Git 忽略。说明文档、来源索引和必要许可证文本仍然保留，它们不是需要删除的运行包。

源码版默认只提供本机报告复制/下载，关于页去掉打赏和个人关联站点推广，删除原 Sites 项目绑定。可选邮件服务代码是通用原创代码，保留但默认不连接服务；没有预设收件人和 SMTP 凭据。

主工作目录与本分支使用独立 worktree。未来同步使用按功能迁移或经审查的补丁，不直接 merge main。不要将本分支合回服务器部署分支，也不要发布本地的完整历史备份。

## 分发与发布边界

公开本站原创代码不能替代第三方源码提供义务。分发 JS、WASM 或发布包前，需按实际组件许可提供匹配版本的对应源码、所作修改及所需构建材料，并提供接收者可用的获取途径。仓库内已有的上游链接或版本记录，不自动证明全部对应源码交付完整。

本分支的许可声明不构成完整发布合规认证。尤其需要在发布前核对 FFmpeg 及其实际编译依赖、LGPL 组件的源码与替换/重新组合条件，以及 MPL 文件的源码可获得性。

不要提交或发布真实凭据、私密环境配置、用户输入、上传文件、反馈附件或浏览器资料。示例配置只能包含占位值；保留现有第三方署名及许可文件。

## V1.4 同步

当前源码来自 main 已提交快照 ce5535e653694e0a4e01a83b510c8b400f1e88fc，保留该版本真实功能和许可。第三方包继续独立发布，npm run setup 使用新清单自动获取。新增 Qalculate 原创桥接与维护脚本保留在源码分支；真实环境配置和研究输出均不发布。

## V2.0 同步（2026-11-04）

当前源码更新到 main 已提交快照 `183968f3df695564ed3be57b611ed460d6f03a56`。此前 V1.4 的快照与验证仅作历史记录。新增原创适配、服务和构建材料继续随源码发布；新增第三方文件仍由独立校验依赖包安装。文件分析和扩展代码执行默认关闭，部署者需准备自己的 Linux Docker 环境与域名；不会连接原站服务器或使用原站 SSH 身份。完整部署步骤见 [开源部署说明](docs/SOURCE_DEPLOYMENT.md)。

## V2.3.5 同步（2026-11-22）

本轮从 V2.1 已提交基线和明确审查的 V2.3.5 工作区文件整理独立发行版。新增引擎源码和压缩资源随固定依赖提供。快照摘要见 [同步记录](docs/SOURCE_SYNC_V2.3.5.json)。

## Android 与 Windows 客户端

Android WebView 容器、Android 网桥及 Windows Electron 容器的原创代码适用本页的 GPL-3.0-or-later 授权。构建说明分别见 [Android](android-test/README.md) 和 [Windows](desktop/README.md)。客户端使用同一网页工具与固定依赖清单。Electron、Chromium、Node.js、node-forge 及网页第三方组件保留各自许可和来源，见 [第三方说明](THIRD_PARTY.md)。Android 正式发行签名由维护者单独保管，自行构建可使用自己的密钥。

## V2.5 同步（2026-12-17）

固定依赖包增加文档处理组件，包含 PDF.js、pdf-lib、Papa Parse、fontkit、字符映射和标准字体。具体版本、来源和许可见 [第三方说明](THIRD_PARTY.md) 与依赖包中的 `public/vendor/document-tools/SOURCES.json`。两个客户端的下载地址见 [README](README.md)。

## V2.6 同步（2026-12-22）

游戏文字与特色编码的原创实现位于 `public/puzzle-codecs/`。六份固定字表由 `npm run setup` 安装至 `public/vendor/puzzle-codecs/tables/`，保持原始字节。详见[第三方说明](THIRD_PARTY.md)和[适配记录](public/licenses/puzzle-codecs/changes.txt)。
