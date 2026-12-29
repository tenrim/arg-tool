import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compareSets,
  readSet,
  transformFile,
  validateFiles,
  safePath,
} from '../public/file-workbench/model.js';
import { zipSync } from '../public/vendor/round2/fflate.js';
const bytes = (text) => new TextEncoder().encode(text);
const row = (path, text) => ({ path, bytes: bytes(text) });
test('版本比较按完整字节区分修改、相同、增删和唯一改名候选', async () => {
  const rows = await compareSets(
    [row('same', 'x'), row('edit', 'ABC'), row('old', 'rename'), row('gone', 'gone')],
    [row('same', 'x'), row('edit', 'ADC'), row('new', 'rename'), row('add', 'add')],
  );
  assert.deepEqual(
    rows.map((r) => r.kind),
    ['相同', '修改', '疑似改名', '删除', '新增'],
  );
  assert.equal(rows[1].differences, 1);
  assert.equal(rows[1].firstOffset, 1);
  assert.equal(rows[2].after, 'new');
});
test('重复内容不猜测改名；长度差计入字节数', async () => {
  const rows = await compareSets(
    [row('a', 'a'), row('c', 'aaa')],
    [row('b', 'a'), row('d', 'a'), row('c', 'a')],
  );
  assert.equal(rows[0].differences, 2);
  assert.ok(!rows.some((r) => r.kind === '疑似改名'));
});
test('不同名的单文件可直接比较完整字节，按路径匹配仍保留增删和改名', async () => {
  const left = row('a.pdf', '1234'),
    right = row('b.pdf', '17345');
  for (const [a, b] of [
    [left, right],
    [right, left],
  ]) {
    const [pair] = await compareSets([a], [b], undefined, true);
    assert.equal(pair.before, a.path);
    assert.equal(pair.after, b.path);
    assert.equal(pair.kind, '修改');
    assert.equal(pair.firstOffset, 1);
    assert.equal(pair.differences, 2);
    assert.deepEqual(
      (await compareSets([a], [b])).map((item) => item.kind),
      ['删除', '新增'],
    );
  }
  const same = row('copy.pdf', '1234');
  assert.equal((await compareSets([left], [same], undefined, true))[0].kind, '相同');
  assert.equal((await compareSets([left], [same]))[0].kind, '疑似改名');
  await assert.rejects(compareSets([left, right], [same], undefined, true), /各选一个/);
});
test('版本报告的 UTF-8 预览不会在代理对中间截断', async () => {
  for (const length of [8190, 8191]) {
    const prefix = 'a'.repeat(length);
    const [change] = await compareSets([row('a', prefix + '𠮷!')], [row('a', prefix + '😀!')]);
    for (const [preview, character] of [
      [change.oldPreview, '𠮷'],
      [change.newPreview, '😀'],
    ]) {
      assert.equal(preview.text, prefix + (length === 8190 ? character : ''));
      assert.equal(preview.truncated, true);
      assert.equal(preview.text.isWellFormed(), true);
    }
  }
});
test('ZIP 保留完整目录、拒绝重复路径、损坏和越界输入', async () => {
  const zip = zipSync({ 'a/x.txt': bytes('one'), 'b/x.txt': bytes('two') });
  const result = await readSet([{ name: 'files.zip', bytes: zip }], true);
  assert.deepEqual(
    result.map((r) => r.path),
    ['a/x.txt', 'b/x.txt'],
  );
  for (const name of ['../a', '/a', 'a//b', 'C:/a']) assert.throws(() => safePath(name));
  assert.throws(() => validateFiles([row('a', '1'), row('a', '2')]));
  assert.throws(() => validateFiles([{ name: 'a', size: 33 * 1024 * 1024 }]));
  await assert.rejects(readSet([{ name: 'bad.zip', bytes: bytes('not zip') }], true));
});
test('已选的空 ZIP 可比较完整增删，未选文件仍拒绝运行', async () => {
  const one = [row('folder/a.txt', '')];
  for (const entries of [{}, { 'folder/': bytes('') }]) {
    const empty = await readSet([{ name: 'empty.zip', bytes: zipSync(entries) }], true);
    assert.deepEqual(empty, []);
    assert.deepEqual(await compareSets(empty, empty), []);
    assert.equal((await compareSets(empty, one))[0].kind, '新增');
    assert.equal((await compareSets(one, empty))[0].kind, '删除');
    await assert.rejects(compareSets(empty, one, undefined, true), /各选一个/);
  }
  assert.throws(() => validateFiles([]), /请选择/);
  await assert.rejects(readSet([], true), /请选择/);
  await assert.rejects(readSet([], false), /请选择/);
});
test('批量转换保留二进制、严格 Base64 与 UTF-8，换行保留 BOM', async () => {
  const input = new Uint8Array([0, 255, 1, 2, 3]);
  const encoded = await transformFile(input, 'base64-encode');
  assert.deepEqual((await transformFile(encoded.bytes, 'base64-decode')).bytes, input);
  for (const input of ['!!!', 'Zg', 'Zh==', 'Zm9=', 'Z=g=', 'QQ==QUJD', 'A===', '====', 'A\fBC'])
    await assert.rejects(transformFile(bytes(input), 'base64-decode'));
  await assert.rejects(transformFile(new Uint8Array([255]), 'text-lf'));
  assert.deepEqual(
    (await transformFile(bytes('\ufeffA\r\nB\rC'), 'text-lf')).bytes,
    bytes('\ufeffA\nB\nC'),
  );
  assert.equal(
    new TextDecoder().decode((await transformFile(bytes('abc'), 'sha256')).bytes).trim(),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  );
});
test('批量 Base64 能还原多兆字节的自身输出，同时严格校验末尾填充位', async () => {
  const input = new Uint8Array(2048 * 1024 * 3 + 54);
  for (let i = 0; i < input.length; i++) input[i] = i & 255;
  const encoded = await transformFile(input, 'base64-encode');
  assert.equal(encoded.bytes.length, 8388680);
  assert.equal(Buffer.from(encoded.bytes).toString('ascii'), Buffer.from(input).toString('base64'));
  assert.deepEqual((await transformFile(encoded.bytes, 'base64-decode')).bytes, input);
  for (const tail of ['Zg==', 'Zm8=', 'Zm9v']) {
    const text = 'QUJD \r\n\t' + tail;
    assert.deepEqual(
      (await transformFile(bytes(text), 'base64-decode')).bytes,
      new Uint8Array(Buffer.from(text, 'base64')),
    );
  }
});
