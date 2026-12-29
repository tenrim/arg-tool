import { Midi } from '../vendor/round2/midi.js';

// Tonejs/Midi 2.0.28 reads endOfTrackTicks but always encodes a zero delta
// before End of Track. This adapter only touches our own single-track export.
function finishTrack(bytes, restTicks) {
  if (!restTicks) return bytes;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let track = 0;
  for (let pos = 0; pos < bytes.length; pos += 8 + view.getUint32(pos + 4)) track = pos;
  const end = bytes.length - 4;
  if (
    view.getUint32(track) !== 0x4d54726b ||
    track + 8 + view.getUint32(track + 4) !== bytes.length ||
    view.getUint32(end) !== 0x00ff2f00 ||
    !Number.isSafeInteger(restTicks) ||
    restTicks < 0 ||
    restTicks > 0x0fffffff
  )
    throw Error('无法写入 MIDI 音轨结束时间。');
  const delta = [restTicks & 127];
  for (let n = restTicks >>> 7; n; n >>>= 7) delta.unshift(128 | (n & 127));
  const result = new Uint8Array(bytes.length + delta.length - 1);
  result.set(bytes.subarray(0, end));
  result.set(delta, end);
  result.set(bytes.subarray(end + 1), end + delta.length);
  new DataView(result.buffer).setUint32(track + 4, result.length - track - 8);
  return result;
}

export function melodyMidi(events, bpm, velocity = 0.8) {
  const file = new Midi();
  file.header.setTempo(bpm);
  const track = file.addTrack();
  // This writer stores a single byte per character.
  track.name = 'ARG Melody';
  let beat = 0,
    ticks = 0;
  for (const event of events) {
    beat += event.beats;
    const next = Math.round(beat * file.header.ppq);
    if (event.note !== 'R')
      track.addNote({ name: event.note, ticks, durationTicks: next - ticks, velocity });
    ticks = next;
  }
  return finishTrack(file.toArray(), ticks - track.durationTicks);
}

export function trackEnd(track) {
  return Math.max(track.durationTicks, track.endOfTrackTicks ?? 0);
}

export function melodySegments(track, header) {
  if (!track || (!track.notes.length && !trackEnd(track)))
    throw Error('请先选择有音符或休止的音轨。');
  const segments = [];
  let cursor = 0;
  const append = (note, end) => {
    segments.push({ note, start: header.ticksToSeconds(cursor), end: header.ticksToSeconds(end) });
    cursor = end;
  };
  for (const n of [...track.notes].sort((a, b) => a.ticks - b.ticks)) {
    if (n.ticks < cursor) throw Error('该音轨有重叠音符，请选择单声部音轨；原 MIDI 不受影响。');
    if (n.ticks > cursor) append('R', n.ticks);
    append(n.name, n.ticks + n.durationTicks);
  }
  if (trackEnd(track) > cursor) append('R', trackEnd(track));
  return segments;
}
