import test from 'node:test';
import assert from 'node:assert/strict';
import {
  newNote,
  withHistory,
  exportBackup,
  parseBackup,
  validateNote,
  importMarkdown,
  portableMarkdown,
} from '../public/notebook/model.js';
import {
  cloneNote,
  cloneImportedNotes,
  noteLinks,
  restoreNoteVersion,
  removeAsset,
  copyDrawing,
  searchableText,
  sortNotes,
} from '../public/notebook/management.js';
import {
  newDrawing,
  putDrawing,
  drawingsIn,
  validateDrawing,
  validateLibrary,
  reconcileOutline,
  validDrawingLink,
} from '../public/graphics/model.js';
import {
  markdownTree,
  exportXmind,
  importDrawingFile,
  exportOutline,
  mergeDrawing,
} from '../public/graphics/interchange.js';
test('import preserves full station names and does not split a glyph at the suffix boundary', () => {
  const base = '线'.repeat(109);
  const notes = ['🎯8号站', '🎯9号站', '1234567890'].map((s) => newNote(base + s));
  const copies = cloneImportedNotes(notes);
  assert.deepEqual(
    copies.map((n) => n.title),
    [notes[0].title + '（导入）', notes[1].title + '（导入）', notes[2].title],
  );
  const copy = cloneNote(newNote('线'.repeat(115) + '🎯'));
  assert.equal(copy.title, '线'.repeat(115) + '（副本）');
  assert(copy.title.isWellFormed());
});
test('backlinks and linked Markdown in both editors rebind destinations only, preserving raw files', () => {
  const a = newNote('甲'),
    b = newNote('乙');
  const url = 'notebook-note:' + b.id;
  const literal =
    '裸标识 ' + url + '\n' + '\x60[行内](notebook-note:code)\x60\n~~~\n[围栏](' + url + ')\n~~~';
  const related = '[目标](<' + url + '>)\n[重复](' + url + ')\n' + literal;
  assert.deepEqual(noteLinks({ markdown: related }), [b.id]);
  for (const kind of ['mindmap', 'whiteboard']) {
    const drawing = newDrawing(kind);
    const source = {
      id: 'branch',
      noteId: a.id,
      tool: '笔记本',
      route: 'notebook',
      name: '甲.md',
      mime: 'text/plain',
      base64: Buffer.from(related).toString('base64'),
    };
    drawing.sources = [source];
    if (kind === 'whiteboard') {
      drawing.scene.elements = ['branch', 'other'].map((id) => ({
        id,
        type: 'text',
        text: related,
        originalText: related,
        angle: 0,
        x: 0,
        y: 0,
        width: 140,
        height: 85,
      }));
    } else {
      drawing.scene.nodeData.children = [
        {
          id: 'branch',
          topic: '标题',
          children: [{ id: 'child', topic: '[目标](' + url + ')', note: related }],
        },
        { id: 'other', topic: related },
      ];
    }
    const [first, second] = cloneImportedNotes([putDrawing(a, drawing).note, b]);
    const doc = drawingsIn(first)[0].drawing;
    const expected =
      '[目标](<notebook-note:' +
      second.id +
      '>)\n[重复](notebook-note:' +
      second.id +
      ')\n' +
      literal;
    assert.equal(doc.sources[0].noteId, first.id);
    assert.equal(doc.sources[0].base64, source.base64);
    if (kind === 'whiteboard') {
      assert.equal(doc.scene.elements[0].originalText, expected);
      assert.equal(doc.scene.elements[0].text, expected);
      assert.equal(doc.scene.elements[1].text, related);
    } else {
      const [branch, other] = doc.scene.nodeData.children;
      assert.equal(branch.children[0].note, expected);
      assert.equal(branch.children[0].topic, '[目标](notebook-note:' + second.id + ')');
      assert.equal(other.topic, related);
    }
  }
});
test('restoring a drawing gives it a new identity even when the old counter repeats', () => {
  for (const kind of ['mindmap', 'whiteboard']) {
    const first = putDrawing(newNote('甲'), newDrawing(kind));
    const stale = putDrawing(first.note, { ...first.drawing, title: '分支甲' });
    const restored = restoreNoteVersion(stale.note, first.note);
    const current = drawingsIn(restored)[0].drawing;
    assert(current.revision > stale.drawing.revision);
    assert.notEqual(current.changeId, first.drawing.changeId);
    assert.equal(drawingsIn(first.note)[0].drawing.changeId, first.drawing.changeId);
    // A deleted drawing no longer has a current counter to increment.
    const removed = removeAsset(stale.note, stale.drawing.id);
    const revived = restoreNoteVersion(removed, first.note);
    const revivedDoc = drawingsIn(revived)[0].drawing;
    assert.equal(revivedDoc.revision, stale.drawing.revision);
    assert.throws(
      () => putDrawing(revived, stale.drawing, { expectedRevision: stale.drawing.revision }),
      /其他窗口/,
    );
    const result = putDrawing(
      revived,
      { ...revivedDoc, title: '分支乙' },
      {
        expectedRevision: revivedDoc.revision,
      },
    );
    assert.equal(drawingsIn(result.note)[0].drawing.title, '分支乙');
  }
});
test('history restores complete bytes and metadata through backup and copied IDs', () => {
  const n = {
    ...newNote('原文'),
    folder: '谜题一',
    tags: ['待核查'],
    pinned: true,
    markdown: '第一版',
    assets: [
      {
        id: 'a',
        name: '原始.bin',
        mime: 'application/octet-stream',
        bytes: new Uint8Array([0, 255]),
      },
    ],
  };
  const next = withHistory({ ...n, markdown: '第二版', assets: [] }, n, { checkpoint: true }),
    restored = parseBackup(exportBackup([next]))[0];
  assert.equal(restored.history[0].markdown, '第一版');
  assert.deepEqual(restored.history[0].assets[0].bytes, n.assets[0].bytes);
  assert.equal(restored.folder, '谜题一');
  assert.deepEqual(restored.tags, ['待核查']);
  assert.equal(restored.pinned, true);
  const copy = cloneNote(restored);
  assert.notEqual(copy.id, n.id);
  assert.equal(copy.history[0].id, copy.id);
  validateNote(copy);
});
test('history checkpoints coalesce autosaves and explicit destructive actions preserve prior content', () => {
  const n = newNote();
  n.markdown = '原文';
  let next = withHistory({ ...n, markdown: '改动' }, n);
  assert.equal(next.history.length, 1);
  next = withHistory({ ...next, markdown: '继续' }, next);
  assert.equal(next.history.length, 1);
  next = withHistory({ ...next, markdown: '' }, next, { checkpoint: true });
  assert.equal(next.history.at(-1).markdown, '继续');
  for (let i = 0; i < 25; i++)
    next = withHistory({ ...next, markdown: String(i) }, next, { checkpoint: true });
  assert.equal(next.history.length, 20);
});
test('multi-note backup import remaps cross-note and historical links without dropping bytes', () => {
  const a = newNote('甲'),
    b = newNote('乙');
  a.markdown = `[乙](notebook-note:${b.id})`;
  b.markdown = `[甲](notebook-note:${a.id})`;
  const d = newDrawing('mindmap');
  d.scene.nodeData.hyperLink = 'notebook-note:' + b.id;
  const linked = putDrawing(a, d).note;
  linked.history = [structuredClone(a)];
  const copies = cloneImportedNotes(parseBackup(exportBackup([linked, b])));
  assert(copies[0].markdown.includes(copies[1].id));
  assert(copies[1].markdown.includes(copies[0].id));
  assert(copies[0].history[0].markdown.includes(copies[1].id));
  assert.equal(
    drawingsIn(copies[0])[0].drawing.scene.nodeData.hyperLink,
    'notebook-note:' + copies[1].id,
  );
  copies.forEach((n) => validateNote(n));
});
test('copied notes and Markdown round-trips keep drawings, previews and self links together', () => {
  for (const kind of ['mindmap', 'whiteboard']) {
    const n = newNote('线索'),
      d = newDrawing(kind);
    const link = 'notebook-note:' + n.id;
    const raw = '原始线索\u200b\u00a0';
    n.markdown = '[自身](' + link + ')\n\n`[字面量](' + link + ')`';
    d.sources.push({
      id: 'linked',
      name: '笔记.md',
      mime: 'text/plain',
      tool: '笔记本',
      route: 'notebook',
      base64: Buffer.from(raw).toString('base64'),
      noteId: n.id,
    });
    if (kind === 'mindmap') d.scene.nodeData.hyperLink = link;
    else
      d.scene.elements.push({
        id: 'linked',
        type: 'text',
        text: raw,
        link,
        x: 0,
        y: 0,
        width: 10,
        height: 12,
        angle: 0,
      });
    const png = new Uint8Array([137, 80, 78, 71]);
    const original = putDrawing(n, d, { preview: png }).note;
    original.history = [structuredClone(original)];
    const check = (copy) => {
      const doc = drawingsIn(copy)[0].drawing;
      assert.notEqual(copy.id, n.id);
      assert(copy.markdown.includes('[自身](notebook-note:' + copy.id + ')'));
      assert(copy.markdown.includes('[字面量](' + link + ')'));
      assert.equal(doc.sources[0].noteId, copy.id);
      assert.equal(Buffer.from(doc.sources[0].base64, 'base64').toString(), raw);
      assert.equal(
        kind === 'mindmap' ? doc.scene.nodeData.hyperLink : doc.scene.elements[0].link,
        'notebook-note:' + copy.id,
      );
      assert.deepEqual(copy.assets.find((a) => a.id === doc.previewId).bytes, png);
      assert(copy.assets.some((a) => a.id === doc.id));
      assert(copy.markdown.includes('](notebook-asset:' + doc.previewId + ')'));
      assert.equal(putDrawing(copy, doc, { expectedRevision: doc.revision }).note.assets.length, 2);
    };
    const copy = cloneNote(original);
    check(copy);
    check(copy.history[0]);
    const md = portableMarkdown(original);
    check(importMarkdown(md, 'Markdown'));
    const old = md
      .replace(/<!-- mist-notebook:.* -->\n\n/, '')
      .replace('#mist-drawing-' + d.id, '')
      .replace('#mist-preview-' + d.previewId, '');
    const legacy = importMarkdown(old, '旧版 Markdown');
    assert.deepEqual(legacy.assets.find((a) => a.id === d.id).bytes, original.assets[0].bytes);
    assert.deepEqual(legacy.assets.find((a) => a.id === d.previewId).bytes, png);
    for (const exported of [old, md]) {
      const altered = importMarkdown(
        exported.replace(/^!\[.*$/m, '![一份线索](data:image/png;base64,QUI=)'),
        '预览改成不相关图片',
      );
      assert(!altered.assets.some((a) => a.id === d.previewId));
      const saved = putDrawing(altered, drawingsIn(altered)[0].drawing, { preview: png }).note;
      assert.deepEqual(saved.assets.find((a) => a.id === d.previewId).bytes, png);
      assert.deepEqual(
        saved.assets.find((a) => a.id !== d.id && a.id !== d.previewId).bytes,
        new Uint8Array([65, 66]),
      );
    }
    const written = { ...copy, markdown: '# 只保留写回正文\n\n```\n未结束围栏' };
    const restored = importMarkdown(portableMarkdown(written), '写回后另存');
    assert(restored.markdown.endsWith(written.markdown));
    assert.equal(restored.assets.length, 2);
    assert.equal(drawingsIn(restored)[0].drawing.sources[0].noteId, restored.id);
    assert.deepEqual(restored.assets.find((a) => a.id === d.previewId).bytes, png);
    const inline = original.markdown.replace('[可编辑图稿]', '请打开[可编辑图稿]');
    const multi = portableMarkdown({
      ...original,
      markdown:
        inline + '\n\n' + original.markdown + '\n\n[原图]: <notebook-asset:' + d.previewId + '>',
    });
    const repeated = importMarkdown(multi, '多次引用');
    check(repeated);
    assert.equal(repeated.assets.length, 2);
    assert(repeated.markdown.includes('请打开[可编辑图稿](notebook-asset:' + d.id + ')'));
    assert(repeated.markdown.includes('[原图]: <notebook-asset:' + d.previewId + '>'));
    assert.throws(
      () => importMarkdown(multi.replace('iVBORw==#mist-preview-', 'QUJD#mist-preview-'), '冲突'),
      /重复/,
    );
    assert.throws(
      () => importMarkdown(md.replace('#mist-drawing-' + d.id, '#mist-drawing-mismatch'), '错配'),
      /无效/,
    );
    assert.equal(drawingsIn(original)[0].drawing.sources[0].noteId, n.id);
  }
});
test('adding an imported document keeps nodes, arrows, summaries, files, bindings and source bytes isolated', () => {
  const source = {
    id: 'word',
    name: '原文件.md',
    mime: 'text/plain',
    base64: 'YQ==',
    tool: '导入原文件',
    route: '',
  };
  const mind = newDrawing('mindmap');
  mind.scene.nodeData.children = [{ id: 'word', topic: '线索' }];
  mind.scene.arrows = [{ id: 'a', label: '连接', from: mind.scene.nodeData.id, to: 'word' }];
  mind.scene.summaries = [
    { id: 's', label: '总结', parent: mind.scene.nodeData.id, start: 0, end: 0 },
  ];
  mind.sources = [source];
  const merged = mergeDrawing(mind, mind);
  const added = merged.scene.nodeData.children[1];
  assert.equal(mind.scene.nodeData.children.length, 1);
  assert.equal(merged.scene.arrows[1].from, added.id);
  assert.equal(merged.scene.summaries[1].parent, added.id);
  assert.notEqual(added.children[0].id, 'word');
  assert.equal(merged.scene.arrows[1].to, added.children[0].id);
  assert.equal(merged.sources[1].id, added.children[0].id);
  assert.equal(merged.sources[1].base64, source.base64);
  const board = newDrawing('whiteboard'),
    shape = { x: 1, y: 2, width: 100, height: 20, angle: 0, groupIds: ['g'] };
  board.scene.elements = [
    { ...shape, id: 'word', type: 'text', text: '线索', containerId: 'box' },
    { ...shape, id: 'box', type: 'rectangle', boundElements: [{ id: 'word', type: 'text' }] },
    { ...shape, id: 'img', type: 'image', fileId: 'f' },
  ];
  board.scene.files.f = { id: 'f', mimeType: 'image/png', dataURL: 'data:image/png;base64,YQ==' };
  board.sources = [source];
  const both = mergeDrawing(board, board);
  const [card, box, img] = both.scene.elements.slice(3);
  assert.equal(card.id, both.sources[1].id);
  assert.equal(card.containerId, box.id);
  assert.equal(box.boundElements[0].id, card.id);
  assert.notEqual(card.groupIds[0], 'g');
  assert.equal(card.groupIds[0], box.groupIds[0]);
  assert.notEqual(img.fileId, 'f');
  assert.equal(both.scene.files[img.fileId].dataURL, board.scene.files.f.dataURL);
  assert(card.x > 101);
  assert.throws(() => mergeDrawing(board, mind), /类型/);
  assert.throws(() => mergeDrawing(board, newDrawing('whiteboard')), /没有/);
});
test('deleting an attachment preserves existing anchors, fenced and inline code verbatim', () => {
  const note = newNote('引用');
  note.assets = [{ id: 'a', name: 'A', mime: 'text/plain', bytes: Uint8Array.of(65) }];
  const clues =
    '[页内书签](#removed-attachment)\n`[示例](#removed-attachment)`\n' +
    '```text\n[代码](#removed-attachment)\n[代码](notebook-asset:a)\n```\n';
  note.markdown = clues + '[A](notebook-asset:a)\n[定义]: notebook-asset:a';
  assert.equal(
    removeAsset(note, 'a').markdown,
    clues + '[已移除附件：A]\n[定义]: #removed-attachment',
  );
});
test('deleting or moving a drawing handles preview pair and leaves literal clue bytes intact', () => {
  const d = newDrawing('mindmap', '线索'),
    n = putDrawing(newNote(), d, { preview: new Uint8Array([137, 80]) }).note;
  n.markdown += '\n`notebook-asset:' + d.id + '`';
  const removed = removeAsset(n, d.id);
  assert.equal(removed.assets.length, 0);
  assert(removed.markdown.includes('`notebook-asset:' + d.id + '`'));
  assert(!removed.markdown.includes('](notebook-asset:'));
  const destination = copyDrawing(n, d.id, newNote(), { move: true });
  assert.equal(drawingsIn(destination)[0].drawing.title, '线索');
  assert.notEqual(drawingsIn(destination)[0].drawing.id, d.id);
  assert.equal(destination.assets.length, 2);
});
test('search includes brain and board text, node notes, tags and text attachments', () => {
  let n = newNote();
  let d = newDrawing('mindmap');
  d.scene.nodeData.children = [{ id: 'clue', topic: '脑图秘密', note: '节点备注' }];
  n = putDrawing(n, d).note;
  d = newDrawing('whiteboard');
  d.scene.elements = [
    { id: 'word', type: 'text', x: 0, y: 0, width: 10, height: 10, angle: 0, text: '白板秘密' },
  ];
  n = putDrawing(n, d).note;
  n.assets.push({
    id: 'text',
    name: '附件.txt',
    mime: 'text/plain',
    bytes: new TextEncoder().encode('文件秘密'),
  });
  for (const q of ['脑图秘密', '节点备注', '白板秘密', '文件秘密'])
    assert(searchableText(n).includes(q));
});
test('organization sorts pinned entries first and combines project and tag filters', () => {
  const a = { ...newNote('甲'), folder: '项目', tags: ['线索'], order: 2 },
    b = { ...newNote('乙'), folder: '项目', tags: ['线索'], pinned: true, order: 5 },
    c = { ...newNote('丙'), folder: '其他' };
  assert.deepEqual(
    sortNotes([a, c, b], { folder: '项目', tag: '线索', sort: 'manual' }).map((n) => n.title),
    ['乙', '甲'],
  );
});
test('whiteboard validation preserves styles and private viewport but removes collaborators', () => {
  const d = newDrawing('whiteboard');
  d.scene.elements = [
    {
      id: 'shape',
      type: 'rectangle',
      x: 0,
      y: 0,
      width: 10,
      height: 10,
      angle: 0,
      roughness: 2,
      fillStyle: 'hachure',
    },
  ];
  d.scene.appState = {
    viewBackgroundColor: '#ffffff',
    gridModeEnabled: true,
    scrollX: 25,
    scrollY: 12,
    zoom: { value: 2 },
    currentItemFontFamily: 1,
    collaborators: { secret: 1 },
  };
  const clean = validateDrawing(d);
  assert.equal(clean.scene.elements[0].roughness, 2);
  assert.equal(clean.scene.appState.currentItemFontFamily, 1);
  assert.equal(clean.scene.appState.zoom.value, 2);
  assert(!('collaborators' in clean.scene.appState));
  assert.equal(
    validateLibrary([{ id: 'l', created: Date.now(), elements: d.scene.elements }])[0].elements[0]
      .fillStyle,
    'hachure',
  );
  assert.throws(
    () =>
      validateLibrary([
        { id: 'l', created: 1, elements: [{ ...d.scene.elements[0], type: 'embeddable' }] },
      ]),
    /嵌入/,
  );
});
test('markdown hierarchy preserves sections and fenced headings as notes', () => {
  const scene = markdownTree('# 一级\n正文\n## 二级\n```txt\n# 代码不是标题\n```\n- 条目', '来源');
  assert.equal(scene.nodeData.children[0].children[0].topic, '二级');
  assert(scene.nodeData.children[0].children[0].note.includes('# 代码不是标题'));
  assert.equal(scene.nodeData.children[0].children[0].children[0].topic, '条目');
});
test('exported Markdown retains the actual root, deep topics, empty lines and literal note syntax', () => {
  const drawing = newDrawing('mindmap', '灯塔方向');
  const root = drawing.scene.nodeData;
  root.topic = '灯塔';
  root.note = '\n> 灯塔\n\n# 待核实\n';
  root.children = [
    { id: 'a', topic: '东南', note: '船头\n- 甲板2\n- 船尾4\n# 待核实', children: [] },
  ];
  let node = root;
  for (let i = 1; i <= 12; i++) {
    node.children.push({
      topic: '  入口\\n' + i + '\n第二行',
      id: 'd' + i,
      note: '\n雪地\n* 走北门\n+ 明天\n\n## 方向\n~~~\n~~~\n',
      children: [],
    });
    node = node.children.at(-1);
  }
  const shape = ({ topic, note, children }) => [topic, note, (children || []).map(shape)];
  const md = exportOutline(drawing, 'md');
  assert.deepEqual(shape(markdownTree(md.replaceAll('\n', '\r\n')).nodeData), shape(root));
  assert.equal(markdownTree('# 原稿\n> 原文').nodeData.children[0].note, '> 原文');
  assert.throws(() => markdownTree(md + '\n> ' + '字'.repeat(10001)), /10,000/);
});
test('drawing links accept note IDs and web destinations while rejecting unrelated schemes', () => {
  for (const v of ['notebook-note:a-12', 'https://example.com', 'http://example.org'])
    assert(validDrawingLink(v));
  for (const v of [
    'notebook-note:',
    'notebook-note:foo/bar',
    'data:text/plain,text',
    'file:///tmp',
  ])
    assert(!validDrawingLink(v));
});
test('refreshing linked headings preserves node identity and visual edits', () => {
  const old = {
      id: 'root',
      topic: '笔记',
      children: [
        { id: 'clue', topic: '线索', note: '旧内容', style: { color: '#ff0000' }, children: [] },
      ],
    },
    incoming = markdownTree('# 线索\n新内容', '笔记');
  const merged = reconcileOutline(old, incoming.nodeData);
  assert.equal(merged.children[0].id, 'clue');
  assert.equal(merged.children[0].note, '新内容');
  assert.equal(merged.children[0].style.color, '#ff0000');
});
test('XMind exports valid ZIP with hierarchy and keeps a complete site drawing sidecar', () => {
  const d = newDrawing('mindmap', '工作表');
  d.scene.nodeData.children = [
    { id: 'a', topic: '中文 & <线索>', note: '注释', children: [{ id: 'b', topic: '下级' }] },
  ];
  const bytes = exportXmind(d),
    imported = importDrawingFile(bytes, '导出.xmind', 'mindmap');
  assert.equal(imported.scene.nodeData.children[0].topic, '中文 & <线索>');
  assert.equal(imported.scene.nodeData.children[0].note, '注释');
  assert.equal(imported.scene.nodeData.children[0].children[0].topic, '下级');
  assert(exportOutline(d, 'opml').includes('&amp; &lt;线索&gt;'));
});
