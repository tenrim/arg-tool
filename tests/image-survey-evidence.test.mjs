import test from 'node:test';
import assert from 'node:assert/strict';
import { gif, png, chunk } from './fixtures/animation.mjs';
import {
  palettePng,
  jpeg,
  thumbnail,
  xmp,
  wideStrings,
  withPngXmp,
} from './fixtures/image-survey.mjs';
import { surveyPlan } from '../public/forensics/image-plan.js';
import { imageMode } from '../public/forensics/image-profile.js';
import { inspectPalette, inspectTransparentPixels } from '../public/forensics/png-evidence.js';
import { imageOutcome, artifactIndex, surveySummary } from '../public/forensics/image-outcome.js';
import { localImagePlan, isSvg } from '../public/forensics/local-image-plan.js';
import { containerExecutor } from '../services/forensics/process.mjs';
import { streamImageSurvey } from '../services/forensics/image-survey.mjs';
import { supplementImageReport } from '../services/forensics/image-supplements.mjs';
import { pngSamples } from '../public/animation/core.js';

test('仅按源图决定检查。PNG 区分全透明、半透明、16 位低字节和尾部载荷', () => {
  const input = png({ width: 3, rows: [0, 65, 66, 67, 0, 33, 44, 55, 1, 100, 20, 30, 255] });
  const carrier = Buffer.concat([input, Buffer.from('not PNG')]);
  const step = localImagePlan('png', carrier).find((s) => s.engine === 'transparent');
  assert.equal(step.end, input.length);
  const { items, report } = inspectTransparentPixels(carrier.subarray(0, step.end));
  assert.equal(report.全透明像素, 1);
  assert.deepEqual([...items[1].bytes], [65, 66, 67]);
  assert.deepEqual([...pngSamples(items[0].bytes).raw], [65, 66, 67, 255, 0, 0, 0, 0, 0, 0, 0, 0]);
  const sixteen = png({
    width: 2,
    depth: 16,
    rows: [0, 1, 2, 3, 4, 5, 6, 0, 0, 7, 8, 9, 10, 11, 12, 0, 1],
  });
  const raw = inspectTransparentPixels(sixteen);
  assert.equal(raw.report.非零颜色像素, 1);
  assert.deepEqual([...raw.items[1].bytes], [1, 2, 3, 4, 5, 6]);
  assert.equal(inspectTransparentPixels(png()).items.length, 0);
  assert.equal(
    inspectTransparentPixels(png({ width: 1, rows: [0, 0, 0, 0, 0] })).report.empty,
    true,
  );
});

test('原始 PLTE/tRNS、未使用与同色索引都可核对。灰度透明键不当成调色板', () => {
  const sample = palettePng();
  const { report, items } = inspectPalette(sample);
  assert.equal(report.全透明索引, '0');
  assert.equal(report.半透明索引, '1');
  assert.equal(report.默认图未使用的索引, '3');
  assert.equal(report.同色索引, '2、3');
  assert.deepEqual([...items[1].bytes], [255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 255]);
  assert.deepEqual([...items[2].bytes], [0, 128, 255]);
  assert.deepEqual([...inspectTransparentPixels(sample).items[1].bytes], [255, 0, 0]);
  const gray = png({ color: 0, width: 2, depth: 2, rows: [0, 0b01100000] });
  const keyed = Buffer.concat([gray.subarray(0, 33), chunk('tRNS', [0, 1]), gray.subarray(33)]);
  assert.deepEqual([...inspectTransparentPixels(keyed).items[1].bytes], [85, 85, 85]);
  assert.equal(
    localImagePlan('png', keyed).some((s) => s.engine === 'palette'),
    false,
  );
  const corrupt = Buffer.from(sample);
  corrupt[44] ^= 1;
  assert.throws(() => inspectPalette(corrupt), /CRC/);
});

test('JPEG 读取 APP 之后的 SOF；灰阶、CMYK、索引 GIF/BMP/TIFF 不派发 RGB 专属检查', () => {
  const modes = (b) =>
    surveyPlan(b, 'deep')
      .steps.filter((s) => s.engine === 'stegoveritas')
      .map((s) => s.options.mode);
  const custom = (n) =>
    Buffer.from([
      255,
      216,
      255,
      225,
      0,
      36,
      ...Array(34).fill(0),
      255,
      192,
      0,
      11,
      8,
      0,
      4,
      0,
      5,
      n,
      1,
      2,
      3,
    ]);
  assert.equal(imageMode('jpeg', jpeg), 'RGB');
  assert.equal(imageMode('jpeg', custom(4)), 'CMYK');
  assert.equal(imageMode('jpeg', custom(1)), 'L');
  assert.ok(!modes(custom(1)).includes('brute'));
  assert.deepEqual(modes(custom(4)), ['trailing']);
  assert.ok(modes(custom(3)).includes('brute'));
  const bmp = Buffer.alloc(62);
  bmp.write('BM');
  bmp.writeUInt32LE(40, 14);
  bmp.writeUInt16LE(8, 28);
  bmp.writeUInt32LE(2, 46);
  bmp[54] = 8;
  const tiff = Buffer.from('49492a0008000000010006010300010000000300000000000000', 'hex');
  for (const data of [palettePng(), gif({ count: 1 }), bmp, tiff]) {
    assert.deepEqual(modes(data), ['trailing', 'colormap']);
    assert.equal(surveyPlan(data, 'deep').skipped.length, 2);
  }
  assert.ok(!modes(Buffer.from('ffd8ff', 'hex')).includes('brute'));
  assert.ok(
    isSvg(
      Buffer.from(
        '\ufeff<?xml version="1.0"?>\n<!-- OK --><svg xmlns="http://www.w3.org/2000/svg"/>',
      ),
    ),
  );
  assert.equal(isSvg(Buffer.from('bad <svg>')), false);
  assert.deepEqual(
    localImagePlan('svg', Buffer.alloc(0)).map((s) => s.engine),
    ['svg'],
  );
});

test('增强只应用于引擎支持的灰度模式。GIF 按首帧的实际颜色表分派', () => {
  const modes = (bytes) =>
    surveyPlan(bytes, 'deep')
      .steps.filter((step) => step.engine === 'stegoveritas')
      .map((step) => step.options.mode);
  const gray = (depth) =>
    png({ width: 1, color: 0, depth, rows: depth === 16 ? [0, 1, 2] : [0, 0] });
  for (const depth of [1, 16]) assert.deepEqual(modes(gray(depth)), ['trailing']);
  for (const depth of [2, 4, 8]) assert.deepEqual(modes(gray(depth)), ['trailing', 'transform']);
  const bmp = Buffer.alloc(62);
  bmp.write('BM');
  bmp.writeUInt32LE(40, 14);
  bmp.writeUInt16LE(1, 28);
  bmp.fill(255, 58, 61);
  assert.deepEqual(modes(bmp), ['trailing']);
  const tiff = Buffer.from(
    '49492a0008000000020002010300010000001000000006010300010000000100000000000000',
    'hex',
  );
  assert.deepEqual(modes(tiff), ['trailing']);
  tiff[18] = 8;
  assert.deepEqual(modes(tiff), ['trailing', 'transform']);
  const indexed = gif({ count: 1 });
  const grayscale = Buffer.from(indexed);
  for (let i = 0; i < 4; i++) grayscale.fill(i, 13 + 3 * i, 16 + 3 * i);
  assert.deepEqual(modes(grayscale), ['trailing', 'transform']);
  const local = (image, palette) => {
    const offset = image.indexOf(0x2c, 25) + 9;
    return Buffer.concat([
      image.subarray(0, offset),
      Buffer.of(0x81),
      palette.subarray(13, 25),
      image.subarray(offset + 1),
    ]);
  };
  assert.deepEqual(modes(local(grayscale, indexed)), ['trailing', 'colormap']);
  assert.deepEqual(modes(local(indexed, grayscale)), ['trailing', 'transform']);
  assert.equal(imageMode('gif', indexed.subarray(0, 16)), undefined);
});

test('引擎负例、口令提示和故障各自归类，不能用泛化的“失败”冒充未检出', () => {
  for (const [engine, error, kind] of [
    ['jsteg', 'jpeg does not contain hidden data\n', 'empty'],
    ['steghide', 'steghide: could not extract any data with that passphrase!\n', 'empty'],
    ['outguess', 'Reading ../input.jpg....\nExtracted datalen is too long: 7383 > 19', 'empty'],
    ['openstego', 'OpenStego needs a password to work.', 'skipped'],
    ['openstego', 'Java execution failed', 'error'],
    ['outguess', 'Unknown data type of ../input.jpeg', 'error'],
    ['steghide', '图片损坏', 'error'],
    ['jsteg', '执行超时', 'error'],
  ]) {
    assert.equal(imageOutcome({ engine }, { status: 'error', error }).kind, kind);
  }
  assert.equal(
    imageOutcome({ engine: 'zsteg' }, { status: 'ok', output: ['\r[=] nothing :(  '] }).kind,
    'empty',
  );
  assert.equal(
    imageOutcome({ engine: 'jpseek' }, { status: 'ok', output: 'Nothing done' }).kind,
    'empty',
  );
  assert.equal(
    imageOutcome({ engine: 'stegoveritas' }, { status: 'ok', 尾随字节数: 0 }).kind,
    'empty',
  );
  assert.equal(
    imageOutcome({ engine: 'strings' }, { status: 'partial', error: '失败' }).kind,
    'partial',
  );
  assert.match(
    surveySummary({ ok: 1, empty: 2, skipped: 3, error: 4, partial: 1 }, 2, '连接中断'),
    /未检出 2 项，不适用 3 项，检查失败 4 项，部分失败 1 项，未执行 2 项。连接中断/,
  );
});

test('跨引擎按完整字节合并预览，保留各来源、原名、不同内容和诊断', () => {
  const index = artifactIndex(jpeg);
  const item = (name, bytes) => ({ name, bytes });
  const original = item('original.jpg', jpeg);
  assert.equal(index('文件雕刻', [original], 'foremost')[0].duplicate, '原图');
  const a = item('a.png', Uint8Array.of(1, 2, 3, 4, 5));
  const b = item('b.png', Uint8Array.of(1, 9, 3, 4, 5));
  const c = item('c.png', a.bytes.slice());
  assert.equal(index('第一项', [a])[0].duplicate, undefined);
  const [second, third, log] = index('第二项', [b, c, item('logs/test.bin', a.bytes)]);
  assert.equal(second.duplicate, undefined);
  assert.equal(third.duplicate, '第一项 · a.png');
  assert.equal(log.duplicate, undefined);
  assert.equal(third.name, 'c.png');
  assert.ok(!('duplicate' in c));
});

const base = (engine, output, files = []) => ({
  engine,
  complete: true,
  result: { status: 'ok', output },
  files,
});
const signal = new AbortController().signal;
test('二进制标签与原始 XMP 使用原引擎模式，附件和原始报告完整保留', async () => {
  const first = base('exiftool', 'Thumbnail Image : (Binary data 318 bytes)\n---- XMP-xmp ----');
  const modes = [];
  const run = async ({ mode }) => {
    modes.push(mode);
    return mode === 'binary'
      ? base(
          'exiftool',
          JSON.stringify([{ IFD1: { ThumbnailImage: 'base64:' + thumbnail.toString('base64') } }]),
          [{ name: 'results.json', data: 'e30=' }],
        )
      : base('exiftool', '', [{ name: 'metadata.xmp', data: xmp.toString('base64') }]);
  };
  const value = await supplementImageReport(first, run, 65536, signal, jpeg);
  assert.deepEqual(modes, ['binary', 'xmp']);
  assert.deepEqual(
    Buffer.from(value.files.find((f) => f.name.endsWith('ThumbnailImage.jpeg')).data, 'base64'),
    thumbnail,
  );
  assert.deepEqual(
    Buffer.from(value.files.find((f) => f.name === 'metadata.xmp').data, 'base64'),
    xmp,
  );
  assert.ok(value.files.some((f) => f.name === 'logs/binary/results.json'));
  assert.equal(first.files.length, 0);
  const partial = await supplementImageReport(
    first,
    async () => {
      throw Error('执行超时');
    },
    65536,
    signal,
    jpeg,
  );
  assert.equal(partial.result.status, 'partial');
  assert.match(partial.result.error, /执行超时/);
  assert.equal(partial.result.output, first.result.output);
});

test('PNG 尾随数据警告与原始 XMP 同时出现时，单项和深入检查都保留可验证的数据包', async () => {
  const image = withPngXmp(png({}));
  const original = Buffer.concat([image, Buffer.from('tail')]);
  const first = base('exiftool', '---- XMP-xmp ----');
  const error = 'Warning: [minor] Trailer data after PNG IEND chunk - ../input.png\n';
  const files = [
    { name: 'logs/01-stderr.bin', bytes: Buffer.from(error) },
    { name: 'logs/01-stdout.bin', bytes: xmp },
    { name: 'metadata.xmp', bytes: xmp },
  ];
  const step = { engine: 'exiftool', options: { mode: 'xmp' } };
  const raw = { status: 'error', error };
  const direct = imageOutcome(step, raw, files, original);
  assert.equal(direct.kind, 'notice');
  assert.match(direct.message, /XMP.*4 字节/);
  const check = (data, items, result = raw, budget = 65536) =>
    supplementImageReport(
      first,
      async () => ({
        ...base(
          'exiftool',
          '',
          items.map(({ name, bytes }) => ({ name, data: bytes.toString('base64') })),
        ),
        result,
      }),
      budget,
      signal,
      data,
    );
  const combined = await check(original, files);
  assert.equal(combined.result.status, 'ok');
  assert.equal(combined.result.output, first.result.output);
  assert.equal(combined.result.note, direct.message);
  assert.equal(imageOutcome({ engine: 'exiftool' }, combined.result).kind, 'notice');
  assert.deepEqual(combined.result['元数据附件'], ['metadata.xmp']);
  assert.equal(combined.files.find((f) => f.name === 'metadata.xmp').data, xmp.toString('base64'));
  assert.ok(combined.files.some((f) => f.name === 'logs/xmp/logs/01-stderr.bin'));
  assert.deepEqual(raw, { status: 'error', error });
  for (const [data, items, report = raw] of [
    [image, files],
    [jpeg, files],
    [original, files.slice(0, 2)],
    [original, files.slice(1)],
    [original, [{ ...files[0], bytes: Buffer.from('other') }, ...files.slice(1)]],
    [original, [files[0], { ...files[1], bytes: Buffer.from('wrong') }, files[2]]],
    [original, files, { status: 'error', error: error + 'Error: corrupt metadata' }],
  ]) {
    assert.equal(imageOutcome(step, report, items, data).kind, 'error');
    const rejected = await check(data, items, report);
    assert.equal(rejected.result.status, 'partial');
    assert.equal(rejected.result.note, undefined);
  }
  assert.equal((await check(original, files, raw, 100)).result.status, 'partial');
});

test('多编码扫描按任意偏移的字节特征分派，合并重复候选并保留全部日志', async () => {
  const first = base('strings', ['  0 TEST']);
  const modes = [];
  const run = async ({ encoding }) => {
    modes.push(encoding);
    return base(
      'strings',
      [' 0 TEST', '  4 OTHER' + encoding],
      [{ name: 'logs/01-stdout.bin', data: 'VEVTVA==' }],
    );
  };
  const result = await supplementImageReport(
    first,
    run,
    65536,
    signal,
    Buffer.concat([Buffer.of(1), wideStrings()]),
  );
  assert.deepEqual(modes, ['S', 'l', 'b', 'L', 'B']);
  assert.equal(result.files.length, 5);
  assert.doesNotMatch(result.result.多编码字符串.join('\n'), /TEST/);
  assert.equal(result.result.多编码字符串.length, 5);
  modes.length = 0;
  await supplementImageReport(first, run, 65536, signal, Buffer.from('ASCII'));
  assert.deepEqual(modes, ['S']);
  const limited = await supplementImageReport(first, run, 80, signal, Buffer.from('ASCII'));
  assert.equal(limited.result.status, 'partial');
  assert.equal(limited.result.output[0], '  0 TEST');
});

test('zsteg 尾随数据提示需要原图、长度、偏移、标准错误与真实扫描输出共同确认', () => {
  const original = png();
  const payload = Buffer.from('MIST_IMAGE_SURVEY_PROOF');
  const file = Buffer.concat([original, payload]);
  const error =
    '[?] 23 bytes of extra data after image end (IEND), offset = 0x' +
    original.length.toString(16) +
    '\n';
  const report = { status: 'error', error };
  const stderr = { name: 'logs/01-stderr.bin', bytes: Buffer.from(error) };
  const stdout = {
    name: 'logs/01-stdout.bin',
    bytes: Buffer.from('\rextradata:0   .. text: "MIST_IMAGE_SURVEY_PROOF"\n\rb1,r,lsb,xy  .. '),
  };
  const logs = [stdout, stderr];
  const step = { engine: 'zsteg' };
  const finding = imageOutcome(step, report, logs, file);
  assert.equal(finding.kind, 'notice');
  assert.match(finding.message, /23 字节/);
  assert.match(finding.message, /MIST_IMAGE_SURVEY_PROOF/);
  assert.equal(report.status, 'error');
  for (const [input, items, result] of [
    [original, logs, report],
    [file, [stderr], report],
    [file, [stdout], report],
    [file, logs, { status: 'error', error: error + 'unexpected EOF' }],
    [file, [stdout, { ...stderr, bytes: Buffer.from(error + 'unexpected EOF') }], report],
    [Buffer.alloc(file.length), logs, report],
    [file, [{ ...stdout, bytes: Buffer.from('PNG::NotSupported') }, stderr], report],
  ])
    assert.equal(imageOutcome(step, result, items, input).kind, 'error');
});

test('畸形 PNG 透明表、重复调色板和缺失色表不能得到可信空结果', () => {
  const sample = palettePng();
  const injected = (type, values) =>
    Buffer.concat([sample.subarray(0, 33), chunk(type, values), sample.subarray(33)]);
  assert.throws(() => inspectPalette(injected('tRNS', Buffer.alloc(257))), /透明度表/);
  assert.throws(() => inspectPalette(injected('PLTE', [0, 0, 0])), /调色板/);
  assert.throws(
    () => inspectPalette(png({ width: 1, color: 3, depth: 8, rows: [0, 0] })),
    /缺少调色板/,
  );
});

test('JPSeek 有输出文件但未完整恢复时不能标成成功，原始报告与候选仍保留', () => {
  const step = { engine: 'jpseek' };
  const report = Object.freeze({ status: 'ok', output: 'File not completely recovered' });
  const candidate = { name: 'jpseek/jpseek.out', bytes: Buffer.alloc(44131) };
  const outcome = imageOutcome(step, report, [candidate]);
  assert.equal(outcome.kind, 'uncertain');
  assert.match(outcome.message, /未能完整还原.*44131 字节/);
  assert.equal(candidate.bytes.length, 44131);
  assert.equal(imageOutcome(step, report).kind, 'uncertain');
  assert.equal(imageOutcome(step, { status: 'ok', output: 'Nothing done' }).kind, 'empty');
  assert.equal(
    imageOutcome(step, { status: 'ok', output: 'File completely recovered.' }, [
      { ...candidate, bytes: Buffer.alloc(24) },
    ]).kind,
    'ok',
  );
  assert.equal(imageOutcome(step, { ...report, status: 'error' }).kind, 'error');
  assert.equal(imageOutcome({ engine: 'strings' }, report).kind, 'ok');
});

test('Steghide 仅标准输出明确报告口令未命中时排除空报错，真实错误不吞', () => {
  const step = { engine: 'steghide' };
  const report = { status: 'error', error: '' };
  const bytes = Buffer.from(
    '"input.jpeg":\n  format: jpeg\n  capacity: 0.0 Byte\ncould not extract any data with that passphrase!\n',
  );
  const out = { name: 'logs/01-stdout.bin', bytes };
  const err = { name: 'logs/01-stderr.bin', bytes: Buffer.alloc(0) };
  const negative = imageOutcome(step, report, [out, err, { ...out, name: 'logs/02-stdout.bin' }]);
  assert.equal(negative.kind, 'empty');
  assert.match(negative.message, /口令不匹配/);
  for (const rows of [
    [],
    [err],
    [{ ...out, bytes: Buffer.from('failed') }],
    [out, { ...err, bytes: Buffer.from('error reading input') }],
  ])
    assert.equal(imageOutcome(step, report, rows).kind, 'error');
  for (const error of ['格式无效', '执行超时'])
    assert.equal(imageOutcome(step, { ...report, error }, [out, err]).kind, 'error');
  assert.equal(
    imageOutcome(
      { engine: 'outguess' },
      { status: 'error', error: 'Tool missing\nExtracted datalen is too long: 7383 > 2' },
    ).kind,
    'error',
  );
});

test('本地 SSH 联调的深度 JPEG 能在四分钟内调度完整计划，取消等待不再启动容器', async () => {
  const env = { FORENSICS_TRANSPORT: 'ssh' };
  let clock = 0;
  const calls = [],
    events = [];
  const run = async ({ engine, options }) => {
    calls.push({ engine, at: clock });
    clock += 3500;
    if (engine === 'exiftool') {
      if (options.mode === 'binary') return base(engine, '[{}]');
      if (options.mode === 'xmp')
        return base(engine, '', [{ name: 'metadata.xmp', data: xmp.toString('base64') }]);
      return base(engine, 'ThumbnailImage (Binary data) XMP');
    }
    return base(engine, []);
  };
  const execute = containerExecutor(
    env,
    run,
    () => clock,
    async (ms) => {
      clock += ms;
    },
  );
  const res = {
    writeHead() {},
    write(data, callback) {
      events.push(JSON.parse(data));
      callback();
    },
    end() {},
  };
  await streamImageSurvey(
    {
      data: Buffer.concat([jpeg, wideStrings()]).toString('base64'),
      options: { depth: 'deep' },
      password: 'sample',
    },
    { env, res, signal, execute },
  );
  assert.equal(events.at(-1).reason, '');
  assert.equal(events.at(-1).finished, events[0].labels.length);
  assert.equal(calls.length, events[0].labels.length + 7);
  assert.equal(calls.filter((c) => c.engine === 'strings').length, 6);
  assert.equal(calls.filter((c) => c.engine === 'exiftool').length, 3);
  assert.ok(clock < 240000);
  assert.ok(calls.every((call, i) => i === 0 || call.at - calls[i - 1].at >= 9000));
  assert.equal(containerExecutor({}, run), run);
  const cancelled = new AbortController();
  const waiting = execute({ engine: 'file' }, { signal: cancelled.signal });
  cancelled.abort();
  await assert.rejects(waiting, { name: 'AbortError' });
  assert.equal(calls.length, events[0].labels.length + 7);
});

test('OpenStego 两个模式的多义诊断不冒充未检出，不掩盖其他错误', () => {
  const error =
    'Picked up JAVA_TOOL_OPTIONS: -Duser.home=/work\nEmbedded data is corrupt OR invalid password has been provided OR no algorithm found which can handle the given stego file\n';
  const entries = ['01', '02'].map((n) => ({
    name: 'logs/' + n + '-stderr.bin',
    bytes: Buffer.from(error),
  }));
  const outcome = (items) =>
    imageOutcome({ engine: 'openstego' }, { status: 'error', error }, items);
  assert.equal(outcome(entries).kind, 'uncertain');
  assert.match(outcome(entries).message, /口令不匹配、数据损坏/);
  assert.match(
    surveySummary({ ok: 0, empty: 0, skipped: 0, error: 0, uncertain: 1 }, 0, ''),
    /未能判定 1 项/,
  );
  for (const logs of [
    [],
    entries.slice(0, 1),
    [entries[0], entries[0]],
    [entries[0], { ...entries[1], bytes: Buffer.from('Java exception') }],
    [...entries, { name: 'logs/01-stdout.bin', bytes: Buffer.from('unexpected') }],
  ]) {
    assert.equal(outcome(logs).kind, 'error');
  }
});
