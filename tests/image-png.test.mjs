import test from 'node:test';
import assert from 'node:assert/strict';
import { pngImageBytes } from '../public/image-png.js';
import { pngSamples, expandPngSamples } from '../public/animation/core.js';
import { png as fixture, chunk as block } from './fixtures/animation.mjs';
const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
function chunk(type, length = 0) {
  const b = Buffer.alloc(12 + length);
  b.writeUInt32BE(length);
  b.write(type, 4);
  return b;
}
function header(width = 1, height = 1) {
  const b = chunk('IHDR', 13);
  b.writeUInt32BE(width, 8);
  b.writeUInt32BE(height, 12);
  return b;
}
const png = (...chunks) => Buffer.concat([signature, ...chunks]);
test('decoder boundary follows chunks to IEND and preserves nonzero-offset views', () => {
  const text = chunk('tEXt', 20);
  text.write('IEND', 12);
  const image = png(header(), text, chunk('IDAT'), chunk('IEND')),
    tail = Buffer.from('PK\x03\x04tail');
  const source = Buffer.concat([Buffer.from('prefix'), image, tail]).subarray(6);
  const bounded = pngImageBytes(source);
  assert.deepEqual(bounded, image);
  assert.equal(bounded.buffer, source.buffer);
  assert.deepEqual(source.subarray(bounded.length), tail);
});
test('truncated headers, payloads, CRC boundaries and missing IEND reject before decoding', () => {
  const valid = png(header(), chunk('IDAT', 4), chunk('IEND'));
  for (let end = 0; end < valid.length; end++)
    assert.throws(() => pngImageBytes(valid.subarray(0, end)), /PNG/);
  assert.throws(() => pngImageBytes(png(header(), chunk('IEND', 1))), /结束/);
  const huge = chunk('IDAT');
  huge.writeUInt32BE(0xffffffff);
  assert.throws(() => pngImageBytes(png(header(), huge, chunk('IEND'))), /边界/);
});
test('invalid IHDR and pixel limits reject before the upstream decoder allocates pixels', () => {
  for (const first of [chunk('IDAT'), chunk('IHDR', 8)])
    assert.throws(() => pngImageBytes(png(first, chunk('IEND'))), /图片头/);
  for (const [w, h] of [
    [0, 1],
    [1, 0],
    [8000001, 1],
    [0xffffffff, 0xffffffff],
  ])
    assert.throws(() => pngImageBytes(png(header(w, h), chunk('IEND'))), /尺寸/);
  assert.doesNotThrow(() => pngImageBytes(png(header(4000, 2000), chunk('IEND'))));
});

test('低位 PNG 各行独立展开并保留灰度、调色板透明度与透明 RGB', () => {
  function rgba(width, depth, color, row, extra = []) {
    const one = [0, ...row];
    const image = fixture({ width, height: 2, depth, color, rows: [...one, ...one] });
    const bytes = Buffer.concat([image.subarray(0, 33), ...extra, image.subarray(33)]);
    return [...expandPngSamples(pngSamples(bytes))];
  }
  const gray2 = [0, 0, 0, 255, 85, 85, 85, 0, 170, 170, 170, 255];
  assert.deepEqual(rgba(3, 2, 0, [0x1b], [block('tRNS', [0, 1])]), [...gray2, ...gray2]);
  const gray4 = [17, 17, 17, 255, 136, 136, 136, 255, 255, 255, 255, 255];
  assert.deepEqual(rgba(3, 4, 0, [0x18, 0xf1]), [...gray4, ...gray4]);
  const indexed = [250, 30, 100, 0, 10, 70, 80, 255, 250, 30, 100, 0];
  assert.deepEqual(
    rgba(3, 1, 3, [0x5f], [block('PLTE', [250, 30, 100, 10, 70, 80]), block('tRNS', [0])]),
    [...indexed, ...indexed],
  );
  const word = [1, 3, 5, 0, 1, 3, 5, 255];
  assert.deepEqual(
    rgba(2, 16, 2, [1, 2, 3, 4, 5, 6, 1, 2, 3, 4, 5, 7], [block('tRNS', [1, 2, 3, 4, 5, 6])]),
    [...word, ...word],
  );
});
test('灰度透明与 RGBA 的 Adam7 首图保留零透明度下原色，兼容 IDAT 后的附加块', () => {
  for (const color of [4, 6])
    for (const depth of [8, 16]) {
      const pixels =
        color === 4
          ? [
              [47, 0],
              [129, 200],
            ]
          : [
              [1, 2, 3, 0],
              [216, 39, 81, 202],
            ];
      const rows = pixels.flatMap((px) => [0, ...px.flatMap((c) => (depth === 8 ? [c] : [c, 17]))]);
      const image = fixture({
        width: 2,
        height: 1,
        depth,
        color,
        rows,
        poster: true,
        frames: [{ rows: rows.map(() => 0) }],
      });
      const head = Buffer.from(image.subarray(16, 29));
      head[12] = 1;
      const bytes = Buffer.concat([
        image.subarray(0, 8),
        block('IHDR', head),
        image.subarray(33, -12),
        block('tEXt', Buffer.from('Comment\0test')),
        image.subarray(-12),
      ]);
      const samples = pngSamples(bytes);
      assert.deepEqual(
        [...samples.raw],
        rows.filter((_, i) => i % (rows.length / 2) !== 0),
      );
      assert.deepEqual(
        [...expandPngSamples(samples)],
        pixels.flatMap((px) => (color === 4 ? [px[0], px[0], ...px] : px)),
      );
    }
});
