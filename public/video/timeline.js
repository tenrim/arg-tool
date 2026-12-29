// Only consume the canonical SRT emitted by the bundled FFmpeg encoder.
function milliseconds(stamp) {
  const [h, m, s, ms] = stamp.split(/[:,]/).map(Number);
  return ((h * 60 + m) * 60 + s) * 1000 + ms;
}

function timestamp(ms) {
  const pad = (value, width = 2) => String(Math.floor(value)).padStart(width, '0');
  return `${pad(ms / 3600000)}:${pad((ms / 60000) % 60)}:${pad((ms / 1000) % 60)},${pad(ms % 1000, 3)}`;
}

export function clipSubtitles(bytes, { start, length }) {
  const from = Math.round(start * 1000),
    to = Math.round((start + length) * 1000),
    source = new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/\r\n?/g, '\n'),
    result = [];
  const cues = source.split(/\n\n(?=\d+\n\d+:\d{2}:\d{2},\d{3} --> )/);
  for (const cue of cues) {
    if (!cue.trim()) continue;
    const match =
      /^\d+\n(\d+:\d{2}:\d{2},\d{3}) --> (\d+:\d{2}:\d{2},\d{3})([^\n]*)\n([\s\S]*)$/.exec(cue);
    if (!match) throw Error('无法读取字幕时间，未输出不完整片段。');
    const left = Math.max(from, milliseconds(match[1])),
      right = Math.min(to, milliseconds(match[2]));
    if (left >= right) continue;
    result.push(
      `${result.length + 1}\n${timestamp(left - from)} --> ${timestamp(right - from)}${match[3]}\n${match[4].replace(/\n+$/, '')}\n\n`,
    );
  }
  if (!result.length) throw Error('所选时间范围没有文字字幕，请调整时间范围。');
  return new TextEncoder().encode(result.join(''));
}

const micros = (seconds) => Math.round(seconds * 1e6);

// The bundled ffprobe retains show_streams/show_format across calls. Read
// only identified frame rows and keep their decoder order, including B frames.
export function readFrameTable(csv, origin) {
  const tracks = new Map();
  for (const row of csv.split('\n')) {
    if (!row.startsWith('frame,')) continue;
    const [, id, stamp, duration] = row.split(',', 4),
      index = Number(id),
      pts = micros(Number(stamp) - origin);
    if (!tracks.has(index)) tracks.set(index, { times: [], contiguous: true });
    const track = tracks.get(index);
    if (!Number.isSafeInteger(pts) || pts <= track.times.at(-1))
      throw Error('视频帧时间戳缺失或次序异常，无法确定画面显示区间。');
    if (track.times.length && track.times.at(-1) + track.lastDuration !== pts)
      track.contiguous = false;
    track.times.push(pts);
    track.lastDuration = micros(Number(duration));
  }
  return tracks;
}

// Return the first frame whose timestamp is at least target.
function lowerBound(times, target) {
  let low = 0,
    high = times.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (times[mid] < target) low = mid + 1;
    else high = mid;
  }
  return low;
}

// FFmpeg's reverse filter reverses pixels but reuses the *forward* PTS.
// Group regular runs, then index irregular ones with a balanced expression.
function reverseTimes(times, first, limit, end) {
  // A rational CFR such as 30000/1001 alternates between two rounded
  // microsecond steps. Keep one expression when every timestamp agrees.
  const count = limit - first;
  const span = end - times[first];
  let uniform = true;
  for (let n = 1; n < count; n++) {
    if (end - times[limit - n] !== Math.round((n * span) / count)) {
      uniform = false;
      break;
    }
  }
  if (uniform) return `round(N*${span}/${count})`;
  const runs = [];
  let last = 0;
  for (let n = 1; n < count; n++) {
    const value = end - times[limit - n],
      step = value - last;
    if (runs.at(-1)?.step !== step) runs.push({ n: n - 1, value: last, step });
    last = value;
  }
  function expression(from, to) {
    if (to - from === 1) {
      const { value, n, step } = runs[from];
      return `${value}+(N-${n})*${step}`;
    }
    const mid = Math.floor((from + to) / 2);
    return `if(lt(N,${runs[mid].n}),${expression(from, mid)},${expression(mid, to)})`;
  }
  return expression(0, runs.length);
}

export function frameOptions(table, timing, mkv) {
  const { start, length, streams, speed = 1, reverse = false, filter } = timing;
  return streams.flatMap(({ index, end: streamEnd }, outputIndex) => {
    const track = table.get(index);
    if (!track?.times.length) throw Error(`视频轨 #${index} 没有可定位的画面。`);
    const { times, lastDuration } = track,
      left = micros(start),
      last = times.at(-1),
      end =
        Number.isFinite(streamEnd) && micros(streamEnd) > last
          ? micros(streamEnd)
          : last + lastDuration,
      right = Number.isFinite(length) ? Math.min(micros(start + length), end) : end;
    if (!Number.isSafeInteger(right) || right <= left || right <= times[0])
      throw Error('所选区间没有视频画面，请调整时间范围。');
    // Frame i covers [PTS[i], PTS[i+1]). The start can fall well inside a
    // held image. The first frame at the right boundary must stay excluded.
    const first = Math.max(0, lowerBound(times, left + 1) - 1),
      limit = lowerBound(times, right),
      origin = timing.normalize ? Math.max(left, times[first]) : left,
      tail = reverse
        ? Math.min(right, times[first + 1] ?? right) - origin
        : Math.round((right - origin) / speed) -
          Math.round(Math.max(0, times[limit - 1] - origin) / speed);
    // A prefix can be copied intact only when the packets are in display
    // order and the previous packet really ends at the requested boundary.
    if (timing.copyOnBoundary && track.contiguous && times[limit] === right)
      return ['-c:v', 'copy'];
    if (tail < 1) throw Error('所选画面的显示时间过短，无法可靠导出。');
    const pts = reverse
        ? reverseTimes(times, first, limit, right)
        : `round(max(0,PTS-STARTPTS+(${times[first] - origin}))/${speed})`,
      chain = [
        `trim=start_frame=${first}:end_frame=${limit}`,
        'settb=AVTB',
        reverse && 'reverse',
        `setpts='${pts}'`,
        filter,
      ].filter(Boolean);
    // The last frame has no next PTS. Supply its actual duration instead
    // of letting the muxer extrapolate the input's average frame rate.
    const spec = `:v:${outputIndex}`;
    return [
      ...(timing.clipCodec || []),
      `-filter${spec}`,
      chain.join(','),
      `-enc_time_base${spec}`,
      '1:1000000',
      `-fps_mode${spec}`,
      'vfr',
      ...(mkv
        ? [`-r${spec}`, `1000000/${tail}`]
        : [`-bsf${spec}`, `setts=duration='if(eq(N,${limit - first - 1}),${tail},DURATION)'`]),
    ];
  });
}
