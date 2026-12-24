// Continuous-phase PCM, with the clock rounded only at absolute boundaries.
export function waveform(sampleRate, seconds, offset = 0) {
  const samples = new Float32Array(Math.ceil(sampleRate * seconds));
  let phase = 0,
    time = 0,
    i = 0;
  function tone(hz, ms) {
    time += ms;
    const end = Math.round((time * sampleRate) / 1000);
    if (end > samples.length) throw Error('Fixture exceeds buffer');
    const step = (2 * Math.PI * (hz + offset)) / sampleRate;
    while (i < end) {
      phase += step;
      samples[i++] = hz ? Math.sin(phase) * 0.45 : 0;
    }
  }
  function header(vis) {
    tone(1900, 300);
    if (vis > 65535) {
      tone(2100, 100);
      tone(1900, 22);
      for (let j = 0; j < 24; j++) tone((vis >> j) & 1 ? 1900 : 2100, 22);
      return;
    }
    tone(1200, 10);
    tone(1900, 300);
    tone(1200, 30);
    let parity = 0;
    const count = vis > 127 ? 16 : 7;
    for (let j = 0; j < count; j++) {
      const bit = (vis >> j) & 1;
      parity ^= bit;
      tone(bit ? 1100 : 1300, 30);
    }
    if (count === 7) tone(parity ? 1100 : 1300, 30);
    tone(1200, 30);
  }
  return { tone, header, pcm: () => ({ samples: samples.subarray(0, i), sampleRate }) };
}

// Independent Robot 36 frame, red left and blue right, with slightly fast
// line timing. Do not derive these constants from the receiver.
export function robot36(sampleRate = 48000, offset = 0) {
  const { tone, header, pcm } = waveform(sampleRate, 38, offset);
  tone(0, 33);
  header(8);
  for (let y = 0; y < 240; y++) {
    tone(1200, 9);
    tone(1500, 3);
    tone(1738, 44);
    tone(1591, 44);
    tone(y % 2 ? 2300 : 1500, 4.5);
    tone(1900, 1.5);
    tone(y % 2 ? 1767 : 2300, 22);
    tone(y % 2 ? 2300 : 1835, 21.98);
  }
  return pcm();
}
