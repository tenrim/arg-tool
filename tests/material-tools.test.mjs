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
