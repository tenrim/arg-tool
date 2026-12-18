// Run the actual single-tool engines against locally generated synthetic files.
import assert from 'node:assert/strict';
import { containerExecutor } from '../services/forensics/process.mjs';
import { supplementImageReport } from '../services/forensics/image-supplements.mjs';
import {
  jpeg,
  thumbnail,
  xmp,
  withAttachments,
  wideStrings,
} from '../tests/fixtures/image-survey.mjs';

const signal = AbortSignal.timeout(200000);
const runContainer = containerExecutor(process.env);
async function check(engine, original, expected) {
  const calls = [];
  async function run(options) {
    const r = await runContainer(
      { engine, filename: 'input.jpg', password: '', options, data: original.toString('base64') },
      { signal },
    );
    assert.equal(r.result?.status, 'ok', r.error || r.result?.error);
    calls.push(options.encoding || options.mode || 'default');
    return r;
  }
  const base = await run(engine === 'strings' ? { radix: 'x' } : {});
  const value = await supplementImageReport(base, run, 32 * 1024 * 1024, signal, original);
  assert.equal(value.result.status, 'ok', value.result.error);
  assert.deepEqual(calls, expected);
  return value;
}
const original = withAttachments(jpeg, thumbnail);
const metadata = await check('exiftool', original, ['default', 'binary', 'xmp']);
const file = (re) => Buffer.from(metadata.files.find((f) => re.test(f.name))?.data || '', 'base64');
assert.deepEqual(file(/^metadata\/.*ThumbnailImage\.jpeg$/), thumbnail);
assert.deepEqual(file(/^metadata\.xmp$/), xmp);
console.log('通过：ExifTool 原图缩略图和 XMP 逐字节一致。');
const text = await check('strings', Buffer.concat([jpeg, wideStrings()]), [
  'default',
  'S',
  'l',
  'b',
  'L',
  'B',
]);
assert.match(text.result.output.join('\n'), /MIST_ASCII/);
const output = text.result['多编码字符串'].join('\n');
for (const expected of ['迷雾测试盒子', 'LITTLE16', 'BIG16', 'LITTLE32', 'BIG32'])
  assert.ok(output.includes(expected), expected);
console.log('通过：GNU strings 六种单字节、宽字符模式和原始偏移。');
