import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { adtsRate, mp4Rate } from '../public/media-workspace/audio-rate.js';
import { audioClip, waveRate } from '../public/media-workspace/audio-model.js';
import { wavEncode } from '../public/media.js';
import { planMedia } from '../public/video/commands.js';
import { coordinate } from '../public/round2/coordinates-engine.js';

test('度分坐标保留南纬和负零度方向，不把 S 吞作秒标记', () => {
  for (const text of ['39°54′S', '39°54′0″S', '39D54MS', '39.9S'])
    assert.equal(coordinate(text, true), -39.9, text);
  assert.equal(coordinate('-0°30′', true), -0.5);
  assert.equal(coordinate('-0°0′30″', false), -1 / 120);
  assert.equal(coordinate('0°30′S', true), -0.5);
  assert.equal(coordinate('39°54′N', true), 39.9);
  assert.equal(
    coordinate('39D54M0SN', true),
    39.9,
    'explicit ASCII second marker before the hemisphere remains supported',
  );
  assert.equal(coordinate('116°24′E', false), 116.4);
  for (const value of ['-0°30′N', '91S', '39°60′S', '39°30′E'])
    assert.throws(() => coordinate(value, true));
});

test('音频裁剪按预览时间轴取样，倒放区间不误取原音频同一位置', () => {
  const original = Float32Array.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual([...audioClip([original], 2, 1, 3)[0]], [2, 3, 4, 5]);
  assert.deepEqual([...audioClip([original], 2, 1, 3, true)[0]], [7, 6, 5, 4]);
  const result = audioClip([original, Float32Array.from(original, (x) => x + 10)], 2, 0, 1, true);
  assert.deepEqual(
    result.map((a) => [...a]),
    [
      [9, 8],
      [19, 18],
    ],
  );
  assert.deepEqual([...original], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  for (const [start, end] of [
    [0, 0],
    [-1, 1],
    [0, 6],
    [0, 0.001],
  ])
    assert.throws(() => audioClip([original], 2, start, end));
});

test('音频终点舍入到实际采样边界，多一个采样点不能静默截断', () => {
  const source = new Float32Array(48001);
  source[48000] = 0.75;
  assert.deepEqual([...audioClip([source], 48000, 1, 1.000021)[0]], [0.75]);
  assert.throws(() => audioClip([source], 48000, 1, 48002 / 48000), /片段范围/);
  assert.throws(() => audioClip([source], 48000, 1, 1.000001), /过短/);
});

test('FFmpeg 片段终点按容器微秒校验，允许浮点舍入和短音轨，不允许越界补零', () => {
  const audio = { index: 0, codec_type: 'audio', sample_fmt: 's16', sample_rate: '8000' };
  const meta = { format: { duration: '0.200000' }, streams: [audio] };
  const clip = (start, duration) => ({
    mode: 'audio',
    track: '1',
    audioFormat: 'wav',
    range: 'clip',
    start,
    duration,
  });
  assert.doesNotThrow(() => planMedia(clip(0.1, 0.1), meta));
  for (const [start, duration] of [
    [0.1, 0.100001],
    [0.1, 0.100125],
    [0.1, 0.19],
    [0, 0.3],
  ])
    assert.throws(() => planMedia(clip(start, duration), meta), /片段终点超出媒体时长/);
  const longer = {
    format: { duration: '0.300000' },
    streams: [{ ...audio, start_time: '0.050000', duration: '0.150000' }],
  };
  assert.doesNotThrow(() => planMedia(clip(0.1, 0.2), longer));
  assert.doesNotThrow(() => planMedia(clip(0, 1), { streams: [audio] }));
  assert.throws(
    () => planMedia({ ...clip(0.1, 0.200001), mode: 'native', format: 'wav' }, longer),
    /片段终点超出媒体时长/,
  );
});

test('音频采样率读取跳过带填充的扩展块，未确认的头部不猜测采样率', () => {
  const plain = Buffer.from(wavEncode([Float32Array.of(1, -1)], 192000));
  assert.equal(waveRate(plain), 192000);
  const padded = Buffer.concat([
    plain.subarray(0, 12),
    Buffer.from('4a554e4b0300000061626300', 'hex'),
    plain.subarray(12),
  ]);
  padded.writeUInt32LE(padded.length - 8, 4);
  assert.equal(waveRate(padded), 192000);
  assert.equal(waveRate(padded.subarray(0, 34)), null);
  padded.writeUInt32LE(0xfffffff0, 16);
  assert.equal(waveRate(padded), null);
  assert.equal(waveRate(new Uint8Array(10)), null);
});

test('AAC 按真实音轨和编码配置判定采样率，矛盾、SBR 和破损头部都不误认', async () => {
  const source = await readFile(new URL('./fixtures/hunt-video.mp4', import.meta.url));
  assert.equal(mp4Rate(source), 44100);
  const audio = source.indexOf('mp4a'),
    extension = source.indexOf(Buffer.from('120856e500', 'hex'), source.indexOf('esds'));
  assert(audio > 0 && extension > audio);
  const altered = Buffer.from(source);
  altered[extension + 4] = 0x80; // SBR present
  assert.equal(mp4Rate(altered), null);
  altered[extension + 4] = 0;
  altered.writeUInt16BE(48000, audio + 28);
  assert.equal(mp4Rate(altered), null);
  altered.writeUInt32BE(0xffffffff, audio - 4);
  assert.equal(mp4Rate(altered), null);
  assert.equal(mp4Rate(source.subarray(0, extension)), null);
  assert.equal(await adtsRate(Buffer.from('fff150', 'hex')), null);
});
