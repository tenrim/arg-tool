# 接入一个原生工具

下面以“码点计数”为例。它在浏览器里计算文字的 Unicode 码点数，输入 `A🌙` 得到 `2`。示例只写在本文。练习时用隔离副本，正式接入时换成真实功能、来源和用例。

动手前按[参考编码](REFERENCE_CODING.md)找同类工具的控制器和上游实现。如果新任务已经属于某个业务目录，例如 `public/practical/catalog.js`，沿用那个目录和挂载流程。[原生目录](../public/capabilities/native-catalog.js)已汇总它们，同一任务只登记一次。

## 1. 登记入口

先记录目标组已有的可见成员。下面的 PowerShell 在项目根目录运行，后面会在同一个终端比较改动前后的 ID。

```powershell
function Get-CharacterTaskIds {
  @'
import { readFileSync } from 'node:fs';
import { createRegistry } from './public/capabilities/registry.js';
const data = JSON.parse(readFileSync('public/vendor/cyberchef/catalogue.json', 'utf8'));
const group = createRegistry(data).groups.find((item) => item.id === 'characters');
for (const id of group.entryIds) console.log(id);
'@ | node --input-type=module
  if ($LASTEXITCODE) { throw '读取分组失败' }
}
$before = Get-CharacterTaskIds
```

普通独立工具放在 `public/capabilities/native/` 下对应大类的数组里。这里给 `codec.js` 的 `CODEC_TOOLS` 增加一项。分组 ID 取自 [navigation.js](../public/navigation.js)。

```js
{ id: 'point-count', title: '码点计数', group: 'characters', aliases: ['码点个数'] },
```

这样已有独立页面路由 `#point-count` 和能力 ID `native:point-count`。目录、搜索、分组计数、收藏目标都从登记推导，无须再给导航写一行标题。登记只提供打开目标，页面和计算由下一步实现。

共用页面时，像现有的 `polybius` 一样在该条声明中写明实际目标。下例已存在，不要再次添加。

```js
open: {
  route: 'tapcode',
  controls: [{ selector: '#tapcode-mode', value: 'polybius', event: 'change' }],
},
```

复用原面板、输入和控制器，事件要与原表单一致。属于同一专题或一对真实方向时按[能力架构](CAPABILITY_ARCHITECTURE.md)保留成员身份、原操作和参数草稿。专题关系本身不能证明两项操作互逆。

## 2. 组装页面，接上已有会话

新建 `public/point-count.js`。界面只用[公共组件入口](../public/ui/index.js)。先把面板放到页面，再绑定[转换会话](../public/conversion-session.js)，让记录按钮取得真实的所属面板。

```js
import { toolPages } from './navigation.js';
import { ToolPanel, ToolHeader, ConversionWorkbench } from './ui/index.js';
import { createConversionSession } from './conversion-session.js';
import { copy, download } from './round1/common.js';

export function mountPointCount(main) {
  const id = 'point-count';
  const { title } = toolPages.find((page) => page.route === id);
  const view = ConversionWorkbench({ id, inputLabel: '文字', resultLabel: '码点数' });
  view.run.textContent = '计数';
  main.append(
    ToolPanel({
      id: 'panel-' + id,
      className: 'panel',
      hidden: true,
      header: ToolHeader({ className: 'page-heading', title }),
      body: view.root,
    }),
  );
  createConversionSession(view, {
    id: id + '-result',
    runningText: '正在计数…',
    successText: '计数完成',
    execute: (text) => ({ output: String([...text].length) }),
    copy,
    save: ({ output }) => download(output, '码点数.txt'),
  });
}
```

在 `public/app.js` 的导入区加入第一行，第二行放在 `await mountStep(initBasics)` 之后、统一装配来源和页头之前。共享页头会补上收藏、使用说明和科普入口。

```js
import { mountPointCount } from './point-count.js';
await mountStep(mountPointCount, $('main'));
```

- `ConversionWorkbench` 提供输入、结果和操作按钮。`createConversionSession` 绑定运行、停止、复制、下载、“作为输入”和笔记／图稿记录。参数控件放入 `settings`，通过 `options()` 读取。输入或参数变更立即作废旧结果。控制器采纳原文本时调用会话的 `adopt`，不要从预览反推原始字节。
- 示例计算同步完成。耗时工作参考 [basics/session.js](../public/basics/session.js) 的 `execute(text, config, { signal, isRunning, onProgress })`。用 `signal` 真正终止线程或请求，清掉超时和资源，在异步回调写入前检查 `isRunning()`。切换任务要作废结果，离开页面要撤销未完成工作和本次保存请求。相同输入的已完成转换结果仅在本次会话保留。
- 非文本页面按原有模型选择 [bindResultSession 或 resultRecording](../public/result-recording.js)。提供完整结果，按需序列化文件，共用原笔记事务。无结果的页面无需人为生成截图。跨目录引用按[模块边界](MODULE_BOUNDARIES.md)检查是否需要登记实际依赖及验证依据。

## 3. 写使用说明、来源和科普

在 `public/tool-help.js` 的 `guides` 对象中按**面板 ID**增加用法。共用面板的成员补充同一份说明。

```js
'point-count': {
  steps: ['在文字框中输入要统计的内容，空格和换行也会参与计数。', '点击“计数”，在右侧或下方查看码点数。'],
  tip: '组合文字和部分表情可能包含多个码点。',
},
```

在 `public/project-source-contracts.js` 生成 `TASK_PROJECT_SOURCES` 的 `Object.fromEntries` 数组中加 `entry('point-count', 'point-count', []),`。两个 ID 分别表示任务和面板。这个例子是本站代码，没有第三方依赖。若实际使用第三方库或资料，登记真实网址、用途、精确许可与通知，核对 [project-sources.js](../public/project-sources.js) 和 [project-licenses.js](../public/project-licenses.js)，打开对应成员确认页末来源。

按[科普编写手册](../content/knowledge/README.md)写 `content/knowledge/point-count.md`，可参考[字符码转换稿](../content/knowledge/characters/charcode.md)。写明 `capabilityId: native:point-count`、`topicGroup: characters`、标题、摘要和别名。完整稿默认启用，须满足[科普章节测试](../tests/knowledge-chapters.test.mjs)。

- 正文从“介绍”开始，至少 5 节，每节都有解释和来源。至少 2 条文献，古典密码组至少 5 条。逐一核实原始资料，每条文献都要在正文引用。
- 至少 3 个可复核的示例，分别写输入、结果和解释。本例可以比较 `A🌙` 的两个码点、单个预组字符 `é` 的一个码点，以及 `e` 加组合重音 U+0301 的两个码点。文末“常见误区”至少 3 条，另计于正文 5 节之外。
- 各节标题简明，不写问句，避开“是什么”“怎样”“怎么”“为什么”“你会”“本站实现”，也不用“参数”或“参数与设置”作标题。标题、正文、示例各字段和误区都应能搜到对应文章。

生成并核对目录后，比较成员。生成的正文模块和轻量目录由脚本维护。

```powershell
npm run build:knowledge
npm run audit:knowledge
$after = Get-CharacterTaskIds
Compare-Object $before $after
```

这个独立示例应只出现一行 `native:point-count`，方向为 `=>`。确认原有 ID 全部保留，才在[分组数量测试](../tests/capabilities.test.mjs)的 `expected.codec` 中将 `['characters', 12]` 更新为 `['characters', 13]`。这是示例副本的前后数值。正式改动按实际成员差异更新相应组，合入已有专题时可见入口数可能不变。保留固定期望、分组顺序和代表工具断言。

## 4. 登记检查并实际操作

给新文件在 [test-map.mjs](../scripts/test-map.mjs) 的 `rules` 中加具体归属，例如 `[/^public\/point-count\.js$/, ['tool-mounts']],`。另给实际计算写输出与边界用例。新建独立浏览器脚本时还要在 `browserSuites` 登记，单测放在 `tests/*.test.mjs`。需要辅助定位时，可按[测试规范](TESTING_POLICY.md)用 `npm run test:plan -- --files ...` 列出本轮全部路径，检查每条理由。

浏览器环境见[开发指导](DEVELOPMENT_GUIDE.md)。在项目根目录用 PowerShell 执行以下相关检查。最后一条带示例 ID 的命令只在装好示例的副本执行。省略 ID 可检查现有全部挂载及代表性打开流程。

```powershell
node --test tests/capabilities.test.mjs
node --test tests/knowledge-chapters.test.mjs
npm run audit:ui
$env:NODE_PATH = (Resolve-Path test-tools/node_modules).Path
node scripts/browser-tool-mounts.mjs native:point-count
```

| 看到的提示 | 优先核对 |
| --- | --- |
| `原生工具分组未登记` 或 `原生工具打开路径未登记` | `group`、共用的 `open.route` 和实际页面所有者 |
| `可见功能缺少独立科普` | 稿件的功能 ID、分组和生成目录 |
| `ui-help` | `guides` 的面板 ID 和非空步骤 |
| `tool-mount` | 报错指向的 `panel-…` 是否遗漏或重复挂载，页头、说明按钮、目标控件是否在对应面板内 |
| `Unmapped changes` | 每个新文件在测试映射中的行为所有者 |

最后从搜索词“码点个数”进入，用 `A🌙`、空文本和组合文字核对结果，修改输入后确认复制、保存和旧笔记请求失效。检查刷新、返回、说明展开、科普往返和手机操作。耗时任务另测停止、离页、失败后重试。自动挂载检查只能验证结构和选定入口，算法、文献、来源、权限及真实操作仍需单独验收。
