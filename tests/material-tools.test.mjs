import test from 'node:test';
import assert from 'node:assert/strict';
import { folderPlan } from '../public/file-workbench/folder.js';
const items = [
  { path: 'a/first.png', hash: 'a' },
  { path: 'b/identical.png', hash: 'a' },
  { path: 'b/x.png', hash: 'b' },
];
test('按内容去重保留相对路径、原文件名以及每个副本的去向', () => {
  const rows = folderPlan(items, '线索-{n}{ext}', true, 9);
  assert.deepEqual(
    rows.map((r) => [r.from, r.to, r.duplicate]),
    [
      ['a/first.png', 'a/线索-009.png', false],
      ['b/identical.png', 'a/线索-009.png', true],
      ['b/x.png', 'b/线索-011.png', false],
    ],
  );
  assert.equal(folderPlan(items, '{name}{ext}', false).filter((r) => !r.duplicate).length, 3);
});
test('预览阶段拒绝冲突目标、越界路径与不可用文件名', () => {
  for (const template of ['../{name}', 'CON', '{bogus}', 'same.png'])
    assert.throws(() => folderPlan(items, template, false));
  assert.throws(() => folderPlan(items, '{name}', false, -1));
});
test('文件夹改名逐个递增序号，跨过安全整数上限也不重复', () => {
  assert.deepEqual(
    folderPlan(items, '{n}{ext}', false, Number.MAX_SAFE_INTEGER).map((r) => r.to),
    ['a/9007199254740991.png', 'b/9007199254740992.png', 'b/9007199254740993.png'],
  );
});
test('模板校验不重新解释原文件名和扩展名中的大括号', () => {
  const names = ['{草稿}.txt', '数据{2026}.csv', '{n}.{name}', '子目录/单个{.txt'];
  const files = names.map((path, hash) => ({ path, hash }));
  assert.deepEqual(
    folderPlan(files, '{name}{ext}', true).map((row) => row.to),
    names,
  );
  for (const template of ['{bogus}', '{name}}', '{{name}', '{n}{'])
    assert.throws(() => folderPlan(files, template, true), /占位符/);
});
test('改名后文件和目录不能重名，忽略大小写与 Unicode 组合形式且与输入顺序无关', () => {
  for (const [file, child] of [
    ['root.txt', 'root/leaf.txt'],
    ['a/blue.txt', 'a/BLUE/inside/leaf.txt'],
    ['é.txt', 'e\u0301/x.txt'],
  ]) {
    const files = [
      { path: file, hash: 'a' },
      { path: child, hash: 'b' },
    ];
    assert.throws(() => folderPlan(files, '{name}', true), /文件与目录路径冲突/);
    assert.throws(() => folderPlan(files.reverse(), '{name}', true), /文件与目录路径冲突/);
    assert.equal(folderPlan(files, '{name}{ext}', true).length, 2);
    files[1].hash = 'b';
    assert.equal(folderPlan(files, '{name}', true)[1].duplicate, true);
  }
});
