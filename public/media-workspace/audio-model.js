// Walk chunk boundaries (including odd-byte padding), not just byte 24.
// The pinned spectrum metadata reader limits rates to 96 kHz, so WAV needs
// its own header path to retain valid higher-rate PCM for analysis.
export function waveRate(bytes) {
  if (bytes.byteLength < 12) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0) !== 0x52494646 || view.getUint32(8) !== 0x57415645) return null;
  for (let at = 12; at + 8 <= view.byteLength;) {
    const length = view.getUint32(at + 4, true);
    if (at + 8 + length > view.byteLength) return null;
    if (view.getUint32(at) === 0x666d7420) {
      if (length < 16) return null;
      return view.getUint32(at + 12, true) || null;
    }
    at += 8 + length + (length % 2);
  }
  return null;
}

// The editor and WAV exporter must agree on the actual sample interval.
// A displayed fractional duration can round to the last sample boundary,
// but a full extra sample must never be silently dropped.
export function audioClipBounds(length, rate, start, end) {
  const first = Math.round(start * rate),
    last = Math.round(end * rate);
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    end <= start ||
    last > length
  )
    return { error: '片段范围必须在音频时长内，且终点晚于起点。' };
  if (last <= first) return { error: '片段过短，请至少选择一个采样点。' };
  return { first, last };
}

// PCM views and clip ranges follow the audible preview timeline.
export function audioClip(channels, rate, start, end, reversed = false) {
  const length = channels[0]?.length || 0;
  const { first, last, error } = audioClipBounds(length, rate, start, end);
  if (error) throw Error(error);
  return channels.map((channel) =>
    reversed ? channel.slice(length - last, length - first).reverse() : channel.slice(first, last),
  );
}
