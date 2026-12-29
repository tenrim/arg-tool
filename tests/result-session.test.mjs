import assert from 'node:assert/strict';
import test from 'node:test';
import { createResultSession } from '../public/result-session.js';
import {
  createInputSession,
  normalizeInputSource,
  sameInput,
} from '../public/capabilities/input-session.js';

function workspace() {
  const view = { busy: false, visible: true, result: null, message: '' };
  const session = createResultSession({
    visible: () => view.visible,
    setBusy: (busy) => (view.busy = busy),
    reset(message) {
      view.result = null;
      view.message = message;
    },
    onError: (error) => (view.message = error.message),
  });
  return { session, view };
}

test('换输入同步停止运行并废弃保存，旧成功和旧失败都不能干扰新任务', async () => {
  const { session, view } = workspace();
  const first = Promise.withResolvers(),
    next = Promise.withResolvers();
  let old;
  const running = session.run(async (job) => {
    old = job;
    view.result = '尚未完成';
    await first.promise;
  });
  const save = session.action();
  session.invalidate('已停止');
  assert.equal(old.signal.aborted, true);
  assert.equal(old.isRunning(), false);
  assert.equal(old.isCurrent(), false);
  assert.equal(save(), false);
  assert.equal(view.result, null);
  assert.equal(view.busy, false);
  assert.equal(view.message, '已停止');
  const latest = session.run(async () => {
    view.message = '新进度';
    await next.promise;
    view.result = '新结果';
  });
  first.reject(Error('迟到的失败'));
  await running;
  assert.equal(view.busy, true);
  assert.equal(view.message, '新进度');
  assert.equal(old.isCurrent(), false);
  next.resolve();
  await latest;
  assert.equal(view.busy, false);
  assert.equal(view.result, '新结果');
});

test('离页终止未完成工作，保留完整结果但永久撤销旧点击，切换实际任务清空', async () => {
  const { session, view } = workspace();
  let pending, completed;
  const gate = Promise.withResolvers();
  const work = session.run(async (job) => {
    pending = job;
    await gate.promise;
    if (job.isCurrent()) view.result = '迟到';
  });
  view.visible = false;
  session.leave('panel-leave');
  assert.equal(pending.signal.aborted, true);
  assert.equal(view.busy, false);
  await session.run(() => assert.fail('隐藏的面板不能执行'));
  view.visible = true;
  gate.resolve();
  await work;
  assert.equal(view.result, null);
  await session.run((job) => {
    completed = job;
    view.result = '完成';
  });
  assert.equal(completed.isRunning(), false);
  assert.equal(completed.isCurrent(), true);
  const oldClick = session.action();
  assert.equal(oldClick(), true);
  session.leave('panel-leave');
  view.visible = false;
  assert.equal(completed.isCurrent(), false);
  view.visible = true;
  assert.equal(oldClick(), false);
  assert.equal(completed.isCurrent(), true, '保留结果的预览控件返回后可继续使用');
  assert.equal(view.result, '完成');
  const newClick = session.action();
  assert.equal(newClick(), true);
  session.leave('task-change');
  assert.equal(newClick(), false);
  assert.equal(completed.isCurrent(), false);
  assert.equal(view.result, null);
});

test('中止监听器同步重入时，后发执行不被前一轮覆盖或误停', async () => {
  const { session, view } = workspace();
  let reentered;
  const gate = Promise.withResolvers();
  const original = session.run(({ signal }) => {
    signal.addEventListener('abort', () => {
      reentered = session.run(async () => {
        await gate.promise;
        view.result = '最新执行';
      });
    });
    return gate.promise;
  });
  let outdated = false;
  await session.run(() => (outdated = true));
  assert.equal(outdated, false);
  assert.equal(view.busy, true);
  gate.resolve();
  await Promise.all([original, reentered]);
  assert.equal(view.result, '最新执行');
  assert.equal(view.busy, false);
});

test('渲染半途出错也清掉已发布内容，拒绝值可读，重试及卸载安全', async () => {
  const { session, view } = workspace();
  for (const rejection of [Error('无法显示'), '显示失败', null]) {
    let preview;
    await session.run(() => {
      view.result = '不完整';
      preview = session.action();
      throw rejection;
    });
    assert.equal(view.result, null);
    assert.equal(view.busy, false);
    assert.equal(preview(), false);
    assert.equal(view.message, rejection?.message ?? String(rejection));
  }
  await session.run(() => (view.result = '已恢复'));
  assert.equal(view.result, '已恢复');
  const click = session.action();
  session.dispose();
  session.dispose();
  assert.equal(click(), false);
  assert.equal(view.result, null);
  await session.run(() => assert.fail('不能在卸载后运行'));
});

const entry = (taskId) => ({ id: 'topic:character-codes', taskId, type: 'transform' });
const fileTool = { type: 'transform', id: 'native:base2048', group: 'special-encoding' };

test('连续多个拒收方及跨面板回放不能把历史草稿或空白写回共享输入', () => {
  const inputs = createInputSession(),
    file = new File([Uint8Array.of(0, 255, 193)], 'data.bin'),
    original = { kind: 'file', source: 'file', file },
    incoming = { getInputModel: () => original },
    first = entry('native:ascii'),
    second = entry('native:utf8');
  const a = { getInput: () => '旧文本 A', adoptInput: () => false };
  let text = '旧文本 B';
  const b = { getInput: () => text, adoptInput: () => false };
  assert.ok(inputs.capture(fileTool, incoming));
  assert.equal(inputs.adopt(first, a), false);
  assert.equal(inputs.adopt(second, b), false);
  assert.equal(inputs.capture(first, a), false);
  assert.equal(inputs.capture(second, b), false);
  assert.equal(inputs.capture(first, { getInput: () => '' }), false);
  assert.equal(inputs.peek(fileTool).file, file);
  assert.equal(inputs.adopt(fileTool, incoming), true);
  text = '新线索';
  assert.ok(inputs.capture(second, b));
  assert.equal(inputs.capture(first, a), false);
  assert.equal(inputs.peek(fileTool).text, text);
  text = '';
  assert.ok(inputs.capture(second, b));
  assert.equal(inputs.peek(fileTool).text, '');
  inputs.clear();
  assert.equal(inputs.peek(fileTool), null);
});

test('相同原始输入跨工具返回时不重写，不同来源、文件实例和字节须区分', () => {
  const inputs = createInputSession(),
    other = { ...fileTool, id: 'native:base128' },
    bytes = Uint8Array.of(7, 0, 255, 13, 10, 5).subarray(1, 5),
    source = { kind: 'bytes', source: 'result', bytes },
    a = { getInputModel: () => source, adoptInput: () => assert.fail('不得重写相同输入') };
  let adopted;
  const b = {
    getInputModel: () => adopted,
    adoptInput(value) {
      adopted = value;
      return true;
    },
  };
  inputs.capture(fileTool, a);
  assert.ok(inputs.adopt(other, b));
  assert.notEqual(adopted.bytes, bytes);
  assert.deepEqual(adopted.bytes, bytes);
  inputs.capture(other, b);
  assert.ok(inputs.adopt(fileTool, a));
  adopted.bytes[0] = 1;
  inputs.peek(other).bytes[0] = 2;
  assert.equal(inputs.peek(fileTool).bytes[0], 0);
  assert.equal(sameInput(source, adopted), false);
  assert.equal(
    sameInput(normalizeInputSource('41'), { kind: 'text', source: 'hex', text: '41' }),
    false,
  );
  assert.equal(sameInput(normalizeInputSource('A\r\nB'), normalizeInputSource('A\nB')), false);
  const makeFile = () => ({ kind: 'file', source: 'file', file: new File(['A'], 'a') });
  assert.equal(sameInput(makeFile(), makeFile()), false);
});
