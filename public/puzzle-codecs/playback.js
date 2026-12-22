import { wavEncode } from '../media.js';
import { requireCodec } from './bits.js';

export function melodyBytes(midi, tempo = 180) {
  const rate = 22050;
  requireCodec(
    Number.isFinite(+tempo) && +tempo >= 40 && +tempo <= 600,
    '速度范围为每分钟 40～600 个音。',
  );
  const frames = Math.round((rate * 60) / tempo);
  requireCodec(frames * midi.length <= rate * 300, '音频超过五分钟，请提高播放速度或分段试听。');
  const samples = new Float32Array(frames * midi.length);
  midi.forEach((pitch, index) => {
    if (pitch === -1) return;
    const step = (Math.PI * 2 * 440 * 2 ** ((pitch - 69) / 12)) / rate;
    for (let i = 0; i < frames; i++) {
      const envelope = Math.min(1, i / 120, (frames - i - 1) / 320) * Math.exp((-1.6 * i) / frames);
      samples[index * frames + i] = 0.52 * envelope * Math.sin(step * i);
    }
  });
  return wavEncode([samples], rate);
}
