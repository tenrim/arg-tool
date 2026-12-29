# 通用 UI 组件

验证范围遵循 [TESTING_POLICY.md](TESTING_POLICY.md)：日常只测受影响契约；本文列举的是保留的覆盖能力，不是每次改动的执行清单。完整检查使用 `npm run verify:all`。

开发前必须阅读 [UI 开发强制规则](UI_DEVELOPMENT_RULES.md)；本文说明接口。

本目录约定适用于网站页面、能力总览和全部任务，包括原工具兼容入口、按需加载的第四轮工具、图灵机、科普阅读与动态 CyberChef 参数。能力数量从统一登记生成，不把原工具页面总数作为任务数量。工具的计算引擎、文件和结果模型不归组件层管理；目录与工作区契约见 [能力架构](CAPABILITY_ARCHITECTURE.md)。

## 样式维护入口

公共样式修改 `public/ui/styles/` 中登记的源文件，运行 `npm run build:ui` 生成 `public/ui/components.css`。网页仍只加载一个公共样式文件。内部顺序见 `scripts/ui-style-source.mjs`；`audit:ui` 同时检查所有权和生成物过期，不能手改产物。

启动屏的重试按钮由 `public/ui/startup-retry.js` 定义，`npm run build:ui` 将它写入 `public/index.html` 的唯一标记区。两个启动脚本都未能下载时，按钮仍能在新标签页重新请求原工具页面。任一脚本可用时沿用当前标签页重试。不要在入口文件手写控件，`audit:ui` 会检查标记位置、生成内容和入口其余部分。

## 文件职责

| 文件                                                            | 职责                                                                                                                                                          |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `public/ui/index.js`                                            | 页面使用的统一导出入口                                                                                                                                        |
| `public/ui/core.js`                                             | 实例登记、属性、内容组合、状态及生命周期                                                                                                                      |
| `public/ui/motion.js`                                           | 进入／反馈、按 ID 匹配的集合过渡、取消与标签几何                                                                                                              |
| `public/ui/controls.js`                                         | Button / IconButton / Input / Textarea / Select / Option / OptionGroup / Field / SearchField / FilePicker / Link                                              |
| `public/ui/layout.js`                                           | ToolCard / Box / Card / ToolPanel / ToolHeader / Toolbar / FormGrid / CheckGroup / SplitView / Result / DataList / Table / Provenance / Navigation / ToolHelp |
| `public/ui/conversion.js`                                       | ConversionWorkbench：共享参数、输入／结果、双向操作和导出组成                                                                                                 |
| `public/ui/feedback.js`                                         | Status / Notice / Badge / EmptyState 与状态更新                                                                                                               |
| `public/ui/overlays.js`                                         | Dialog / Disclosure / TabList / TabPanel 及交互控制器                                                                                                         |
| `public/ui/icons.js`                                            | 侧栏、目录与页面共用的本地 SVG 图标                                                                                                                           |
| `public/ui/template.js`                                         | 声明式组合、实例化与安全替换边界                                                                                                                              |
| `public/ui/pages.js`                                            | 原六个静态页面的组成及初始应用布局                                                                                                                            |
| `public/ui/capabilities.js`                                     | CapabilityButton／CapabilityGroup：统一任务按钮和就地展开列表                                                                                                 |
| `SearchHighlight`／`SearchMatchDetails`                         | 搜索标题及命中片段共享组件；只按模型给出的原文区间组合文本和 mark，不解析 HTML                                                                                |
| `public/ui/components.css`                                      | 公共控件的外观、状态、触控尺寸与响应式规则                                                                                                                    |
| `public/navigation.js`                                          | 稳定五类／能力组定义、旧工具路由与网站页登记                                                                                                                  |
| `public/capabilities/registry.js`                               | 统一读取真实能力、专题、配对、别名及发现数据。原生声明位置和内部接口见[能力架构](CAPABILITY_ARCHITECTURE.md)                                                  |
| `public/capabilities/topics.js`／`topic-model.js`               | 纯静态成员和合并投影，专题 `actions`／原生及混合 `variants`，不拥有控制器或算法                                                                               |
| `public/capabilities/operation-pairs.js`／`operation-policy.js` | 唯一真实逆向对；新增 78 项配方专用操作的发现边界与原因                                                                                                        |
| `public/capabilities/search.js`                                 | 精确匹配优先的公开元数据搜索及本地 Fuse.js 模糊补充，不读取解谜输入／结果                                                                                     |
| `public/workspace.js`                                           | 顶端原位搜索输入、非模态结果浮层与键盘选择，不重建工具表单                                                                                                    |
| `public/chef-tools/families.js`                                 | 从登记投影原工具选择与 CyberChef 选板的功能族，保留真实方向                                                                                                   |
| `public/knowledge/content.js`／`topics.js`                      | 逐功能文章、保留完整成员机制／实例／引用的专题内容投影、冻结／校验及知识搜索，不拥有 UI 或用户输入                                                            |
| `public/knowledge/page.js`                                      | 科普目录／阅读组合，复用公共组件、焦点及取消契约                                                                                                              |

使用原生 ES 模块、真实 Animate UI 2.0.0 / Motion 14.4.0 本地运行包与局部 React 宿主。依赖由 `tools/ui-runtime/package-lock.json` 固定，维护时安装与编译，日常启动/构建直接使用随站运行包。组件仍返回原生元素：移动、隐藏或切换标签不会重建输入，不会丢失文件与监听器。`data-ui` 用于样式和检查；真实实例登记保存在 WeakMap 中，补一个属性不能将普通元素变成组件。

正文不重复铺开操作说明。`tool-help.js` 通过 `ToolHelp` 与共用展开控制器提供页头说明；`data-tool-help` 将需要动态更新的说明原节点移入该区域，保留 ID 和可访问描述。按需页面可用 `appendToolHelpContent(id, ...nodes)` 追加，帮助尚未挂载时暂存、挂载后移交；共用按需加载器在模块初始化后调用 `collectToolHelpContent(id)` 移交带标记的节点。已有说明覆盖的静态段落直接删除。当前文件、选中项、读数、进度、错误和来源许可不属于这类说明。用户明确要求的科普文章是可见阅读内容，概念、例子与误区直接放在正文，阅读操作的用法仍归共享帮助。

## 全局悬浮操作

`mountFloatingAction(button, {primary:false})` 接收已有共享 Button 原节点，挂入当前文档唯一的右下角浮动操作栈。主要入口使用 `primary:true` 排在底部，其他入口在上方；隐藏按钮不占位，沿用节点监听、原有弹窗控制器与销毁逻辑。公共组件层负责安全区、间距、触屏尺寸、层级和配色，功能控制器只拥有点击行为。笔记本和输入键盘使用这个接口，不各自添加固定坐标。

浮动操作栈按实际高度设置页面底部滚动留白。Tab 移动焦点后，正文控件若与浮动操作栈重叠，页面会在页头下方的可用空间内滚动到可见位置。移动端工具栏按抽屉实际高度决定整栏滚动，缩放后仍能访问底部操作。

## 组件组成

按钮的悬停与键盘焦点颜色统一由 `ui/components.css` 的 `--ui-action-hover-bg` / `--ui-action-hover-ink` 提供。普通、secondary、quiet、choice 和 icon-button 使用淡黄底与黄色文字；primary 使用黄底深字，danger 保留危险色，自有图形表面不继承普通按钮颜色。选中态保持独立，禁用态不触发强调。页头仅调整排列与尺寸，不覆盖按钮 variant 的前景与背景。Vditor 通过共享组件样式层适配同一状态令牌，保留原节点、原生工具栏状态和固定 vendor 字节，不伪造 `data-ui` 标记。

```js
import {Input, Field, Button, Card, ToolPanel, ToolHeader, Provenance} from './ui/index.js';

const input = Input({id: 'clue-input', value: '', attrs: {maxlength: 1000}});
const page = ToolPanel({
  id: 'panel-example', className: 'panel', hidden: true,
  header: ToolHeader({className: 'page-heading', title: '线索工具'}),
  body: Card({className: 'surface', title: '输入', children: [
    Field({className: 'r1-field', label: '线索', control: input, description: '仅在本机处理'}),
    Button({text: '处理', variant: 'primary', on: {click: () => process(input.value)}}),
  ]}),
  footer: sources.length ? Provenance({className: 'tool-provenance', items: sources}) : undefined,
});
```

组件选项共用 `id`、`className`、`attrs`、`text`、`children`、`hidden` 和 `on`。文字通过 `textContent` 插入。Button 默认 `type="button"`；表单提交按钮显式提供 `type: 'submit'` 或 `attrs.type`。IconButton 必须提供可访问名称。Field 自动关联控件与说明；Table 提供列标题、标题和安全文本行；DataList 组合字段与值。ToolPanel 的顺序为页头、内容、可选来源；有实际第三方项目时，来源保持页面最后。Provenance 统一生成默认收起的原生 details，内置“所用项目与来源”summary；调用方只提供来源内容，不重复添加标题，刷新来源时保留 summary 和当前展开状态。点击、Enter 或空格可展开，项目、用途、许可证、声明原文及源码下载入口完整保留。纯本站代码、浏览器内置接口不单独列为项目；project-sources 在工具依赖组合完成后统一移除原生接口条目及空来源栏，未登记外部项目继续明确报出许可缺失，不能隐藏。关于页的开源登记独立保留。

页面可以使用 HTML 语义作为声明式组合语法：

```js
import {render} from './ui/index.js';
render(container, `<div class="surface">
  <label class="r1-field"><span>参数</span><input id="parameter"></label>
  <button type="button" class="primary-button">执行</button>
</div>`);
```

`render` 在离屏模板中解析声明，再逐个调用同一套组件工厂创建新实例；按钮、字段、卡片等不会以原始 HTML 插入页面后再补样式或补标记。`insert` 支持追加、前置及前后插入。完整新树构建成功后才替换旧内容，坏模板不会破坏正在工作的表单。

声明式模板只能来自开发者维护的 UI 组成。动态线索、文件名和结果必须转义，或通过组件的 `text` / `value` 输入；模板解析不是任意 HTML 的通用净化器。模板拒绝脚本、iframe、内联事件等。CyberChef 的不可信 HTML 仍经 `parseInert` 提取文字，图表仍通过原有严格 SVG 白名单重建，不能送入 UI 渲染器。

不允许页面调用 `createElement`、写 `innerHTML`、调用 `insertAdjacentHTML` 或自行 `new Option`；从组件库导入相应方法。Canvas 算法和 SVG 图形几何属于工具的专用渲染层，地图、星图和网格无需改成普通表单组件。

## 交互与状态

文件拖入由 `mountPageFileDrop` 统一分发给当前工作区可见的文件入口，与文件选择共用原输入的 `change` 处理。多个入口均可接收时由玩家选择，也可直接拖到指定文件按钮。保留原控制器的验证和显式上传步骤。仅在切换输入模式后才显示的选择器，可以通过 `registerFileDropAnchor` 关联可见的模式控件。目录使用原文件夹选择器。实现对照 IT-Tools 固定提交 `d505845f918e946ec300af7b36efc107e2f66e9e` 的 `src/ui/c-file-upload/c-file-upload.vue` 第 63 行。

`FilePicker` 初始化时显示原输入已有的文件名。控制器回滚选择时调用 `setFilePickerFiles(input, fileList)`，清空时传 `null`。导入完成且后续使用已读入的内容时，调用 `setFilePickerFiles(input, null, { sourceName })` 释放原生选择，保留已采用的来源名，允许再次选择同一文件。仍需从原输入读取文件的截图等入口保留真实选择。更改内容、重置、恢复草稿或拒收新文件时，原控制器按实际保留的内容同步来源，已失效的读取不得回填或清除新选择。该接口只按纯文本更新文件名，不触发 `input` 或 `change`，不会重复读取文件。

- `tabsController` 管理标签与面板的 ARIA 关联、选择、焦点、方向键、Home / End、禁用项和动态增加标签。图片与音频共用它；CyberChef 使用 `visibility: false`，由原响应式布局决定多栏或单栏显示。
- `dialogController` 管理原生模态框、初始焦点、关闭按钮、外部点击、Esc 和焦点恢复。打开时同步测量可见视口，键盘缩小视口或浏览器平移时更新高度及顶部偏移，关闭／销毁时解除监听。旧 close 事件不能清除重新打开的状态。页面仍负责弹层互斥与导航目的地；手机目录先聚焦关闭按钮，搜索按需唤起键盘。
- `disclosureController` 同步说明面板的可见状态、按钮名称及 `aria-expanded`，展开不导航也不清除输入。可选 `responsiveQuery` 由共用控制器在初始化和视口改变时读取当前媒体查询状态，不使用可能过期的事件快照；只在可折叠视口启用 collapse 高度动画，桌面常开容器不保留裁切，内部浮层可完整展开；卸载或销毁解除媒体监听。能力组完整列表和必要任务选择使用共用控制器，不自行维护开关时序。
- `updateStatus` 同时更新安全文字、错误样式和 `data-state`。`setState` 更新 disabled / hidden / busy / selected / expanded / pressed；原生属性直接修改也可被生命周期订阅观察。
- `await copyText(text, isCurrent, failure)` 只在当前请求成功时返回 `true`。控制器用 `isCurrent()` 核对结果与当前页面，过期返回 `false` 时不再显示成功提示。浏览器拒绝直接复制后，只允许最新且仍有效的请求尝试选区复制。两种方式都失败时抛出错误，临时选区随即释放。
- 控制器返回 `destroy()`，销毁可重复调用，旧控制接口不能再激活界面；弹窗销毁时同步关闭并恢复焦点。说明按钮／面板任一端卸载即自动销毁。`onDisconnect` 注册组件确实离开文档后的资源清理；同一批次内搬动组件不视为卸载。

## 表单密度与可用空间

- `SearchField({control, icon, label})` 将图标与输入组成单个搜索框，统一可访问名称和外层焦点。内部 Input 不再重复绘制边框、背景、阴影或焦点轮廓。
- `FormGrid({density, minColumnWidth, align})` 按所在面板宽度以弹性行换行，默认最小字段宽 14rem，同一行控件底边对齐；`align:'start'` 用于输入与实时读数等需要从标签顶端对齐的组合。完整行选项、文件和复合参数不会产生自动网格的空列。默认 `compact`，可使用 `comfortable`；窄屏保持至少 44px 控件高度。短参数可以并排，`Field({span:'full'})` 用于多行、格式＋内容及预设＋自定义等复合字段。
- `reveal(node,{focus:false,block:'nearest'})` 同步使目的节点在各层滚动容器中可见；`focus:true` 同时恢复真实焦点。默认保留附近阅读位置，文章目录可用 `block:'start'` 对齐小节标题。公共滚动边距避开固定顶栏，不用固定延时等待布局。
- `SplitView` 默认 `align:'start'`，两侧面板按各自内容高度排列；只有明确需要同高的可视区域才使用 `align:'stretch'`。结果可用 `Result({attrs:{'data-variant':'metric'}})` 强调单个数值，或 `reading` 表示长文阅读；共同外观仍由 `ui/components.css` 拥有，控制器保留原结果与输入节点。
- `Button({variant:'danger'})` 用于会移除用户设置或保存内容的操作，以文字和边框标出风险；其语义和焦点行为仍为原生按钮。是否需要确认由真实操作的后果决定，不由颜色自动添加流程。
- `CheckGroup({label})` 让相关开关按可用宽度成组换行。每项仍是独立 Field／原生 checkbox，整行点击有效；复选框和文字同行。动态 CyberChef 参数保留原顺序、参数索引及条件隐藏。多控件字段用具名 group，每个控件单独命名，避免一个 label 同时包含两个输入。
- `SplitView({layout, minPaneWidth})` 将输入／结果或两组操作按实际容器宽度分栏／堆叠，默认最小面板宽度 320px，同一行面板默认顶端对齐、保持各自内容高度；面板内部内容仍从顶部自然排布，不用固定高度填充空白。`balanced` 用于始终并排的紧凑可视输入与预览，例如六点盲文；专用点阵和绘图坐标仍由工具负责。
- `Textarea({autoSize:true, minRows, maxRows})` 按内容与换行调整高度，长内容达到上限后内部滚动，默认 4–12 行。普通输入事件和宽度变化共用同一实现；程序修改使用 `setTextareaValue`。原生手动拖动高度仍有效；卸载会清理 ResizeObserver 和待执行帧。声明式模板可提供 `data-fit="content"` 与 `data-min-rows`。
- `EmptyState` 与 Result 的 `data-state="empty"` 共用紧凑占位规则，不为没有输出的状态保留大型装饰区。真实结果、下载与处理链继续使用原始字节。

组件外观与密度规则只在 `components.css` 维护。模块样式只负责组成、图形和工具特有布局；不能再用 `.chef-check` 等页面选择器覆盖公共字段方向或焦点。

## 通用动效

线性菜单共用悬停滑动背景；二维按键与换行操作区由各按钮独立拥有原 Animate UI 悬停反馈，不能让背景跨越其他按键滑行。共享层依据真实几何判定，在宽度、可见成员和减少动态设置改变时更新，卸载清理观察器。

`RecordDetails({items,supplementary,original,raw,links})` 将资料模型提供的常用字段、可选补充和完整原始资料分层显示；字段说明、来源链接和 JSON 放在原始资料折叠区。复制、下载与笔记仍由原控制器从完整模型读取，不能读取当前展开的 DOM 来保存。

页面进入使用 Animate UI Effect 的官方 `spring.entrance`，普通内容偏移 16px、触控 8px，分组顺序间隔 32ms（至多 96ms），不缩放页面。其余公共节奏和状态样式在 `components.css` 维护，JS 读取同一时长与曲线（支持 ms／s，保留 0ms）：按压 100ms、焦点／反馈 160ms、标签／结果 240ms、展开 260ms；弹窗及侧栏复用对应上游定义。CRT 仍为静态纹理。

- `motion.js` 接收 core 的真实挂载、卸载、属性和结果内容变化。ToolPanel 进入优先调用真实 Animate UI Effect：可移动内容滑入＋淡入，根节点不变换；包含固定／粘性工具的表面淡入，其安全标题／控件滑入。原节点、监听器和文件保留，不新建第二套页面；中断从当前状态继续，已落定的新页面重新进入。结果与 Status 共用反馈；输入事件短暂抑制重复进入，持续进度不重启仍在播放的反馈。
- `animatePresence(node, {kind:'enter'|'feedback'})` 用于操作切换或程序写入的结果，所有显式调用也共用连续输入抑制；`setTextareaValue` 同时处理只读结果反馈。持续计算、进度或模拟快照使用 `setTextareaValue(node, value, {feedback:false})`，保留即时内容和自适应高度，单次操作仍默认反馈；不能在页面关闭公共动效或创建独立动画。重复进入从当前绘制位置继续，切页／卸载、后台页面及系统减少动态效果会取消持有的动画。
- 跨 ToolPanel 和同面板内改变真实功能／方向均在原控制器准备完成后调用共享 `animatePresence`，不依赖新节点挂载。路由准备期间用 `data-motion-pending` 抑制提前进入，避免慢加载内容出现时动画已播完；不延迟逻辑、焦点或取消。原生导航应用参数时的 `input/change` 事件仅带 `detail.uiSource='navigation'` 来源标记，不携带参数值；共享动效不把这些初始化事件计入连续输入抑制。真实输入、普通合成输入、减少动态与取消边界保持原规则。
- `prepareInitialPresence()` 由公共 UI 入口导出，仅为初次启动协调两个渲染阶段，让控件挂载与首次尺寸通知在加载层仍可见时完成；不使用定时延迟。已在后台或等待期间进入后台时立即结束，并取消帧回调和可见性监听。启动模块随后同步解除自己的 inert、移除加载层并对真实面板调用原 `animatePresence`；隔离中的节点不播放提前入场，不能用整页回退淡入代替可见卡片效果。
- `animateCollection(container, update, {key})` 用于有稳定记录 ID 的列表／可视选择器，先读取旧位置与变换，再同步执行 update，按键匹配新元素并插值。当前塔罗牌扇形切换使用此接口；最多测量 48 项，不复制退出节点，也不复制用户输入。
- `tabsController` 的滑动指示条是 TabList 伪元素，无额外子节点。用布局坐标避免按压缩放污染宽度，并跟随窄屏换行后的实际行位置；ResizeObserver、滚动、字体加载及动态标签共用测量，销毁时清理监听。默认相对定位使用低优先级，不能覆盖页面已有的 sticky／fixed 布局。隐藏标签的状态即时生效；多个桌面面板仍由原响应式布局决定。
- `disclosureController` 即时更新逻辑状态、inert、ARIA 和文案；普通折叠由实际 Animate UI Collapsible 拥有进入／退出，高度归零后隐藏原内容，关闭面板立即停止接受键盘输入。原生 details 使用 ::details-content；浮动菜单声明 `data-motion="popover"`，控制器保留该声明，未声明时才默认 collapse，避免高度动画裁切菜单或破坏属性面板滚动。浮层在打开及退出期间都保持脱离文档流，关闭立即停止命中，不能因移除 open 属性恢复普通排布而挤动表单。
- `dialogController` 仍同步 showModal／close、焦点、inert 与 ARIA；原生 display／overlay 离散过渡负责退出；纵向布局和定位独立于 open，退出时短暂保留视口尺寸快照，在完成／重开／销毁时清理，避免关闭期间横排或跳位。`leaving` 和 `ui:exitcomplete` 只协调视觉清理（例如把侧栏搬回布局），不延迟导航／计算。重新打开或销毁使旧退出回调失效；不支持离散过渡的浏览器直接关闭。
- 执行按钮只有真实 `aria-busy=true` 时显示转圈，不依据 disabled 猜测。已知成功通过 `updateStatus(node, text, 'success')` 显示完成标记；失败、停止和输入作废各自保持真实状态。公共 action 对实际 Promise 提供忙碌反馈，独立 Worker 的按钮在已有控制函数中明确同步。
- CSS 和 JS 均响应 `prefers-reduced-motion` 的实时变化。减少动态效果时保持状态和静态忙碌指示，不播放过渡；普通状态结束后不维持轮询或 RAF 循环。自动高度编辑器在输入时即时调整，不为每个字符补高度动画。

生命周期 `ui:mount`、`ui:unmount`、`ui:state`、`ui:open`、`ui:close`、`ui:toggle`、`ui:select` 保持兼容。观察器只处理真实工厂实例，不补标记或重建 DOM。退出必须在公共控制器内协调，不能依靠已经移除的 `ui:unmount` 执行。

## 验证

只验证本轮改变的组件行为及代表性直接使用方，执行范围以 [TESTING_POLICY.md](TESTING_POLICY.md) 为准。文案、标签和简单样式可针对性查看；下列专项覆盖是保留的测试能力，不是每次修改都要完整运行的清单。

```bash
# 可选候选计划；先排除与本轮无关或粒度过宽的检查
npm run test:plan -- --files public/ui/controls.js
# 仅在候选范围恰当时运行，否则选择具体用例或针对性查看
npm run verify -- --files public/ui/controls.js
```

源代码审计覆盖公开入口、组件工厂、动效与外观所有权；单元和浏览器用例覆盖真实实例、输入保留、表单、安全展示、键盘、焦点和生命周期。仅选取本轮改变的契约；工具页面遍历及完整多视口矩阵保留给明确的全量任务，不因修改共享组件就自动执行。算法回归只在对应算法、数据或接口直接受影响时运行。

布局专项逐项渲染 505 个官方参数定义，检查控件裁切、复选项位置、整行点击改变参数和复合字段命名，并实际执行 ROT13／Base64。覆盖五类搜索、盲文点阵与结果、短结果编辑器、键盘尺寸视口、可见视口单独缩小／偏移、工具页控件边界及字号放大；不是仅检查页面存在，也不冒称实体安卓测试。

动效专项使用正常动态设置，检查真实路由、按压、侧栏、弹窗进入／退出与重开、说明反复开关、标签几何和键盘、忙碌／成功、结果替换和卸载、桌面浮动菜单、实际塔罗切换与 ROT13、动画期间的粘性标签、手机抽屉与键盘视口、系统偏好实时切换和闲置清理。其余布局／算法回归按实际影响选择，不以仅在减少动态设置下通过代替正常动画验证。

网站页面由 `site-pages.js` 组合相同的 ToolPanel／Card／Field，关于与设置使用 ToolHeader。首页仅包含已收藏、最近使用和工具导航，不添加宣传标题或介绍区。ToolCard 统一首页和弹窗目录的图标、文字、点击与明确收藏状态；网站页面不显示工具专用帮助和收藏页头。`preferences.js` 对本机设置作版本／选项校验，根属性驱动公共字号、密度、扫描线和动效，减少动态效果同时取消已有 JS 动画并关闭 CSS 过渡；系统减少动态效果仍优先。

默认组合约定：不指定组合类名的 Card、Field、DataList 分别使用共用 surface、ui-field、ui-data；默认留白、字段间距与资料排列在 components.css。指定既有组合类名时保留原组合。FilePicker 提供 triggerLabel 时由组件隐藏原生文件输入，只显示触发按钮和文件名；文件对象与程序化选择仍保留。新增工具不得用局部 CSS 补这些基础行为。

## 转换工作台

`ConversionWorkbench({id, settings, inputLabel, resultLabel, inputLimit})` 返回 `{root, parameters, input, output, run, stop, use, copy, save, status, details}` 等节点和 `validateInput(text)`。参数使用 Field／FormGrid，输入和结果使用有界自适应 Textarea，桌面双栏、窄屏自然单栏。控制器管理输入版本、停止、超时、清理和真实结果。方向使用原表单的 Select，结果由“作为输入”显式采纳。输出使用 setTextareaValue，禁止直接复制一套页面表单或增加独立动效。

`inputLimit` 与实际引擎的计量单位一致。`{ bytes: n }` 计算 UTF-8 字节，`{ codeUnits: n }` 计算 UTF-16 码元，默认上限为 65,536 个码元。由工具自行检查容量时传 `null`。不要给工作台另加原生 `maxlength`。粘贴、结果回用、草稿回填和运行都校验原始完整内容。超限时保留全文并提示缩短，输入法组合完成后再校验。

`basics/session.js` 和 `expansion/session.js` 通过 [createConversionSession](../public/conversion-session.js) 绑定原有表单。转换控制器将程序回填的原始字符串与 textarea 的显示快照分开保存；原生文本框会将 CR／CRLF 显示为 LF。追加／读取使用 `adopt`／`getInput`，手动编辑清除原始快照；结果采纳和导出读取真实结果。不能从显示值重新构造引擎数据。

工具元数据统一从 `capabilities/registry.js` 读取，搜索使用 `tool-search.js` 的公共词汇，全部 `searchEntries` 调用委托 `capabilities/search.js` 的同一模型，首页顶栏、分类总览和完整目录共享别名与匹配规则。固定本地 Fuse.js 7.5.0 在无直接匹配时提供近似拼写候选，只索引公开名称、别名和操作字段，不索引玩家内容；普通构建不安装 npm 依赖、不联网取库。全局搜索默认排除科普，可通过设置中的“搜索中显示科普”启用；显式科普分类搜索始终可用，代表入口、完整列表和搜索匹配相同稳定能力 ID。已有转换仍调用原算法；旧单向入口通过 `resolveCapability` 保留原方向，原表单方向下拉框保留源输入、立即取消并作废结果；“作为输入”显式采纳真实输出字节，再按需切换方向。保留具名兼容参数、各方向草稿及明确路由状态，不给哈希等操作推测逆向或承诺无损往返。

顶端 `SearchField` 持有唯一的 `Input(role=combobox)`，结果用非模态浮层和 `listbox`／`option` 语义组成，实际焦点保留在输入框，通过 `aria-activedescendant` 表示键盘候选。Ctrl／⌘+K 聚焦原输入，上下键选择、Enter 打开、Escape 关闭；组合输入期间不抢占中文输入法，外部点击、焦点离开和任务切换关闭浮层。卸载清理所有监听和候选引用，不复制第二个输入或借用模态对话框实现顶端查找。

全局查找尊重编辑器已处理的快捷键，笔记中的 Ctrl／⌘+K 由链接编辑器处理。转换工具统一使用 `bindRunShortcut` 接收执行快捷键，避免在父节点重复执行。公共 Select 只列出原生表单中可见的选项，选项自身或所在组的 `hidden` 状态变化时同步更新，提交选择前重新校验当前节点。

## 能力工作区组成

能力总览使用公共 Card／ToolCard／Button／Disclosure 等组件，数量从当前组成员计算，代表入口覆盖不同用途。“全部 N 项”只展开本组；完整目录使用 SearchField 和稳定分组索引，选择任务在同一文档进入真实工作区。桌面侧栏与手机抽屉继续由 `workbench-shell.js` 和共享弹窗控制器管理，不复制侧栏节点或工具输入。

任务外壳组合当前标题、收藏、相关科普、使用说明、返回组、全部功能及原工具节点。相关科普与使用说明同属页头 `.heading-actions`；不生成分类面包屑、同组 peers 横排或原生方向按钮。原表单保留唯一的方向 Select，工具控制器仍拥有输入、参数、Worker 和结果：切换方向或任务时输入可按模型共享，旧结果同步作废，路由仍记住实际方向；原控件节点不能被导航层重新创建。浏览／详情、输入／结果布局使用公共响应式组合，公共样式与动效保持原有所有权。

专题工作区在同一表单内选择其真实操作／原生变体，使用公共 Select／Field，名称为“操作”或具体用途，而非把所有成员统称“方向”。成员来自登记的 `actions`／`variants`，不另写菜单或算法；原控制器保留输入、文件、成员独立草稿和真实结果模型。切换时同步取消旧计算并作废旧结果；只有 `operation-pairs.js` 声明的实际逆向对可转移具名且语义兼容的参数，专题本身不可逆。来源按当前实际成员／方向刷新，不能将代码运行专题全部引擎同时列作一个语言的依赖。原生变体可声明 selectionGroup、selectionLabel、selectionOrder，由工作区使用公共 OptionGroup 组成分组选择，不复制语言目录或控制器。

Base 家族、数字与字节、字符编码与码点、文字转义分别按真实格式选择操作。整体整数换进制的 `native:radix` 与逐字节 Binary／Decimal／Hex 表示保持不同语义；不能用统一表面排布抹去字节、码点和整数的输入单位。原生方向 Select 保留，独立草稿按实际成员及方向保存，切换家族或成员本身不采纳结果。

二维码采用混合 `variants`：公共成员 Select 仅发出经登记的实际成员身份，app 激活该成员原有 `open`／面板与控制器，不复制 QRazyBox 画布、ZXing 图片输入或 CyberChef 表单。二维码生成的 PNG／SVG／EPS／PDF、识别的图片字节与修复矩阵各用原接口；图片来源明确选择原图／当前视图，修复的沿用图片和结果的“作为输入”均须显式操作。原始操作链接与搜索意图仍精确到达生成或对应识别实现。

共享来源所有者在成员激活完成的 `arg:tasksourceschange` 后重建当前末尾来源，保留各面板组装后的来源基线及当前选择；返回原生成员和重复挂载不能沿用另一个成员的项目列表。此事件只含任务元数据，不传图片、文字、参数草稿或结果。二维码修复的异步图片与 Worker 由实际成员租约作废；ZXing 通过注入的 `beginExternalTextResult()` 返回 `{isCurrent, publish, clear}`，发布到统一结果模型，确保显示结果与笔记／图稿动作同步启用或失效。公共 UI 不持有这些引擎状态。

处理链只有一个可见工作区入口；Fork、Merge、Register 等 10 个内部流程与新增 78 个 `recipe-only` 操作继续由真实配方选板呈现，不用 `CapabilityButton` 另造目录入口、推荐或独立科普。原 5 个 retained 边界和全部 505 项来源覆盖不变。Alpertron 只由 integer 的声明生成一个工作区，不再创建已退役高级方程、幂和等面板。

资料可视浏览、媒体素材和模拟状态由各专用模型负责。资料点选与关联使用真实记录 ID；图片原始文件与当前结果分离；围棋／国际象棋及其他模拟的规则不因共享外壳而混合。旧路由和收藏 ID 保持兼容，目录能力 ID 不直接进入旧偏好格式。来源许可仍在工作区最后，帮助不重复铺在正文。

`CapabilityButton({entry, onOpen, compact, selected})` 返回公共按钮，使用稳定能力 ID 与实际名称，可明确标记双向操作；`CapabilityGroup({group, entries, onOpen, expanded})` 返回公共卡片，按登记展示代表入口与完整列表，过滤未开放记录并计算可见数量。分类元数据与私密任务输入分离，组件不运行算法、不保存用户草稿。

## 科普阅读组成

科普是第五个正式分类 `knowledge`，沿用原四个工具领域组成 `learn-codec`／`learn-reference`／`learn-media`／`learn-other`，不另建一份工具分类表。每项可见功能提供一篇规则文章，双向功能族一篇，专题只占一个入口。`knowledge/articles/` 保存成员内容，`knowledge/topics.js` 纯投影合并时保留每个成员的机制、步骤、完整实例、边界和逐节原始文献，来源 ID 去冲突后重映射引用；`content.js` 校验并冻结精确 `capabilityIds`，数量与登记一致，不以组概论充当覆盖。配方专用 78 项不独立登记文章。

`mountKnowledge(main, {navigate, onArticleChange})` 返回 `{panel, activateArticle, cancel, destroy, selected}`，在同一文档挂载 `#panel-knowledge`。`activateArticle(id)` 打开稳定文章 ID，空 ID 返回主题目录；文章能力为 `learn:<id>`，链接为 `#knowledge?task=learn:<id>`。`onArticleChange` 只同步导航身份，不保存工具输入或用户阅读内容。

目录使用公共 SearchField、Toolbar、Button、Status 与 Result；按钮只显示基本功能名称，页头和正文标题不追加解释后缀、概要或分组标签。正文使用 Card、Box、DataList 与 ReferenceList 等公共组件安全呈现机制、输入／输出例子及对应原始依据。SplitView 在桌面显示目录与正文，窄屏切换并提供返回目录、焦点恢复；先选领域再显示该领域的主题筛选，避免平铺全部主题。页面 CSS 只管理组成与排布，外观和动效仍由公共组件层拥有。

关联按钮通过统一登记与 `resolveCapability` 使用真实任务和旧方向别名，工具页通过登记的 `learningIds` 显示相关科普。重复打开同一文章保持正文节点与焦点，关联载入使用修订号拒绝旧回调；`cancel()` 作废在途更新，`destroy()` 幂等释放 ResizeObserver、事件、动画及阅读引用，卸载由 `onDisconnect` 清理。文章文献通过公共 ReferenceList 在文章末尾集中呈现一次，小节 sourceIds 仍保留准确的依据关系，引用不是集成依赖；真实查询工具与引擎继续保留其精确项目／数据许可，实际复制第三方文字或图像需按素材许可署名。

### Discovery composition defaults

`SearchField` owns its surface, flex layout, constrained 20px icon and full-width named input without requiring a page class. `EmptyState({size:'compact'})` supplies a 44px compact variant for collection widgets; the default variant retains the result-pane layout. `CapabilityGroup` uses canonical public metadata and an inline disclosure with an accurate visible count; retained inventory rows cannot become executable buttons. `CapabilityButton` supplies the same task control in the overview, full directory and workspace.

## 有界字节网格与资料选择

`ByteGrid({id,label,rows=32,onSelectionChange,onPageChange})` 由公共入口导出，返回组件根节点。`byteGridController(root)` 提供 `setData({length,read(offset,count)},{offset})`、`select(offset,{extend,focus,end})`、`refresh()`、`viewport`、`columns`、`selection` 与 `destroy()`。数据源只提供有界片段；最多 64 行，默认 32 行。列数按实际宽度与字号选择 16／8／4，窄容器及大字号回退到 2 列。地址和 ASCII 在窄布局中让出可编辑字节空间。

网格使用一个键盘焦点、真实 `aria-activedescendant` 和选区；方向键、Home／End、PageUp／PageDown 与 Shift 扩选由组件维护。ASCII 是只读镜像，编辑和跳转使用正常触控控件。普通按钮至少 44px；有界可视网格的密集单元属于复合图形，必须同时提供键盘、偏移和选区控件。隐藏／移动保留状态，真正销毁后释放读取闭包、观察器、数据和事件处理。

`Button({variant:'choice',attrs:{'aria-pressed':...}})` 提供多行资料选择；`Result` 的 `data-size="compact"` 适用于紧凑空态。公共颜色、选中状态和动效仍由组件样式与动效所有者维护。资料页只组合真实记录、分页和解释，不通过页面 CSS 补公共控件缺失。

资料界面必须反映真实收录范围：完整选定标准／目录的固定快照可以提供本地检索，人工精选、少量样本与演示数据不能包装成同用途完整数据库。退役资料从模型、生成数据与统一登记移除，不保留隐藏的旧页、空筛选项或不可用按钮。外站资源使用明确说明及外链，不标成本地集成项目；文件解析能力仍使用原素材上传入口。例如本机 CIF 归入 `#model`，不为已删除的晶体样本库保留第二个入口。

## 多行记录与有界目录

`Result({layout:'collection'})` 由公共样式提供内容高度的网格行；有界目录只约束容器滚动，不压缩每条记录。`Button({layout:'stacked'})` 提供标题、摘要与标签的多行布局，保留至少 44px 点击目标。科普及 IT 资料采用同一接口，页面只设目录边界和摘要行数。新增消费者需校验长标题、200% 字号、子内容在按钮边界内及邻行不重叠。

公共侧栏的 `data-sidebar-motion` 描述动作意图：`toggle` 用于主动桌面收展，保留让位过渡；`responsive` 用于断点放置，正文与侧栏即时同步，不能以页面额外左边距修补遮挡。

## 规则文献旁注

`ReferenceList({items,label='规则依据',...options})` 使用标准来源记录 `{id,title,publisher,url,language,kind,locator}`。它显示可访问文献链接、发布机构、章节与语言，外链带 `noopener noreferrer`，拒绝脚本／数据协议、带凭据 URL 和非同源 HTTP；本地引擎记录标明资料性质，逻辑路径从当前应用资源根解析，保留子目录部署。组件只呈现来源，不自动发起外部请求，公共组件样式提供自然换行、44px 链接目标与大字号窄屏排布。

文章内容所有者先校验逐节来源绑定，渲染者以本篇 source ID 查找，不从页面临时凑外链。来源旁注不注册文档为软件依赖，不生成浏览器 Web API 或本站仓库页脚。

`DataList({items,valueFormat:'literal'})` 保留例子字节、位分组和点阵文本的换行／间隔，值使用公共等宽字体并可在窄屏换行。默认资料值布局不变，不靠知识页的 CSS 临时模拟点阵。

## 统一转换布局

`ConversionLayout` 只组合方向／参数与操作卡片、响应式输入／结果卡片及状态；`ConversionWorkbench` 使用它提供原生转换控件，CyberChef 单项任务也使用同一布局。方向用原生 Select，执行及停止在上方，结果操作留在结果卡片。页面标题和说明由共享页头持有，不在任务内重复生成。移除反向快捷按钮后，先“作为输入”、再选方向仍通过原控制器采纳实际字节及已执行参数快照；纯方向切换不得采纳结果。

两者均返回 `panes`、`inputCard` 和 `resultCard`；`ConversionLayout` 还返回独立的 `options` 和 `support` 节点。输入说明、示例和可选文件导入使用 `inputSupport`／`support`，位于整对输入与结果之前，不能再夹在单侧标题与主要编辑器之间。工具来源模式决定说明均为空时同步隐藏 support，不保留空行。共享 SplitView 默认 `start`，输入／结果卡片各自按内容决定高度；确有等高需要的专用视图显式声明 `align: stretch`。切换文本、文件或媒体来源不再强制拉高短卡片；不复制输入节点或改变草稿归属。

转换控件区让设置和执行共用可换行布局流：`FormGrid({layout:'flow'})` 在 `.ui-conversion-settings` 内保留现有方向和参数字段，`.ui-conversion-execution` 紧随参数排列执行／停止和真实状态，空间足够时按钮与字段底边同行。字段仍保留自己的标签、顺序与节点；短参数按内容所需宽度展示，`data-span="wide"` 的复合字段以 480px 为基准容纳预设与自定义控件，窄屏自然换行；`data-span="full"` 的长编辑器仍独占整行，隐藏分组和空状态不占位。嵌套参数分组应显式使用该布局，不能用 CSS 强制摊平任意内部表单。

`ConversionLayout` 由一个外层 Card 承载完整工作区；设置区使用 Box，输入和结果是无独立边框的内部 Card 区段，分栏由细分隔线连接。内区标题只有一处，原文本控件继续保留 aria-label 和原节点。CyberChef 空结果使用明确 EmptyState，成功后由原结果模型替换成真实文本／图片／文件视图；不根据“只有一个 p 子节点”猜测空态。结果动作通过 `data-variant="result-actions"` 组合，笔记操作按原租约加入同一行，使用 quiet 次级外观。普通按钮按压、焦点、取消与动态偏好保持。

有共享图片／音频／视频上传器的操作任务，由 `native-workspaces` 将原上传节点、文件信息与真实状态移动到任务输入卡片，离开时按原父节点和位置恢复；不复制上传控件，不重置素材模型，也不保留空的上传侧栏。CyberChef 输入来源的原 Field 与方向／参数一起位于顶部控件栏，上传器、文本编辑器和来源预览仍归输入卡片。输入与结果标题之下直接呈现内容，避免来源选择器把左侧编辑器单独下推；生成任务同步隐藏来源 Field，原来源选择、草稿、文件和显式结果采纳保持。

自适应 Textarea 的 CSS 最小高度与 `minRows` 共用 `--ui-textarea-min-rows`。成对转换的主要输入、空结果及文字输出使用同一四行最小高度，随编辑字号变化，长内容仍按实际内容增长至原上限并可滚动；附加 JSON、候选片段及其他小编辑器保持各自的行数，不跟随主编辑器撑高。程序写入继续使用 `setTextareaValue`。空 Status 和空来源预览不预留装饰位置。来源区使用同一响应式网格排列完整项目、用途、许可和原文折叠项；单个项目不被强行挤成窄列。

带直接 Field 子项的 Toolbar 统一按控件底边对齐，并由操作栏拥有行间距，Field 不再重复添加底部外边距。旧模板中的 `r1-controls`、`spectrogram-controls` 同样通过 Toolbar 工厂生成。

### 紧凑布局回归

首页收藏／最近使用及能力分组同排卡片顶部对齐，各自按内容确定高度。转换参数中的预设与自定义控件保留原数据模型、具名 group 和独立标签，在宽容器并排、窄容器换行；自定义编辑同步清除不匹配的预设显示。小型符号输入与输出共用分栏，固定列数方阵在可用区域居中。`scripts/browser-layout-balance.mjs` 验证真实转换、点选、页面尺寸和正常／减少动态模式。

`confirmAction(button)` 仅在真实操作成功后显示短暂完成标记；再次操作、禁用或卸载时清除，保持原按钮文字和几何尺寸。`resizableDock` 在共享 motion 层过渡布局预留宽度，快速开合从当前绘制宽度接续，拖动、键盘调宽及响应式切换立即取消插值。

## 真实 Animate UI / Motion 接入（2026-10-19）

用户本轮要求实际安装并使用上游项目，替代上一轮仅参考外观的实现。`ui/animate-ui.js` 统一连接真实 Effect、Button、Collapsible、Checkbox.Indicator、Tabs.List；`ui/motion.js` 编排页面进入并使用 Motion 的 DOM 动画接口处理结果反馈、列表重排及笔记分栏。调整动效时先检查并优先复用当前接入的 Animate UI 原语，不能用删除或弱化动画替代修复。

- Collapsible 的 React 外壳拥有高度、透明度、退出和中断；原面板作为不透明内容节点移动到外壳中。工具输入、文件、笔记编辑器不由 React 重建。关闭同步设置 inert/aria-expanded，视觉退出结束后才隐藏内容。
- Button 使用上游 asChild/ref 接到原按钮；按压手势由库拥有。复选框保留唯一的原生输入、整行标签激活和 checked/indeterminate 属性，通过 portal 使用实际 Indicator；库内部表单节点不挂到网页。
- Tabs.List 使用真实上游滑动指示器，原标签按钮、键盘选择与原 TabPanel 不替换。原伪元素指示器不再使用。
- 一般元素过渡使用 Motion mini 的浏览器动画实现；React 组件使用上游 Motion React。共用中断、输入抑制、系统/网站动态效果偏好、不可见/卸载清理。连续文本/滑块输入抑制重播，明确点击和复选切换不被当作连续输入。
- React 控制范围限定在共享外壳和装饰反馈。不得把工具私有内容交给另一套 React 数据模型，不复制文件/编辑器，不延迟计算取消、结果失效或焦点状态。移动原组件不重新播放整个子树的进入动画。
- `npm ci --prefix tools/ui-runtime` 后执行 `node scripts/build-ui-runtime.mjs` 重建本地包。普通 `npm start`/`npm run build` 不访问 npm/CDN。确切版本、包完整性与许可证记录在 `public/vendor/ui-runtime/UPSTREAM.json`，关于页及全站实际页末列“界面组件与许可”。Animate UI 为 MIT + Commons Clause，其他真实打包依赖按各自 MIT 原文保留。

## 2026-10-19 交互所有者补全

- 普通单选由真实 Animate UI Select 提供触发器、浮层、方向键、选项高亮与选中动画。原 select 仍保存值、选项索引、表单、校验与 change 监听；不可同时获得焦点或接受点击。程序设置 value/selectedIndex、替换 options、禁用和表单 reset 会同步展示。多选和 size>1 的列表保留原生列表语义。浮层在原生 dialog 内时挂在同一顶层，离开任务或卸载时关闭和清理。
- 直接复用 SidebarHighlight 同源的 TriggerHighlightScope/useTriggerHighlight，为侧栏、页头和共享按钮组提供同一种滑动高亮；不接入上游 Provider 的 cookie/快捷键状态，网站偏好仍为唯一所有者。当前分组首批最少按 40 项上限加载，避免自动定位只展开到第一项；最近使用更新保留点击条目的滚动位置。
- 品牌留在原始顶栏节点，不再随侧栏开关换父节点。侧栏、页头、主体采用同一官方 slide 参数，响应式切换立即生效。
- 弹窗保留原生 showModal/close 的焦点与 inert 机制；动态定义直接从锁定版本的 Animate UI modal-motion 模块导入，Motion 执行翻转/缩放/模糊及 Sheet 滑动。CSS 只负责原生顶层退出保留与背景渐变，不再同时叠加一套内容位移动画。
- 搜索建议、脑图菜单和属性浮层共享可中断的出现/退出；关闭同步撤销命中与键盘访问，输入时不会重复播放结果入场。收藏状态反馈只在真实变化时播放，重复同步不能触发闪烁。
- 这些规则替代上文旧版统一 300ms 弹窗时序。参数从实际安装版本的 motionTokens / toCssTiming 导出，维护升级需重新核对依赖、许可、选项兼容与浏览器回归。

导入组件在真实节点 ref 创建时通过 core 注入的登记函数进入同一个生命周期表；不是给扫到的 DOM 补 data-ui，也不允许页面伪造登记。普通参数控制器继续只写原 select。菜单的视觉触发器属于组件适配层，不能另存参数草稿。

笔记侧栏关闭同步设置 hidden/inert、保存与恢复焦点；原编辑器在退出完成后归位。快速重新打开取消旧归位回调，转到完整笔记页时立即归位；笔记侧栏启用窄屏模式时移入原生抽屉，不能让过期退出把新页面的编辑器重新隐藏。

### 统一悬停与绘制层级

- 共享 UI 自动为可见的 Button／IconButton 同级操作组以及侧栏导航装配上游 TriggerHighlightScope，不按页面单独仿写 hover；Tabs 和 Select 保留自身同源高亮所有者，避免双重装配。
- 图形控件可用 `Button({appearance:'custom',variant:...})` 保留自身有意义的不透明表面，不交给移动高亮层清空背景；按压动画、焦点和原生按钮语义仍保留。外观变体仍归共享组件样式所有，例如重叠在白键上方的 `piano-key` 黑键。
- 高亮在操作组统一的独立绘制层中移动，该层始终位于全部原控件和文字下方；禁止每个条目单独 isolation，否则背景跨越其他条目时会盖住文字。没有额外条目包装，不改变控件布局或点击区域。
- 高亮所有者必须拥有实际布局盒；`hoverOwner` 跳过 `display: contents` 的排版包装，继续查找可绘制宿主。结果操作中的笔记／图稿按钮与复制／下载归入同一个外层 Toolbar，复用相同的悬停与键盘焦点反馈，不给各页面另加背景补丁。
- 绘制宿主位于共享控件组的 Shadow DOM 中，slot 透传原控件；不增减 light DOM 子节点、不改变列表编号或来源页脚的位置。动态替换标签／列表不直接删除 React 管理的高亮节点；隐藏、禁用、移除与减少动态偏好统一清理。悬停与焦点反馈使用同一实现，触屏不依赖 hover 才显示操作。

- 普通悬停不重新扫描或布局测量已装配的按钮组；只有成员／禁用／可见状态改变才同步结构。显式交互刷新动态偏好，避免连续输入期间的临时抑制永久残留。

参考 Animate UI `c28163655493f98bff9dc0362301a6242f74a1fd`，`apps/v2/components/ui/button.tsx:7–26` 的普通操作反馈，沿用本站已固定的 TriggerHighlightScope，不修改上游运行包。`scripts/browser-action-feedback.mjs` 在真实 Base64 结果及共享结果操作夹具中核对高亮位置、唯一绘制层、原按钮点击区域、禁用后恢复及动态移动，分别验证正常／减少动态效果；不能只检查按钮文字变色或自身背景计算值。

## 全站布局所有者修正（2026-10-26）

未启用 JS 自适应的旧 Textarea 在支持 `field-sizing: content` 的浏览器中使用内容高度：普通编辑器至少四行、只读结果至少两行，上限十二行后滚动。直接写入 value、清空与动态 readOnly 均由浏览器同步布局；不支持的浏览器保留原 rows 回退。已有 `data-fit=content` 控件继续由原自适应所有者管理。

resultRecording 的笔记／图稿按钮归入传入锚点所属的 Toolbar，或锚点 Card 内部，不作为 SplitView 的额外列。动作组可逐按钮换行，保持租约、禁用及原节点。公共 Card 的主题规则以应用／组件选择器拥有足够优先级，旧页面 class 不能覆盖编年史表面和直角。

## 设置与播放偏好（2026-10-26）

设置页复用 Field、Select、Button 的 switch 语义及 Disclosure。显示、使用习惯、声音、数据分别成组；宽屏组内两列，窄屏按原顺序单列。外观主题置顶，未指定主题的旧设置默认使用深色「迷雾」。编辑区字号与输入／结果换行通过共享组件变量和根节点偏好生效，只改显示；自适应 Textarea 在偏好变更时重新测量。

`preferences.js` 统一校验主题、明暗模式及各主题的样式差异。字体、圆角、边框、阴影、主按钮及背景仅接收预设值，深浅模式共享该主题的修改。恢复本主题样式仅清除此主题的差异。「迷雾、沧澜、松笺、星云、绯页、蓝图」的预览和工作区共用主题变量与样式偏好，保留原主题键名。沧澜单独记忆扫描线开关，默认关闭。其他主题共用原扫描线开关，字号和密度仍为全局偏好。参考 it-tools 固定版本 `d505845f918e946ec300af7b36efc107e2f66e9e` 的 `src/stores/style.store.ts` 第 7–8 行，本站由偏好模块统一同步根节点与系统明暗变化。

`bindRunShortcut(root, button)` 统一 Ctrl／⌘+Enter，读取根节点 `data-ui-run-shortcut`，拒绝组合输入、重复按键、禁用／隐藏按钮与外部弹窗，直接点击原执行按钮。ConversionLayout 自动绑定首个执行动作，控制器不重复绑定。`configureMediaPlayback(register)` 由 app 注入播放注册器；共享 audio/video 工厂不导入应用服务，创建时即应用全站播放偏好。

`resizableDock({narrow:true})` 在窄屏把同一个工作区节点移入原生 Dialog，沿用 dialogController 的焦点和虚拟键盘可视高度；普通调用仍按原 onNarrow 回退。移动过程中不重建编辑器。参数预设使用 Disclosure、Field、Select 和 Toolbar，只显示当前工作区的安全参数预设；转换页通过 options 槽放在独立次级区域，不与执行按钮混排。

### 2026-11-03 输入与结果操作补充

- `ConversionLayout.setResultReady(boolean)` 由原结果控制器调用，让“查看结果”定位按钮随真实结果同步更新。输入变化、取消或任务切换导致结果失效时关闭，离页保留完整结果的工作区按原结果状态恢复。不观察 DOM 猜测运算完成。Magic 候选可把 `panes.dataset.layout` 设置为 `stacked`，其他任务使用 `responsive`。
- CyberChef 输入预处理与目标操作分开说明。Base 编码参数、Magic 分析参数和 AES 附加设置使用原控件的 Disclosure，不改引擎默认值、参数索引或草稿。摘要只在实际修改时显示调整数量；关键输入要求保留在共用说明区。
- 共享输入节点（含分析文本）由 `native-workspaces` 搬入真实输入卡片并在离页恢复；输入控制器按来源选择显示当前唯一编辑入口，不复制文本状态。
- 图片输入使用 `ImageInputPreview()`。文件控制器在选图、换图、恢复草稿和跨工具接收原图时调用 `show(file)`，清空时调用 `show(null)`。已有可见原图画布的页面直接复用画布。预览在本机生成，执行仍使用原始文件。参考本仓库 `7657f180fb7156c8c074ad3ee54c26dd09ff66e7` 的 `public/chef-tools/source-preview.js:6–31`，沿用对象 URL 与选择变更时释放的做法。
- 文件状态只显示一次：页面已持有包含文件名／数量／大小的状态时，FilePicker 使用 `showFilename: false`。未持有状态的使用方保留组件默认文件提示。
- 移动端为常驻浮动操作区保留底部空间与滚动避让；沿用原笔记入口及品牌样式。首页仅顶部提供常驻全站搜索，侧栏浏览分类，全部工具目录提供独立搜索。

## 可选参数呈现（2026-11-09）

“显示高级参数”（`showAdvancedParameters`）与“显示参数预设”（`showParameterPresets`）在设置中独立开启，默认均为 false。`Disclosure({preference:'advancedParameters' | 'parameterPresets'})` 显式标注可选区，公共 preferences 样式按根偏好隐藏整个入口，不留空行，也不覆盖控制器自己的 hidden 状态。开启后仍使用原 Disclosure 展开；关闭只影响呈现，不清空参数、草稿或已保存预设。密钥、IV、GCM Tag、操作方向和常用参数不能因为“进阶”分组而一概隐藏。

现有进阶区包括 Base／Magic／AES 附加参数、PGP 可选密码、FFmpeg 命令、二维码码字诊断、条码附加参数、StegOnline 嵌入、折纸物理设置、SpectroTrace 声音参数和 Qalculate 附加内核设置。高级模式、算法和原参数协议保持；必要的错误与限制不受显示偏好影响。Qalculate 附加内核设置为逐行设置文本，不是 JSON。

`Field({labelVisibility:'screen-reader'})` 和 `setFieldLabelVisibility(field, visibility)` 用于已有卡片标题准确表达同一输入、需要避免重复视觉标签的场景，保留真实标签与关联。临时移动共享输入时记录原 labelVisibility，并在离开时恢复。不能拿它隐藏不同语义的必要字段说明。

参考：IT-Tools `d505845f918e946ec300af7b36efc107e2f66e9e`，`src/stores/style.store.ts:5–12`（持久化界面偏好）、`src/tools/base64-string-converter/base64-string-converter.vue:32–50`（成对文本编辑尺寸）；Animate UI `c28163655493f98bff9dc0362301a6242f74a1fd`，`apps/v2/components/ui/collapsible.tsx:7–32`（原可折叠内容与触发器分工）；CyberChef `11b86fecdb5d8f6244cf931e1f87cec887ec1f1f` 的 `src/core/operations/AESDecrypt.mjs:43,102,108`、`AESEncrypt.mjs:92,98`，并核对本站固定 catalogue 实际名称。只参考结构／职责，没有复制算法或升级运行依赖。

回归：`scripts/browser-conversion-options.mjs` 直接测量编辑器和真实结果区域的 top 与最小高度，覆盖默认／开启、持久化、值保留、预设应用，以及相关桌面、窄屏和大字号；不能仅凭外层 Card 对齐宣称编辑器对齐。
