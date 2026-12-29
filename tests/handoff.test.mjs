import test from 'node:test';
import assert from 'node:assert/strict';
import {
  snapshot,
  snapshotFile,
  isPrintableText,
  readableUtf8,
  recommendations,
  compatibleTargets,
  groupTargets,
  MAX_HANDOFF_BYTES,
} from '../public/handoff/model.js';
import { createHandoffTargets } from '../public/handoff/targets.js';
test('handoff preserves binary bytes, CRLF and BOM; never decodes invalid UTF-8', () => {
  const bytes = new Uint8Array([0, 255, 128, 13, 10]),
    copy = snapshot({ bytes });
  bytes.fill(1);
  assert.deepEqual([...copy.bytes], [0, 255, 128, 13, 10]);
  assert.equal(copy.text, null);
  assert.equal(snapshot({ text: 'a\r\nb' }).text, 'a\r\nb');
  assert.equal(snapshot({ bytes: new Uint8Array([239, 187, 191, 65]) }).text, '\uFEFFA');
  assert.throws(() => snapshot({ bytes: new Uint8Array(MAX_HANDOFF_BYTES + 1) }), /32 MB/);
});
test('long handoff filenames retain complete graphemes at the attachment boundary', () => {
  const prefix = 'x'.repeat(179);
  for (const tail of ['🎯.txt', 'e\u0301.txt', '🕵️‍♀️.txt']) {
    const source = snapshot({ text: '原文', name: prefix + tail });
    assert.equal(source.name, prefix);
    assert.equal(source.text, '原文');
  }
});
test('readable prefixes remain text, complete images retain their trailing bytes', () => {
  assert.equal(isPrintableText('BMW\0TRIAL'), false);
  assert.equal(isPrintableText('BMW\tTRIAL\r\n'), true);
  assert.equal(isPrintableText(null), false);
  for (const text of [
    'BMW 320i',
    'PKU 北京大学',
    'GIF89a',
    'GIF89a sample, stars',
    '%PDF-1.4 is an example',
    'BZh9 key',
    'ID3 guide',
    '\uFEFFcafé★\r\n',
  ]) {
    const data = snapshot({ bytes: new TextEncoder().encode(text) });
    assert.equal(data.text, text);
    assert.equal(data.name, '处理结果.txt');
    assert.match(data.mime, /^text\/plain/);
  }
  for (const byte of [0, 1, 8, 11, 12, 31, 127, 128, 255]) {
    assert.equal(readableUtf8(new Uint8Array([65, byte, 66])), null);
  }
  assert.equal(readableUtf8(new TextEncoder().encode('A\u0080B')), null);
  const bytes = new Uint8Array(
    Buffer.concat([
      Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64'),
      Buffer.from('原始尾注'),
    ]),
  );
  const result = snapshot({ bytes });
  assert.equal(result.mime, 'image/gif');
  assert.equal(result.name, '处理结果.gif');
  assert.deepEqual(result.bytes, bytes);
  const fileBytes = Buffer.from(bytes),
    archived = snapshot({ bytes: fileBytes });
  fileBytes.fill(0);
  assert.deepEqual(archived.bytes, bytes);
});
test('files, published results and raw bytes agree on WAV, including a nonzero view offset', async () => {
  const bytes = new Uint8Array(
    Buffer.from(
      '004f524946462600000057415645666d74201000000001000100401f0000401f00000100080064617461020000008081',
      'hex',
    ),
  ).subarray(2);
  for (const result of [
    snapshot({ bytes }),
    snapshot({ bytes, type: 'application/octet-stream' }),
    await snapshotFile(new File([bytes], '录音.wav')),
  ]) {
    assert.equal(result.mime, 'audio/wav');
    assert.match(result.name, /\.wav$/);
    assert.deepEqual(result.bytes, bytes);
  }
  const mime = 'audio/webm;codecs=opus';
  assert.equal(snapshot({ bytes: new Uint8Array([255]), type: mime }).mime, mime);
  assert.equal(snapshot({ bytes: new Uint8Array([255]), mime }).mime, mime);
});
test('recommendations use registered targets, prioritize source and never invent lookup/model links', () => {
  const native = ['native:file', 'native:hex-editor', 'native:image'].map((id) => ({
    id,
    title: id,
    open: { kind: 'native' },
  }));
  const ops = [
    'From Base64',
    'From Hex',
    'URL Decode',
    'Magic',
    'ROT13',
    'To Hex',
    'Entropy',
    'Unzip',
  ].map((op) => [op, { id: 'op:' + op, title: op, open: { kind: 'operation' } }]);
  const r = { byId: new Map(native.map((e) => [e.id, e])), byOperation: new Map(ops) };
  assert.equal(recommendations(snapshot({ text: 'UEVL' }), 'chef', r)[0].op, 'From Base64');
  assert.equal(
    recommendations(snapshot({ bytes: new Uint8Array([80, 75, 3, 4]) }), 'archive', r)[0].op,
    'Unzip',
  );
  assert.equal(
    recommendations(snapshot({ text: 'UEVL' }), 'image', r)[0].entry.id,
    'native:hex-editor',
  );
  assert(
    !recommendations(snapshot({ text: 'UEVL' }), 'chef', r).some((x) =>
      /model|countries/.test(x.entry.id),
    ),
  );
});
test('a superseded navigation cannot adopt data into a newly chosen task', async () => {
  let state = { revision: 1, entry: null },
    adopted = 0;
  const entry = {
    id: 'op:To Hex',
    route: 'encoding',
    open: { kind: 'operation', panel: 'encoding' },
  };
  const targets = createHandoffTargets({
    current: () => state,
    navigate: async () => {
      state = { revision: 3, entry };
    },
    controller: () => ({
      adopt: () => {
        adopted++;
        return true;
      },
    }),
    material: () => null,
  });
  assert.equal(
    await targets.receive({ entry, op: 'To Hex' }, snapshot({ text: 'secret' }), () => true),
    false,
  );
  assert.equal(adopted, 0);
  state = { revision: 1, entry: null };
  const good = createHandoffTargets({
    current: () => state,
    navigate: async () => {
      state = { revision: 2, entry };
    },
    controller: () => ({
      adopt: (value) => {
        assert.equal(value.kind, 'bytes');
        adopted++;
        return true;
      },
    }),
    material: () => null,
  });
  assert.equal(
    await good.receive({ entry, op: 'To Hex' }, snapshot({ text: 'a\r\nb' }), () => true),
    true,
  );
  assert.equal(adopted, 1);
});
test('other targets retain family directions and exclude incompatible text/image or special tools', () => {
  const registry = {
    entries: [
      {
        id: 'pair:x',
        open: { kind: 'operation' },
        directions: [{ op: 'encode' }, { op: 'decode' }],
      },
      { id: 'image', open: { kind: 'operation', operation: 'image' } },
      { id: 'native:model', open: { kind: 'native' } },
      { id: 'native:airports', open: { kind: 'native' } },
    ],
  };
  const catalogue = {
    operations: {
      encode: { inputType: 'ArrayBuffer' },
      decode: { inputType: 'string' },
      image: { inputType: 'ArrayBuffer' },
    },
  };
  const list = compatibleTargets(
    snapshot({ bytes: new Uint8Array([255]) }),
    registry,
    catalogue,
    new Set(['image']),
  );
  assert.equal(list.length, 1);
  assert.deepEqual(list[0].directions, [{ op: 'encode' }]);
});
test('target hierarchy projects registry category/group order and counts only compatible families', () => {
  const registry = {
    categories: [
      { id: 'codec', title: '编码' },
      { id: 'media', title: '媒体' },
      { id: 'reference', title: '资料' },
    ],
    groups: [
      { id: 'base', title: '编码组', category: 'codec' },
      { id: 'files', title: '文件组', category: 'media' },
    ],
  };
  const targets = [
    { entry: { id: 'file', category: 'media', group: 'files' } },
    {
      entry: { id: 'base64', category: 'codec', group: 'base' },
      directions: [{ op: 'encode' }, { op: 'decode' }],
    },
  ];
  const tree = groupTargets(targets, registry);
  assert.deepEqual(
    tree.map((c) => c.id),
    ['codec', 'media'],
  );
  assert.equal(tree[0].count, 1);
  assert.equal(tree[0].groups[0].title, '编码组');
  assert.equal(tree[0].groups[0].targets[0], targets[1]);
  assert.equal(tree[1].groups[0].targets[0], targets[0]);
});
