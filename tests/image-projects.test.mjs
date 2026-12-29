import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  decompose,
  remapColours,
  stegPlane,
  stegExtract,
  stegEmbed,
} from '../public/image-projects.js';
import {
  operationName,
  parameterName,
  optionName,
  categories,
  operationDescription,
} from '../public/cyberchef-i18n.js';
test('AperiSolve and StegOnline preserve their opposite plane conventions', () => {
  const pixel = Uint8ClampedArray.of(129, 64, 33, 0);
  assert.deepEqual([...decompose(pixel, 'rgb', 0)], [255, 0, 255, 255]);
  assert.deepEqual([...stegPlane(pixel, 1, 1, 'r', 0)], [0, 0, 0, 255]);
  const map = Uint8Array.from({ length: 256 }, (_, i) => 255 - i);
  assert.deepEqual([...remapColours(pixel, map)], [126, 191, 222, 0]);
  assert.deepEqual([...pixel], [129, 64, 33, 0]);
});
test('Upstream StegOnline extracts known row/column, multi-plane and bit-order vectors', async () => {
  const pixels = new Uint8ClampedArray(32);
  [...'01000001'].forEach((b, i) => (pixels[i * 4] = +b));
  const selected = { r: [0], g: [], b: [], a: [] };
  assert.deepEqual([...(await stegExtract(pixels, 2, 4, selected, 'Row', 'MSB', 'rgba'))], [65]);
  assert.deepEqual([...(await stegExtract(pixels, 2, 4, selected, 'Column', 'MSB', 'rgba'))], [9]);
  pixels.fill(2);
  selected.r = [0, 1];
  assert.deepEqual(
    [...(await stegExtract(pixels, 2, 4, selected, 'Row', 'MSB', 'rgba'))],
    [170, 170],
  );
  assert.deepEqual(
    [...(await stegExtract(pixels, 2, 4, selected, 'Row', 'LSB', 'rgba'))],
    [85, 85],
  );
  assert.deepEqual(
    [...(await stegExtract(pixels, 2, 4, selected, 'Row', 'LSB', 'rgba', false, 1))],
    [85],
  );
  assert.equal(
    (await stegExtract(pixels, 2, 4, selected, 'Row', 'MSB', 'rgba', false, 100)).length,
    0,
  );
  await assert.rejects(
    stegExtract(pixels, 2, 4, selected, 'Row', 'MSB', 'rgba', false, -1),
    /起始字节/,
  );
  assert.equal(
    (await stegExtract(pixels.slice(0, 12), 3, 1, { ...selected, r: [0] }, 'Row', 'MSB', 'rgba'))
      .length,
    0,
  );
  await assert.rejects(
    stegExtract(pixels, 2, 4, { ...selected, r: [] }, 'Row', 'MSB', 'rgba'),
    /至少选择/,
  );
});
test('16 位样本的高低位由相同坐标和通道规则读取、嵌入，预览保持相反极性', async () => {
  const data = new Uint16Array(8 * 4);
  for (let p = 0; p < 8; p++) data.set([0x8000 | (p % 2), 0, 255, 0x1234], p * 4);
  const bits = { r: [0], g: [], b: [], a: [] };
  assert.deepEqual([...(await stegExtract(data, 2, 4, bits, 'Row', 'MSB', 'rgba'))], [85]);
  assert.deepEqual([...(await stegExtract(data, 2, 4, bits, 'Column', 'MSB', 'rgba'))], [15]);
  bits.r = [0, 15];
  assert.deepEqual([...(await stegExtract(data, 2, 4, bits, 'Row', 'MSB', 'rgba'))], [187, 187]);
  assert.deepEqual([...(await stegExtract(data, 2, 4, bits, 'Row', 'LSB', 'rgba'))], [119, 119]);
  assert.deepEqual([...decompose(data, 'rgb', 15).subarray(0, 4)], [255, 0, 0, 255]);
  assert.deepEqual([...stegPlane(data, 2, 4, 'r', 15).subarray(0, 4)], [0, 0, 0, 255]);
  const packed = await stegEmbed(
    data,
    2,
    4,
    Uint8Array.of(0x80),
    bits,
    'Column',
    'LSB',
    'bgra',
    true,
  );
  assert.ok(packed instanceof Uint16Array);
  assert.deepEqual([...packed.subarray(0, 8)], [1, 0, 255, 0x1234, 0, 0, 255, 0x1234]);
  assert.deepEqual(
    [...(await stegExtract(packed, 2, 4, bits, 'Column', 'LSB', 'bgra', true))],
    [128],
  );
  assert.equal(data[0], 0x8000);
});
test('Chinese presentation covers the pinned operation and parameter catalogue without altering identifiers', async () => {
  const catalogue = JSON.parse(
    await readFile(new URL('../public/vendor/cyberchef/catalogue.json', import.meta.url), 'utf8'),
  );
  for (const [name, definition] of Object.entries(catalogue.operations)) {
    assert.match(operationName(name), /[\u3400-\u9fff]/, name);
    assert.match(operationDescription(name, definition), /[\u3400-\u9fff]/);
    for (const arg of definition.args)
      assert.match(parameterName(arg.name), /[\u3400-\u9fff]/, arg.name);
  }
  for (const category of catalogue.categories) assert.ok(categories[category.name]);
  assert.equal(optionName('Dynamic Huffman Coding'), '动态哈夫曼编码');
  assert.equal(optionName('CBC/NoPadding'), 'CBC / 无填充');
  assert.equal(catalogue.operations['AES Decrypt'].args[3].value[0].name, 'CBC');
});
