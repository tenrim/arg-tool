import { SSTV_MODES } from './modes.js';
import { mean, findHeader, syncPulses, avtStart, hasCarrier } from './signal.js';

function visModes(code) {
  return SSTV_MODES.filter((mode) => {
    if (mode.vis === null) return false;
    if (mode.order === 'Y' && mode.vis < 32) return Math.abs(code - mode.vis) <= 1;
    return code === mode.vis;
  });
}
function spacing(marks, mode) {
  const distances = [];
  const stride = mode.subsync ? 3 : 1;
  for (let i = stride; i < marks.length; i++) {
    const d = marks[i].start - marks[i - stride].start;
    if (Math.abs(d - mode.period) < mode.period * 0.017) distances.push(d);
  }
  if (!distances.length) return mode.period;
  distances.sort((a, b) => a - b);
  return distances[Math.floor(distances.length / 2)];
}

function hasAlternation(signal, marks, mode, shift) {
  const offset = mode.sync + mode.porch + mode.times[0] + mode.gap * 0.36;
  let previous = 0,
    match = 0;
  for (const mark of marks.slice(0, 12)) {
    const value = mean(signal, mark.end - mode.sync + offset, 1.2) - shift - 1900;
    if (Math.abs(value) > 270 && value * previous < 0) match++;
    previous = value;
  }
  return match >= 4;
}

// First require a continuous run, then follow its clock in both directions.
// A missed sync can leave valid image data on either side. Never bridge a
// silent break between recordings merely because it spans an integral row.
function pulseTrain(signal, list, mode, minimum) {
  const stride = mode.subsync ? 3 : 1;
  const period = mode.period / stride;
  const tolerance = Math.max(0.6, period * 0.006);
  const marks = list.filter((m) => Math.abs(m.duration - mode.sync) < 2.2);
  let streak = 0,
    longest = 0,
    first = 0;
  for (let i = 1; i < marks.length; i++) {
    if (Math.abs(marks[i].start - marks[i - 1].start - period) < tolerance) {
      streak++;
      if (streak > longest) {
        first = i - streak;
        longest = streak;
      }
    } else streak = 0;
  }
  if (longest < minimum) return null;
  let last = first + longest;
  const measured = spacing(marks.slice(first, last + 1), mode) / stride;
  const sameTrain = (a, b) => {
    const delta = b.start - a.start;
    const steps = Math.round(delta / measured);
    if (steps < 1 || steps > 6 || Math.abs(delta - steps * measured) > tolerance * steps)
      return false;
    for (let i = 1; i < steps; i++)
      if (!hasCarrier(signal, a.start + (i + 0.5) * measured)) return false;
    return true;
  };
  while (first > 0 && sameTrain(marks[first - 1], marks[first])) first--;
  while (last + 1 < marks.length && sameTrain(marks[last], marks[last + 1])) last++;
  return marks.slice(first, last + 1);
}

function infer(signal, list, narrow, shift) {
  let best;
  for (const mode of SSTV_MODES) {
    if (mode.avt || mode.fields || !!mode.narrow !== narrow) continue;
    const period = mode.period / (mode.subsync ? 3 : 1);
    const marks = pulseTrain(signal, list, mode, 5);
    if (!marks) continue;
    const duration = (marks.at(-1).start - marks[0].start + period) / mode.period;
    let score =
      Math.min(marks.length - 1, 20) -
      (Math.abs(spacing(marks, mode) - mode.period) / period) * 150;
    score -= Math.min(5, Math.abs(duration - mode.height / mode.rows) / 10);
    if (mode.order === 'YC') score += hasAlternation(signal, marks, mode, shift) ? 8 : -8;
    if (!best || score > best.score) best = { mode, score, start: marks[0].start };
  }
  return best;
}

function synchronize(signal, mode, all, start, shift, withHeader) {
  const initial = mode.scottie ? 2 * (mode.times[0] + mode.gap) : 0;
  const min = withHeader ? start + initial - 8 : start - 2;
  const marks = all.filter(
    (m) => m.end >= min && Math.abs(m.duration - mode.sync) < Math.max(2.4, mode.sync * 0.24),
  );
  const period = spacing(marks, mode);
  if (mode.id === 'BW8' && marks.length > 5 && marks[3].duration > 6.6)
    mode = { ...mode, sync: 7, porch: 0, times: [59.9] };
  const limit = mode.height / mode.rows + (mode.id === 'FAX480' ? 20 : 0);
  const near = marks.find((m) => m.start >= min && m.start < min + period * 1.35);
  let predicted = withHeader ? start + initial : marks[0]?.start;
  if (mode.id === 'FAX480' && near === undefined && marks.length) predicted = marks[0].start;
  if (!Number.isFinite(predicted)) return null;
  if (!withHeader && mode.scottie) {
    // The optional initial pulse precedes green. Only the regular pulses
    // between blue and red lie on the row clock, even after a long lead-in.
    predicted = pulseTrain(signal, marks, mode, 2)?.[0].start ?? predicted;
  }
  if (
    near &&
    withHeader &&
    near.start - predicted > period * 0.7 &&
    near.start - predicted < period * 1.3
  )
    predicted = near.start - period;
  const points = [];
  let index = 0,
    hits = 0,
    missed = 0;
  const tolerance = Math.max(3, Math.min(14, period * 0.04));
  for (let i = 0; i < limit && predicted < signal.duration; i++) {
    while (index < marks.length && marks[index].start < predicted - tolerance) index++;
    const mark = marks[index];
    let actual = predicted;
    if (mark && Math.abs(mark.start - predicted) <= tolerance) {
      actual = mark.start;
      hits++;
      index++;
      missed = 0;
    } else if (!hasCarrier(signal, predicted + period / 2) || ++missed > 5) break;
    points.push(actual);
    predicted = actual + period;
  }
  // Interpolate isolated lost syncs only between real pulses. A silent tail
  // after a truncated transmission must not become extra black image lines.
  points.length -= Math.min(5, missed);
  if (hits < 3 || hits < points.length * 0.55) return null;
  // Use a short local regression to follow clock drift without row jitter.
  const anchors = points.map((time, i) => {
    const from = Math.max(0, i - 4),
      to = Math.min(points.length - 1, i + 4);
    let delta = 0;
    for (let k = from; k <= to; k++) delta += points[k] - time - (k - i) * period;
    return time + delta / (to - from + 1);
  });
  if (mode.id === 'FAX480') {
    // Some senders omit phasing entirely. Do not crop a 480-line picture
    // merely because there are more pulses in the next transmission.
    const whiteLead =
      anchors.length > 20 &&
      anchors.slice(0, 20).every((t) => mean(signal, t + 135, 238) - shift > 2280);
    if (
      whiteLead &&
      (anchors.length > 480 ||
        (anchors.length < 480 && mean(signal, anchors[20] + 135, 238) - shift < 2280))
    )
      anchors.splice(0, 20);
    anchors.length = Math.min(480, anchors.length);
  }
  if (mode.order === 'YC' && anchors.length > 1) {
    const marker = mode.sync + mode.porch + mode.times[0] + mode.gap * 0.35;
    // A cropped Robot recording can start with a blue-difference line.
    if (
      mean(signal, anchors[0] + marker, 1) - shift > 2100 &&
      mean(signal, anchors[1] + marker, 1) - shift < 1700
    )
      anchors.shift();
  }
  return { mode, anchors, period };
}

// A forced scan is a preview at the specified line rate, not a positive
// identification. Do not present silence or a single carrier as an image.
function fixedScan(signal, mode, start, shift) {
  const { f, perMs } = signal;
  const lo = Math.round(start * perMs);
  const end = Math.min(
    f.length,
    lo + Math.round(((mode.period * mode.height) / mode.rows) * perMs),
  );
  // Ignore isolated edge transients at the onset of a carrier.
  const bins = new Uint32Array(101);
  let min = Infinity,
    max = -Infinity,
    count = 0;
  for (let i = lo; i < end; i += Math.max(1, Math.round(perMs))) {
    const hz = f[i] - shift;
    if (hz < 1400 || hz > 2400) continue;
    count++;
    const bin = Math.round((hz - 1400) / 10);
    if (++bins[bin] < 5) continue;
    min = Math.min(min, bin);
    max = Math.max(max, bin);
  }
  if (count < 20 || max - min < 4)
    throw Error('未检测到可用的图像音调或行同步，请检查起点和声道。');
  const origin = start + (mode.scottie ? 2 * (mode.times[0] + mode.gap) : 0);
  const anchors = Array.from(
    { length: mode.height / mode.rows },
    (_, i) => origin + i * mode.period,
  );
  return {
    mode,
    anchors,
    period: mode.period,
    shift,
    estimated: true,
    via: mode.avt ? '未锁定倒计时同步字，按固定行长试绘' : '未锁定行同步，按固定行长试绘',
  };
}

export function lockSignal(signal, selected = 'auto') {
  const manual = selected !== 'auto';
  const header = findHeader(signal);
  const shift = header?.shift ?? 0;
  const choices = !manual && header ? visModes(header.code) : [];
  let mode = manual ? SSTV_MODES.find((m) => m.id === selected) : choices[0];
  if (manual && !mode) throw Error('未知的 SSTV 制式。');
  if (!manual && header && !mode) {
    const known = {
      41: 'Martin HQ1',
      42: 'Martin HQ2',
      86: 'Vester Color FAX',
      90: 'Kenwood FAST FM',
      100: 'Proskan J120',
    }[header.code];
    if (known && !header.badParity)
      throw Error('已识别 ' + known + '（VIS ' + header.code + '），暂不支持还原此制式。');
    if (!header.badParity) throw Error('暂不支持此 SSTV 制式（VIS ' + header.code + '）。');
  }
  let start = header?.start ?? 0;
  const cache = new Map();
  const pulses = (narrow) => {
    if (!cache.has(!!narrow)) cache.set(!!narrow, syncPulses(signal, narrow, shift));
    return cache.get(!!narrow);
  };
  const avt = manual ? (mode.avt ? mode : null) : choices.find((m) => m.avt);
  if (avt) {
    const first = avtStart(signal, header, avt);
    if (first !== null) {
      const anchors = Array.from({ length: avt.height }, (_, i) => first + i * avt.period);
      return {
        mode: avt,
        anchors,
        period: avt.period,
        shift,
        via: manual ? '手动制式 · AVT 同步字' : 'AVT 同步字',
      };
    }
    if (manual) return fixedScan(signal, mode, start, shift);
    if (mode.avt && !header.badParity)
      throw Error('未检测到 AVT 倒计时同步字，请保留图像前的数字头。');
  }
  if (!mode || (!manual && header?.badParity)) {
    const guess =
      infer(signal, pulses(false), false, shift) ?? infer(signal, pulses(true), true, shift);
    if (!guess)
      throw Error(
        header
          ? 'VIS 校验失败且行同步不足，请指定制式。'
          : '未检测到稳定的 SSTV 信号，请检查声道，或手动指定制式。',
      );
    mode = guess.mode;
    // The VIS stop bit can merge with the first sync pulse. Its end is
    // still a timing reference when the data bits have failed parity.
    const first = (header?.start ?? 0) + (mode.scottie ? 2 * (mode.times[0] + mode.gap) : 0);
    start =
      header && Math.abs(guess.start - first - mode.period) < Math.max(3, mode.period * 0.01)
        ? header.start
        : guess.start;
  }
  const withHeader = !!header && start === header.start;
  const lock = synchronize(signal, mode, pulses(mode.narrow), start, shift, withHeader);
  if (!lock) {
    if (manual) return fixedScan(signal, mode, start, shift);
    throw Error('未检测到与 ' + mode.name + ' 一致的连续行同步。请核对制式、声道或录音起点。');
  }
  return {
    ...lock,
    shift,
    via: manual
      ? '手动制式'
      : withHeader && !header.badParity
        ? 'VIS ' + header.code
        : '行同步推测',
  };
}
