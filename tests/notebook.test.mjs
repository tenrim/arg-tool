import test from 'node:test';
import { notebookViews, notebookViewForRoute, toolPages } from '../public/navigation.js';
import assert from 'node:assert/strict';
import {
  newNote,
  appendResult,
  fenced,
  exportBackup,
  parseBackup,
  portableMarkdown,
  importMarkdown,
  validateNote,
  noteSummary,
  backupGroups,
  MAX_ASSET,
  MAX_TEXT,
} from '../public/notebook/model.js';
import { createNotebookStore } from '../public/notebook/store.js';
import { createNotebookSession } from '../public/notebook/session.js';
import { snapshot } from '../public/handoff/model.js';
import { mapAttachmentURLs } from '../public/notebook/references.js';

// Gate one operation explicitly. No timer or assumed IndexedDB latency decides
// which edit occurs before the transaction resolves.
function pauseOperation(store, method) {
  const entered = Promise.withResolvers(),
    release = Promise.withResolvers();
  const operation = store[method];
  store[method] = async (...args) => {
    store[method] = operation;
    entered.resolve();
    await release.promise;
    return operation(...args);
  };
  return { entered: entered.promise, resume: release.resolve, fail: release.reject };
}

async function editingSession(t) {
  const note = { ...newNote('笔记标题'), markdown: '原文', revision: 1 };
  const records = new Map([[note.id, note]]),
    commits = [],
    errors = [];
  const input = { title: note.title, markdown: note.markdown };
  const store = {
    get: (id) => structuredClone(records.get(id)),
    save: (value, options) => {
      const prior = records.get(value.id);
      if (prior) assert.equal(options.mustExist, true);
      assert.equal(value.revision, prior?.revision || 0);
      const saved = { ...value, revision: value.revision + 1 };
      records.set(value.id, structuredClone(saved));
      return saved;
    },
    remove: (value) => records.delete(value.id),
  };
  function show(value) {
    input.title = value.title;
    input.markdown = value.markdown;
  }
  const session = createNotebookSession({
    store,
    readDraft: () => input,
    onSelect: show,
    onReplace: show,
    onCommit: (value) => commits.push(value),
    onDirty() {},
    report: (error) => errors.push(error),
  });
  await session.select(note);
  t.after(() => session.destroy());
  function edit(markdown) {
    input.markdown = markdown;
    session.markDirty();
  }
  return { session, store, edit, input, id: note.id, records, commits, errors };
}

test('notebook session releases only the unchanged clean selection when a record disappears', async (t) => {
  const { session, edit, input, id, records } = await editingSession(t);
  const original = session.current();
  edit('刷新期间继续输入');
  assert.equal(session.releaseSelection(original), false);
  assert.equal(session.hasDraft(), true);
  await session.flush();
  assert.equal(records.get(id).markdown, input.markdown);
  assert.equal(
    session.releaseSelection(original),
    false,
    'a completed save supersedes the old read',
  );
  const prior = session.current();
  await session.select({ ...newNote(prior.title), revision: 1 });
  assert.equal(
    session.releaseSelection(prior),
    false,
    'same title does not identify the selection',
  );
  assert.equal(session.releaseSelection(session.current()), true);
  assert.equal(session.current(), null);
  assert.equal(session.capture(), null);
  assert.equal(session.hasDraft(), false);
});

test('notebook session drains later edits under the committed lock and retries failed writes', async (t) => {
  const { session, store, edit, id, records, commits } = await editingSession(t);
  const writing = pauseOperation(store, 'save');
  edit('第一次');
  const saving = session.flush();
  await writing.entered;
  edit('保存中继续写');
  writing.resume();
  await saving;
  assert.deepEqual(
    commits.map((value) => [value.revision, value.markdown]),
    [
      [2, '第一次'],
      [3, '保存中继续写'],
    ],
  );
  const failing = pauseOperation(store, 'save');
  edit('保留并重试');
  const retry = session.flush();
  await failing.entered;
  failing.fail(Error('空间不足'));
  await assert.rejects(retry, /空间不足/);
  assert.equal(session.hasDraft(), true);
  assert.equal(records.get(id).revision, 3);
  await session.flush();
  assert.equal(records.get(id).markdown, '保留并重试');
  assert.equal(session.hasDraft(), false);
});

test('notebook session rereads edits made during lookup before applying one external update', async (t) => {
  const { session, store, edit, id, input, records } = await editingSession(t);
  const reading = pauseOperation(store, 'get');
  let mutations = 0;
  const save = session.update(id, (note) => {
    mutations++;
    return { ...note, markdown: note.markdown + ' + 原始结果' };
  });
  await reading.entered;
  input.title = '保留用户自定标题';
  edit('读取中继续写');
  reading.resume();
  await save;
  assert.equal(mutations, 1);
  assert.equal(records.get(id).revision, 3);
  assert.equal(records.get(id).title, '保留用户自定标题');
  assert.equal(input.markdown, '读取中继续写 + 原始结果');
});

for (const operation of ['save', 'remove']) {
  test('notebook session keeps a copyable draft when editing during ' + operation, async (t) => {
    const { session, store, edit, id, input, records, errors } = await editingSession(t);
    const pending = pauseOperation(store, operation);
    const work =
      operation === 'remove'
        ? session.remove(id)
        : session.update(id, (note) => ({ ...note, markdown: '外部写入' }));
    await pending.entered;
    edit('迟到的输入');
    pending.resume();
    await work;
    assert.equal(input.markdown, '迟到的输入');
    assert.equal(session.hasDraft(), true);
    assert.equal(errors[0]?.name, 'NoteConflictError');
    assert.equal(await session.saveCopy(), true);
    assert.notEqual(session.current().id, id);
    assert.equal(records.get(session.current().id).markdown, '迟到的输入');
    assert.equal(records.get(id)?.markdown, operation === 'remove' ? undefined : '外部写入');
  });
}

test('notebook session drains accepted input without reading the detached editor or updating its UI', async (t) => {
  const { session, store, edit, id, input, records, commits } = await editingSession(t);
  const writing = pauseOperation(store, 'save');
  edit('先写');
  const saving = session.flush();
  await writing.entered;
  edit('卸载前最后一笔');
  const finishing = session.destroy();
  input.markdown = '';
  writing.resume();
  await Promise.all([saving, finishing]);
  assert.equal(records.get(id).markdown, '卸载前最后一笔');
  assert.deepEqual(commits, []);
});

test('large valid clue text cannot overflow the call stack when fenced or captured', () => {
  const text = 'a`'.repeat(150000) + '\n````';
  assert.equal(fenced(text), '`````text\n' + text + '\n`````');
  const note = appendResult(newNote(), snapshot({ text }));
  assert(note.markdown.includes(text));
  assert.equal(new TextDecoder().decode(note.assets[0].bytes), text);
});
test('attachment mapping uses exact destinations and preserves literal code, unknown IDs and prefix IDs', () => {
  const note = newNote('附件');
  note.assets = [
    { id: 'a', name: 'A', mime: 'text/plain', bytes: new Uint8Array([65]) },
    { id: 'ab', name: 'B', mime: 'text/plain', bytes: new Uint8Array([66]) },
  ];
  const literal =
    'notebook-asset:a\n`[code](notebook-asset:a)`\n``[multiline]\n(notebook-asset:ab)``\n\n```text\n[x](notebook-asset:a)\n```\n\n    [indented](notebook-asset:a)\n\n> ~~~\n> [quote](notebook-asset:a)\n> ~~~\n';
  note.markdown =
    literal +
    '\n[B](notebook-asset:ab)\n[A](<notebook-asset:a> "title")\n[unknown](notebook-asset:abc)\n[ref]: notebook-asset:a\n';
  const expected =
    literal +
    '\n[B](data:text/plain;base64,Qg==#mist-asset-ab.B)\n[A](<data:text/plain;base64,QQ==#mist-asset-a.A> "title")\n[unknown](notebook-asset:abc)\n[ref]: data:text/plain;base64,QQ==#mist-asset-a.A\n';
  assert.equal(portableMarkdown(note), '# 附件\n\n<!-- mist-notebook -->\n\n' + expected);
  const restored = importMarkdown(portableMarkdown(note), '');
  assert.equal(restored.markdown, note.markdown);
  assert.deepEqual(restored.assets, [note.assets[1], note.assets[0]]);
  const forward = new Map([
    ['notebook-asset:a', 'blob:https://tool.test/a'],
    ['notebook-asset:ab', 'blob:https://tool.test/ab'],
  ]);
  assert.equal(
    mapAttachmentURLs(
      mapAttachmentURLs(note.markdown, forward),
      new Map(Array.from(forward, ([a, b]) => [b, a])),
    ),
    note.markdown,
  );
});
test('escaped backticks in links and filenames never hide attachments or real note links', () => {
  const note = newNote('反引号'),
    files = ['一', '二'].map((label, index) => ({
      id: 'file-' + index,
      name: label + '`号.bin',
      mime: 'application/octet-stream',
      bytes: Uint8Array.of(index, 254, 255),
    }));
  note.assets = files;
  const body =
    '[一\\`号](notebook-asset:file-0)和[二\\`号](notebook-asset:file-1)\n' +
    '`[示例](notebook-asset:file-1)\\` [外部](notebook-note:b)\n' +
    '前行的落单 `\n\n[跨段](notebook-note:b)\n\n后行的落单 `';
  assert.equal(
    mapAttachmentURLs(body, new Map([['notebook-note:b', 'notebook-note:new']])),
    body.replaceAll('notebook-note:b', 'notebook-note:new'),
  );
  for (const markdown of [body, '文件只存在附件列表里']) {
    note.markdown = markdown;
    const exported = portableMarkdown(note);
    const restored = importMarkdown(exported, '');
    assert.deepEqual(restored.assets, files);
    assert.equal(restored.markdown, markdown);
  }
});
test('an unlinked attachment does not push a valid full-size Markdown body over its limit', () => {
  const note = newNote('字节边界');
  note.markdown = 'a'.repeat(MAX_TEXT);
  note.assets = [
    { id: 'x', name: '文件[1].bin', mime: 'application/octet-stream', bytes: Uint8Array.of(0) },
  ];
  const md = portableMarkdown(validateNote(note));
  const restored = importMarkdown(md, '');
  assert.deepEqual(restored.assets, note.assets);
  assert.equal(restored.markdown, note.markdown);
  assert.throws(() => importMarkdown(md + 'a', ''), /2 MB/);
});
test('legacy MIME parameter spacing survives marked and standalone Markdown attachments', () => {
  const note = newNote('旧附件'),
    text = new TextEncoder().encode('文件内容\r\n'),
    name = '甲`乙 [一](二) #100% & 🧩.txt';
  note.markdown = '[正文文件](notebook-asset:body)\r\n\r\n`[示例](notebook-asset:other)`';
  note.assets = [
    { id: 'other', mime: 'text/plain; charset=utf-8', name, bytes: text },
    {
      id: 'body',
      name: '原始录音.webm',
      mime: 'audio/webm\t;\tcodecs=opus;  profile=demo_1.0+test',
      bytes: Uint8Array.of(0, 255, 127, 1),
    },
  ];
  const [original] = parseBackup(exportBackup([note]));
  const markdown = portableMarkdown(original);
  const restored = importMarkdown(markdown, '重新导入');
  assert.equal(restored.markdown, note.markdown);
  assert.deepEqual(restored.assets, note.assets);
  assert.equal(portableMarkdown(restored), markdown);
  const old = importMarkdown('[旧附件](data:text/plain; charset=utf-8;base64,AP8=)\r\n', '旧版');
  assert.equal(old.assets.length, 1);
  assert.equal(old.assets[0].mime, 'text/plain; charset=utf-8');
  assert.deepEqual(old.assets[0].bytes, Uint8Array.of(0, 255));
  assert.equal(old.markdown, '[旧附件](notebook-asset:' + old.assets[0].id + ')\r\n');
});
test('MIME whitespace stays confined to separators and never bypasses attachment limits', () => {
  const header = '# 附件\n\n<!-- mist-notebook -->\n\n';
  for (const mime of [
    'te xt/plain',
    'text/plain; char set=utf-8',
    'text/plain; charset=utf 8',
    'text/plain;\r\ncharset=utf-8',
    'text/plain; charset=',
    'text/plain; charset="utf-8"',
    'text/plain; %20charset=utf-8',
  ]) {
    const link = '[示例](data:' + mime + ';base64,AP8=)';
    for (const prefix of ['', header]) {
      const note = importMarkdown(prefix + link, '示例');
      assert.equal(note.markdown, link);
      assert.deepEqual(note.assets, []);
    }
  }
  for (const prefix of ['', header]) {
    assert.throws(
      () => importMarkdown(prefix + '[异常](data:text/plain; charset=utf-8;base64,A=)', '示例'),
      /编码/,
    );
    assert.throws(
      () =>
        importMarkdown(
          prefix + '[异常](data:text/plain;' + ' '.repeat(100) + 'a=b;base64,QQ==)',
          '示例',
        ),
      /附件无效/,
    );
  }
});
test('inline files, replacements and recordings round-trip without charging bytes to the body', () => {
  const n = newNote('音轨'),
    track = {
      id: 'audio',
      name: '备注 (A) [样本] 🎯.webm',
      mime: 'audio/webm;codecs=opus',
      bytes: Uint8Array.of(0, 77, 240, 129),
    },
    data = {
      id: 'large',
      name: '大文件.dat',
      mime: 'application/octet-stream',
      bytes: new Uint8Array(1700000).fill(255),
    },
    replacement = {
      id: 'new',
      name: '已替换.txt',
      mime: 'text/plain;charset=utf-8',
      bytes: new TextEncoder().encode('新文本\r\n'),
    };
  n.assets = [track, data, replacement];
  n.markdown =
    '[录音](notebook-asset:audio) 后注\n[文件](notebook-asset:large) 现场采样\n' +
    fenced('旧文本\n[示例](data:image/png;base64,QQ==)');
  const md = portableMarkdown(n);
  assert.match(md, /data:audio\/webm;codecs=opus;base64,/);
  const restored = importMarkdown(md, '');
  assert(restored.markdown.endsWith(n.markdown));
  assert.deepEqual(restored.assets, [replacement, track, data]);
  const second = importMarkdown(portableMarkdown(restored), '');
  assert.deepEqual(second.assets, restored.assets);
  assert.equal(second.markdown, restored.markdown);
  const old =
    '# 录音\n\n<!-- mist-notebook -->\n\n前[录音](data:audio/webm;codecs=opus;base64,AE3wgQ==)后';
  const legacy = importMarkdown(old, '');
  assert.deepEqual(legacy.assets[0].bytes, track.bytes);
  assert.equal(legacy.assets[0].mime, track.mime);
  assert.equal(legacy.markdown, '前[录音](notebook-asset:' + legacy.assets[0].id + ')后');
  assert.throws(
    () =>
      importMarkdown(
        md + '\n[篡改](data:audio/webm;codecs=opus;base64,QQ==#mist-asset-audio.X)',
        '',
      ),
    /重复/,
  );
});
test('portable Markdown restores its own title once and leaves external headings alone', () => {
  for (const title of ['雾档 A-7', '目录 [a]*\\#正文']) {
    let note = newNote(title);
    note.markdown = 'MIST 123\n\n# 原标题\n';
    const exported = portableMarkdown(note);
    for (let i = 0; i < 3; i++) {
      note = importMarkdown(portableMarkdown(note), '改名的文件');
      assert.equal(note.title, title);
      assert.equal(note.markdown, 'MIST 123\n\n# 原标题\n');
      assert.equal(portableMarkdown(note), exported);
    }
  }
  const legacy = '# 雾档 A\\-7\r\n\r\nMIST 123';
  assert.equal(portableMarkdown(importMarkdown(legacy, '雾档 A-7')), legacy);
  assert.equal(importMarkdown('# 别人的标题\n\n正文', '原文件').markdown, '# 别人的标题\n\n正文');
});
test('captures full raw binary and provenance without interpreting clue Markdown', () => {
  const raw = Uint8Array.from([0, 255, 128, 13, 10]),
    note = appendResult(newNote('线索'), snapshot({ bytes: raw, name: '线索.bin' }), {
      tool: '字节分析',
      route: 'file?task=native%3Afile',
      title: '<img> [线索]',
      comment: '```\n<script>',
    });
  raw[0] = 3;
  assert.deepEqual(note.assets[0].bytes, Uint8Array.from([0, 255, 128, 13, 10]));
  assert.match(note.markdown, /\[字节分析\]\(#file\?task=/);
  assert.match(note.markdown, /\\<img\\>/);
  assert.match(note.markdown, /````text\n```/);
  assert.equal(fenced('秘密\n```'), '````text\n秘密\n```\n````');
  const restored = parseBackup(exportBackup([note]));
  assert.deepEqual(restored, [note]);
  assert.match(portableMarkdown(note), /data:application\/octet-stream;base64,AP\+ADQo=/);
  assert.deepEqual(
    importMarkdown(portableMarkdown(note), '重新导入').assets[0].bytes,
    note.assets[0].bytes,
  );
  const literal = '```text\n![线索](data:image/png;base64,AP+A)\n```';
  const imported = importMarkdown(literal, '原文');
  assert.equal(imported.markdown, literal);
  assert.equal(imported.assets.length, 0);
  const big = appendResult(
    newNote(),
    snapshot({ bytes: new Uint8Array(256 * 1024).fill(255), name: 'large.bin' }),
  );
  assert.deepEqual(parseBackup(exportBackup([big]))[0].assets[0].bytes, big.assets[0].bytes);
});
test('unavailable storage rejects rather than claiming persistence', async () => {
  const store = createNotebookStore(null);
  await assert.rejects(store.list(), /无法使用/);
  await assert.rejects(store.save(newNote()), /无法使用/);
});
test('the storage capability can throw without crashing the tool shell', async () => {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  let probes = 0;
  try {
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      get() {
        probes++;
        throw new DOMException('Denied', 'SecurityError');
      },
    });
    const store = createNotebookStore();
    assert.equal(probes, 0);
    await assert.rejects(store.list(), /访问本机笔记存储/);
    await assert.rejects(store.list(), /访问本机笔记存储/);
    assert.equal(probes, 2);
  } finally {
    if (before) Object.defineProperty(globalThis, 'indexedDB', before);
    else delete globalThis.indexedDB;
  }
});
test('split backup refuses duplicate, malformed or mismatched member IDs before opening storage', () => {
  const n = newNote(),
    part = { id: 'bundle', parts: [[n.id], ['other']], index: 0 };
  assert.deepEqual(parseBackup(exportBackup([n], part)), [n]);
  for (const bad of [
    { index: 1 },
    { index: -1 },
    { id: 'x:y' },
    { parts: [[n.id], [n.id]] },
    { parts: [[n.id], []] },
    { parts: [[n.id], ['x.y']] },
  ]) {
    assert.throws(() => parseBackup(exportBackup([n], { ...part, ...bad })), /分批备份/);
  }
});
test('backup validation is all-or-nothing and rejects invalid payloads', () => {
  const n = newNote('测试');
  assert.throws(() => parseBackup('{"format":"preferences"}'));
  assert.throws(() => parseBackup(exportBackup([n, n])), /重复/);
  for (const id of [123, ['abc'], null, true]) {
    assert.throws(() => validateNote({ ...n, id }), /格式无效/);
    assert.throws(
      () =>
        validateNote({
          ...n,
          assets: [{ id, name: 'x', mime: 'text/plain', bytes: new Uint8Array() }],
        }),
      /附件无效/,
    );
  }
  assert.throws(() => validateNote({ ...n, markdown: 'x'.repeat(2 * 1024 * 1024 + 1) }), /2 MB/);
  assert.throws(
    () =>
      appendResult(n, {
        bytes: new Uint8Array(MAX_ASSET + 1),
        mime: 'application/octet-stream',
        name: 'big',
      }),
    /32 MB/,
  );
  const payload = JSON.parse(
    exportBackup([appendResult(n, snapshot({ text: '中文线索 → A-Z == !=' }))]),
  );
  payload.notes[0].assets[0].base64 = '%%%';
  assert.throws(() => parseBackup(JSON.stringify(payload)), /编码/);
});
test('notebook owns its text, mindmap and whiteboard views outside the tool catalogue', () => {
  assert.deepEqual(
    notebookViews.map((view) => view.route),
    ['notebook', 'notebook/mindmap', 'notebook/whiteboard'],
  );
  for (const kind of ['mindmap', 'whiteboard']) {
    assert.equal(notebookViewForRoute(kind).route, 'notebook/' + kind);
    assert.equal(notebookViewForRoute('notebook/' + kind).id, kind);
    assert(!toolPages.some((page) => page.route === kind));
  }
  assert.equal(notebookViewForRoute('crypto'), undefined);
});

test('note summaries omit private body and bytes, backups split conservatively and preserve trash state', () => {
  const a = newNote('完整图稿');
  a.markdown = '正文';
  a.assets = [
    {
      id: 'scene',
      name: '场景',
      mime: 'application/vnd.mist-drawing+json',
      bytes: new TextEncoder().encode('完整可编辑场景'),
    },
  ];
  const summary = noteSummary(a);
  assert.equal(summary.assetCount, 1);
  assert(!('markdown' in summary));
  assert(!('assets' in summary));
  const deleted = { ...a, deletedAt: '2026-10-18T00:00:00.000Z' };
  assert.deepEqual(parseBackup(exportBackup([deleted])), [deleted]);
  const b = { ...a, id: 'second' },
    limit = summary.backupSize + 1024;
  const groups = backupGroups([summary, noteSummary(b)], limit);
  assert.equal(groups.length, 2);
  assert.deepEqual(
    groups.flat().map((n) => n.id),
    [a.id, b.id],
  );
  assert(backupGroups([summary, noteSummary(b)])[0].length === 2);
  assert.throws(() => backupGroups([summary], 1024), /单篇/);
  assert.throws(() => validateNote({ ...a, deletedAt: 42 }), /回收站/);
});

test('complete backup beyond 128 MiB splits into independently restorable files without truncating bytes', () => {
  const originals = Array.from({ length: 3 }, (_, i) => {
    const note = newNote('大附件 ' + i),
      bytes = new Uint8Array(32 * 1024 * 1024).fill(i + 1);
    bytes[bytes.length - 1] = 255;
    note.assets = [
      { id: 'raw-' + i, name: '完整原始文件.bin', mime: 'application/octet-stream', bytes },
    ];
    return note;
  });
  const groups = backupGroups(originals.map(noteSummary));
  assert.equal(groups.length, 2);
  const restoredIds = [];
  for (const group of groups) {
    const records = group.map((s) => originals.find((n) => n.id === s.id)),
      text = exportBackup(records);
    assert(new TextEncoder().encode(text).length <= 128 * 1024 * 1024);
    const restored = parseBackup(text);
    for (let i = 0; i < records.length; i++) {
      assert.deepEqual(restored[i].assets[0].bytes, records[i].assets[0].bytes);
      assert.equal(restored[i].markdown, records[i].markdown);
      restoredIds.push(restored[i].id);
    }
  }
  assert.deepEqual(
    restoredIds,
    originals.map((n) => n.id),
  );
});
