import { section, node, action, input, field, download, archive } from '../material-tools/panel.js';
import { validateFiles, validateArchivePaths, sha256, safePath } from './model.js';
export function folderPlan(items, template, dedupe, start = 1) {
  if (!Number.isSafeInteger(start) || start < 0) throw Error('起始序号需为非负整数。');
  const tokens = /\{(name|ext|n)\}/g;
  if (/[{}]/.test(template.replace(tokens, '')))
    throw Error('文件名模板仅支持 {name}、{ext} 和 {n} 占位符。');
  const seen = new Map(),
    plan = [];
  for (const [i, item] of items.entries()) {
    const path = safePath(item.path),
      slash = path.lastIndexOf('/'),
      dir = path.slice(0, slash + 1),
      base = path.slice(slash + 1),
      dot = base.lastIndexOf('.');
    const ext = dot > 0 ? base.slice(dot) : '',
      stem = ext ? base.slice(0, dot) : base;
    if (dedupe && seen.has(item.hash)) {
      plan.push({ from: path, to: seen.get(item.hash), duplicate: true, sha256: item.hash });
      continue;
    }
    // A valid starting number can cross the safe integer limit mid-batch.
    const n = String(BigInt(start) + BigInt(i)).padStart(3, '0');
    const name = template.replace(tokens, (_, token) => ({ name: stem, ext, n })[token]);
    if (
      !name ||
      /[<>:"/\\|?*\x00-\x1f]/.test(name) ||
      /[ .]$/.test(name) ||
      /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)
    )
      throw Error('模板生成了无效文件名：' + name);
    const to = safePath(dir + name);
    seen.set(item.hash, to);
    plan.push({ from: path, to, duplicate: false, sha256: item.hash });
  }
  validateArchivePaths(plan.filter((row) => !row.duplicate).map((row) => row.to));
  return plan;
}
export function folderTools(getFiles) {
  const template = input('text', '{name}{ext}'),
    start = input('number', 1, { min: 0 }),
    dedupe = input('checkbox');
  dedupe.checked = true;
  const s = section('文件夹去重与批量改名', '预览文件清单', async (ctx) => {
    const files = [...getFiles()].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    validateFiles(files);
    const rows = [];
    for (const f of files) {
      ctx.check();
      rows.push({ ...f, hash: await sha256(await f.file.arrayBuffer()) });
    }
    const plan = folderPlan(rows, template.value, dedupe.checked, start.valueAsNumber);
    ctx.check();
    const entries = plan.flatMap((row, i) =>
      row.duplicate ? [] : [['文件/' + row.to, rows[i].file]],
    );
    entries.push(['映射.json', new TextEncoder().encode(JSON.stringify(plan, null, 2))]);
    const zip = await archive(entries);
    ctx.check();
    ctx.out.append(
      node(
        'pre',
        plan
          .map((x) => x.from + ' → ' + x.to + (x.duplicate ? '（内容重复，合并至此目标路径）' : ''))
          .join('\n'),
      ),
      action('下载处理后文件夹 ZIP', () => download(zip, '文件夹整理.zip')),
    );
  });
  s.controls.append(
    field('文件名模板 · {name} 原名，{ext} 扩展名，{n} 序号', template),
    field('起始序号', start),
    field('合并内容相同的文件', dedupe),
  );
  return s;
}
