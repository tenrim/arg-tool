// Assemble commands for the bundled FFmpeg, never implement media algorithms here.
export const EDIT_MODES = [
  ['concat', '音视频拼接'],
  ['replace-audio', '替换视频音轨'],
  ['crop', '画面裁切'],
  ['detect', '异常片段检测'],
  ['segments', '多时间段导出'],
  ['sync', '音画同步调整'],
  ['channels', '声道拆分与重组'],
];
export const MULTI_MODES = ['concat', 'replace-audio', 'channels'];
export const MKV_CLIP_CODEC = ['-c:v', 'libx264', '-preset', 'ultrafast', '-qp', '0'];
const videoCodec = ['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p'];
const layouts = ['mono', 'stereo', '2.1', 'quad', '5.0', '5.1', '6.1', '7.1'];
// ffprobe reports 24-bit PCM as s32 with 24 useful bits. A compressed
// stream's bits_per_sample (e.g. 4-bit ADPCM) is not its decoded precision.
export function pcmCodec(stream) {
  const sample = stream.sample_fmt?.replace(/p$/, '');
  if (sample === 'flt') return 'pcm_f32le';
  if (sample === 'dbl') return 'pcm_f64le';
  const decoded = Number(sample?.match(/\d+/)?.[0]);
  const raw = Number(stream.bits_per_raw_sample);
  const pcm24 = /^pcm_[su]24/.test(stream.codec_name);
  const bits =
    decoded === 32 && (raw === 24 || pcm24)
      ? 24
      : decoded || raw || Number(stream.bits_per_sample) || 32;
  if (bits <= 8) return 'pcm_u8';
  if (bits <= 16) return 'pcm_s16le';
  if (bits <= 24) return 'pcm_s24le';
  if (bits <= 32) return 'pcm_s32le';
  throw Error('当前核心无法按此位深导出 PCM，请用完整原音轨 MKA 保留编码。');
}
// Times on the same playback clock as FFmpeg's normal input seeking.
// MOV stream.duration is a length. Matroska's DURATION tag is an end timestamp.
export function streamRange(meta, stream) {
  const origin = Number(meta.format?.start_time) || 0;
  const first = Number(stream?.start_time);
  const start = Number.isFinite(first) ? first - origin : 0;
  const tag = stream?.tags?.DURATION || stream?.tags?.duration;
  const parts = /^\d+:\d+:\d+(?:\.\d+)?$/.test(tag || '') ? tag.split(':').map(Number) : [];
  const direct = Number(stream?.duration);
  const end =
    Number.isFinite(direct) && direct > 0
      ? start + direct
      : parts.length === 3
        ? parts[0] * 3600 + parts[1] * 60 + parts[2] - origin
        : Number(meta.format?.duration);
  return { start, end };
}

function displaySize(raw, cropping = false) {
  const rotation = Number(
    raw.side_data_list?.find((s) => s.rotation !== undefined)?.rotation ?? raw.tags?.rotate ?? 0,
  );
  if (cropping && (!Number.isFinite(rotation) || rotation % 90))
    throw Error('此视频带非直角旋转信息，请先规范画面方向再裁切。');
  return Math.abs(rotation % 180) === 90 ? { width: raw.height, height: raw.width } : raw;
}

// Keep each stream's original PTS relative to the video or requested interval.
// Resetting PTS to the first audio packet would discard intentional leading silence.
export function alignAudio(duration, offset = 0) {
  const shift = offset ? `asetpts=PTS-(${offset})/TB,` : '';
  const limit = Number.isFinite(duration) ? `,apad,atrim=duration=${duration}` : '';
  return `${shift}aresample=async=1:first_pts=0${limit}`;
}

export function audioCut(meta, stream, start, length, packetCopy = false) {
  const range = streamRange(meta, stream);
  if (start + length <= range.start || start >= range.end)
    throw Error(`所选区间与音轨 #${stream.index} 没有重叠，请调整时间范围。`);
  return packetCopy ? [] : ['-af', alignAudio(length)];
}

export function planEditing(o, metadata, numeric) {
  const metas = metadata.inputs || [metadata];
  const names = metas.map((_, i) => (i ? `input-${i + 1}` : 'input'));
  const streams = (i, type) => metas[i].streams.filter((s) => s.codec_type === type);
  const video = (i = 0) => {
    const s = streams(i, 'video')[0];
    if (!s) throw Error(`第 ${i + 1} 个文件没有视频轨。`);
    return s;
  };
  const audio = (i = 0) => {
    const tracks = streams(i, 'audio');
    if (!tracks.length) throw Error(`第 ${i + 1} 个文件没有音轨。`);
    const index = numeric(o['edit-track'] ?? 1, '音轨序号', 1, tracks.length, true);
    if (!tracks[index - 1]) throw Error(`第 ${i + 1} 个文件没有所选音轨。`);
    return tracks[index - 1];
  };
  const length = (i = 0, stream) => {
    const { start, end } = streamRange(metas[i], stream);
    const value = end - start;
    if (!Number.isFinite(value) || value <= 0) throw Error(`无法确定第 ${i + 1} 个文件时长。`);
    return value;
  };
  const one = () => {
    if (metas.length !== 1) throw Error('此操作请选择一个媒体文件。');
  };
  const inputs = names.flatMap((n) => ['-i', n]);
  const job = (args, name, prefix = inputs) => ({
    args: ['-protocol_whitelist', 'file,pipe', ...prefix, ...args, ...(name ? [name] : [])],
    name,
  });
  const num = (key, title, min, max, fallback, integer = false) =>
    numeric(o[key] ?? fallback, title, min, max, integer);
  if (o.mode === 'crop') {
    one();
    const v = displaySize(video(), true);
    const x = num('crop-x', '左边距', 0, v.width - 1, 0, true),
      y = num('crop-y', '上边距', 0, v.height - 1, 0, true),
      w = num('crop-width', '裁切宽度', 0, v.width, 0, true) || v.width - x,
      h = num('crop-height', '裁切高度', 0, v.height, 0, true) || v.height - y;
    if (x + w > v.width || y + h > v.height) throw Error('裁切矩形超出原画面。');
    if (w % 2 || h % 2) throw Error('H.264 输出宽高须为偶数；请明确调整裁切尺寸。');
    return [
      job(
        [
          '-map',
          '0:v:0',
          '-map',
          '0:a?',
          '-vf',
          `crop=${w}:${h}:${x}:${y}:exact=1`,
          ...videoCodec,
          '-c:a',
          'aac',
        ],
        'cropped.mp4',
      ),
    ];
  }
  if (o.mode === 'segments') {
    one();
    const rows = String(o.segments ?? '')
      .trim()
      .split(/\r?\n/);
    if (!rows[0] || rows.length > 100) throw Error('请填写 1–100 行区间，每行“起点,终点”（秒）。');
    const isAudio = o['segment-kind'] === 'audio';
    const selected = isAudio ? audio() : video();
    const range = streamRange(metas[0], selected);
    const limit = isAudio ? Number(metas[0].format?.duration) || range.end : range.end;
    if (!Number.isFinite(limit) || limit <= 0) throw Error('无法确定文件时长。');
    return rows.map((row, i) => {
      const parts = row.trim().split(/[,，\s]+/);
      if (parts.length !== 2) throw Error(`第 ${i + 1} 行须为两个秒数：起点,终点。`);
      const start = numeric(parts[0], `第 ${i + 1} 行起点`, 0, limit),
        end = numeric(parts[1], `第 ${i + 1} 行终点`, 0, limit);
      if (end <= start) throw Error(`第 ${i + 1} 行终点须大于起点。`);
      if (end <= range.start || start >= range.end)
        throw Error(`第 ${i + 1} 行与所选${isAudio ? '音' : '视频'}轨没有重叠，请调整时间范围。`);
      const segment = job(
        isAudio
          ? [
              '-map',
              `0:${selected.index}`,
              '-af',
              alignAudio(end - start),
              '-c:a',
              pcmCodec(selected),
            ]
          : [
              '-map',
              '0:v:0',
              '-map',
              '0:a?',
              ...(streams(0, 'audio').length ? ['-af', alignAudio(end - start, start)] : []),
              ...videoCodec,
              '-c:a',
              'aac',
            ],
        `segment-${String(i + 1).padStart(3, '0')}.${isAudio ? 'wav' : 'mp4'}`,
        isAudio ? ['-ss', String(start), '-t', String(end - start), '-i', 'input'] : inputs,
      );
      if (!isAudio)
        segment.timing = {
          start,
          length: end - start,
          streams: [{ index: selected.index, end: range.end }],
        };
      return segment;
    });
  }
  if (o.mode === 'sync') {
    one();
    const v = video(),
      a = audio(),
      duration = length(0, v),
      { end } = streamRange(metas[0], v),
      offset = num('offset', '声音偏移 / 毫秒', -duration * 1000 + 1, duration * 1000 - 1, 0);
    // FFmpeg already subtracts the container start time. Move the audio
    // PTS relative to that common origin, including an existing track delay.
    const shift = `asetpts=PTS+(${offset})/1000/TB,aresample=async=1:first_pts=0`;
    return [
      job(
        [
          '-map',
          '0:v:0',
          '-map',
          `0:${a.index}`,
          '-c:v',
          'copy',
          '-af',
          `${shift},apad,atrim=duration=${end}`,
          '-c:a',
          pcmCodec(a),
          '-t',
          String(end),
        ],
        'synchronized.mkv',
      ),
    ];
  }
  if (o.mode === 'replace-audio') {
    if (metas.length !== 2) throw Error('请选择两个文件：第一项视频，第二项替换用音频。');
    const v = video(),
      a = audio(1),
      policy = o['audio-length'] || 'video';
    if (!['video', 'shortest', 'loop'].includes(policy)) throw Error('未知的音轨时长策略。');
    // The video keeps its start offset. The replacement track starts at
    // container time zero, so its cutoff is the video's end, not its length.
    const { start, end } = streamRange(metas[0], v);
    if (!Number.isFinite(end) || end <= start) throw Error('无法确定视频结束时间。');
    const duration = policy === 'shortest' ? Math.min(end, length(1, a)) : end;
    if (duration <= start) throw Error('替换声音在首帧之前结束，截到较短长度后没有视频画面。');
    const source =
      policy === 'loop' ? ['-i', 'input', '-stream_loop', '-1', '-i', 'input-2'] : inputs;
    const shorten = duration < end;
    const replacement = job(
      [
        '-map',
        '0:v:0',
        '-map',
        `1:${a.index}`,
        ...(shorten ? ['-map_chapters', '-1'] : ['-c:v', 'copy']),
        '-af',
        `asetpts=PTS-STARTPTS,apad,atrim=duration=${duration}`,
        '-c:a',
        pcmCodec(a),
        '-t',
        String(duration),
      ],
      'replaced-audio.mkv',
      source,
    );
    // With B frames a packet's decoding time can precede its display time.
    // A packet cutoff alone can therefore include pictures beyond the end.
    if (shorten)
      replacement.timing = {
        start: 0,
        length: duration,
        streams: [{ index: v.index, end }],
        copyOnBoundary: v.has_b_frames === 0,
        clipCodec: MKV_CLIP_CODEC,
      };
    return [replacement];
  }
  if (o.mode === 'concat') {
    if (metas.length < 2 || metas.length > 20) throw Error('拼接需要 2–20 个文件。');
    const isAudio = o['concat-kind'] === 'audio',
      filters = [],
      labels = [];
    const v = isAudio ? null : displaySize(video());
    const w = v ? Math.ceil(v.width / 2) * 2 : 0,
      h = v ? Math.ceil(v.height / 2) * 2 : 0;
    metas.forEach((_, i) => {
      const duration = length(i, isAudio ? audio(i) : video(i));
      if (!isAudio) {
        video(i);
        filters.push(
          `[${i}:v:0]setpts=PTS-STARTPTS,scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30[v${i}]`,
        );
        labels.push(`[v${i}]`);
      }
      if (streams(i, 'audio').length) {
        const a = audio(i);
        const origin = streamRange(metas[i], isAudio ? a : video(i)).start;
        filters.push(
          `[${i}:${a.index}]${alignAudio(duration, origin)},aresample=48000,aformat=channel_layouts=stereo[a${i}]`,
        );
      } else if (!isAudio)
        filters.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${duration}[a${i}]`);
      else throw Error(`第 ${i + 1} 个文件没有音轨。`);
      labels.push(`[a${i}]`);
    });
    filters.push(
      `${labels.join('')}concat=n=${metas.length}:v=${isAudio ? 0 : 1}:a=1${isAudio ? '' : '[v]'}[a]`,
    );
    return [
      job(
        [
          '-filter_complex',
          filters.join(';'),
          ...(isAudio ? [] : ['-map', '[v]', ...videoCodec]),
          '-map',
          '[a]',
          '-c:a',
          isAudio ? 'pcm_s24le' : 'aac',
        ],
        isAudio ? 'joined.wav' : 'joined.mp4',
      ),
    ];
  }
  if (o.mode === 'channels') {
    const action = o['channel-action'] || 'split';
    if (action === 'split') {
      one();
      const a = audio();
      if (!a.channels || a.channels > 64) throw Error('无法确定声道数或超过 64 声道。');
      return Array.from({ length: a.channels }, (_, i) =>
        job(
          ['-map', `0:${a.index}`, '-af', `pan=mono|c0=c${i}`, '-c:a', pcmCodec(a)],
          `channel-${String(i + 1).padStart(2, '0')}.wav`,
        ),
      );
    }
    if (action !== 'merge') throw Error('未知的声道操作。');
    const refs = String(o['channel-map'] || '')
      .trim()
      .split(/[,，\s]+/);
    if (!refs[0] || refs.length > 8)
      throw Error('重组需要 1–8 个“文件序号:声道序号”，用逗号分隔。');
    const chosen = refs.map((ref, i) => {
      if (!/^\d+:\d+$/.test(ref)) throw Error('声道映射格式示例：1:1,2:1；序号从 1 开始。');
      const [f, c] = ref.split(':').map(Number);
      numeric(f, '文件序号', 1, metas.length, true);
      const a = audio(f - 1);
      numeric(c, '声道序号', 1, a.channels, true);
      return { f: f - 1, c: c - 1, a, i };
    });
    // Each selected channel becomes an explicit mono input to join; repeated channels are allowed.
    const duration = Math.max(...chosen.map(({ f, a }) => length(f, a)));
    const filters = chosen.map(
      ({ f, c, a, i }) =>
        `[${f}:${a.index}]pan=mono|c0=c${c},aresample=48000,asetpts=PTS-STARTPTS,apad,atrim=duration=${duration},aformat=sample_fmts=fltp:channel_layouts=mono[c${i}]`,
    );
    const layout = layouts[chosen.length - 1];
    const labels = chosen.map(({ i }) => `[c${i}]`).join('');
    // amerge + pan explicitly retains the declared input order even when layouts overlap.
    filters.push(
      `${labels}${chosen.length === 1 ? 'anull' : `amerge=inputs=${chosen.length},pan=${layout}|${chosen.map(({ i }) => `c${i}=c${i}`).join('|')}`}[out]`,
    );
    return [
      job(
        ['-filter_complex', filters.join(';'), '-map', '[out]', '-c:a', 'pcm_s24le'],
        'channels-merged.wav',
      ),
    ];
  }
  if (o.mode === 'detect') {
    one();
    const kind = o['detect-kind'] || 'all',
      jobs = [];
    if (!['all', 'black', 'freeze', 'silence'].includes(kind)) throw Error('未知的检测类型。');
    const minimum = num('detect-duration', '最短持续时间', 0.01, 3600, 1);
    // FFmpeg already normalizes the container start. Retain each stream's offset.
    const videoEnd = streams(0, 'video').length ? streamRange(metas[0], video()).end : NaN;
    const add = (type, args) =>
      jobs.push({
        ...job([...args, '-f', 'null', '-']),
        detection: {
          type,
          minimum,
          duration: type === 'silence' ? streamRange(metas[0], audio()).end : videoEnd,
        },
      });
    if (['all', 'black', 'freeze'].includes(kind) && streams(0, 'video').length) {
      // blackdetect's EOF log stops at the last frame's *start*. Its frame
      // metadata records true transitions regardless of the duration filter.
      if (kind !== 'freeze')
        add('black', [
          '-map',
          '0:v:0',
          '-an',
          '-vf',
          [
            'settb=AVTB',
            `blackdetect=d=${minimum}:pix_th=${num('black-level', '黑色像素阈值', 0, 1, 0.1)}:pic_th=${num('black-ratio', '黑色面积比例', 0, 1, 0.98)}`,
            'metadata=mode=print:key=lavfi.black_start',
            'metadata=mode=print:key=lavfi.black_end',
          ].join(','),
        ]);
      // Let the detector see that the final picture was held until EOF.
      // Bound open events to the actual stream end, including for VFR.
      if (kind !== 'black')
        add('freeze', [
          '-map',
          '0:v:0',
          '-an',
          '-vf',
          (Number.isFinite(videoEnd)
            ? `settb=AVTB,tpad=stop=1:stop_mode=clone,setpts='min(PTS,${Math.round(videoEnd * 1e6)})',`
            : '') +
            `freezedetect=n=${num('freeze-noise', '冻结差异阈值', -100, 0, -60)}dB:d=${minimum}`,
        ]);
    } else if (kind === 'black' || kind === 'freeze') video();
    if (['all', 'silence'].includes(kind) && streams(0, 'audio').length) {
      const a = audio();
      add('silence', [
        '-map',
        `0:${a.index}`,
        '-vn',
        '-af',
        `silencedetect=n=${num('silence-level', '静音阈值', -100, 0, -50)}dB:d=${minimum}`,
      ]);
    } else if (kind === 'silence') audio();
    if (!jobs.length) throw Error('没有可检测的音视频轨道。');
    return jobs;
  }
  throw Error('未知的媒体编辑操作。');
}

export function detectionReport(runs) {
  const events = [],
    labels = { black: '黑屏', freeze: '画面冻结', silence: '静音' };
  for (const { type, logs, duration, minimum = 0 } of runs) {
    const add = (start, end, open = false, measured) => {
      const elapsed =
        measured === undefined
          ? Math.round(end * 1e6) - Math.round(start * 1e6)
          : Math.round(measured * 1e6);
      // Only black frame metadata includes events shorter than the minimum.
      // Other detectors already applied it, before rounding their log times.
      if (Number.isFinite(elapsed) && (type !== 'black' || elapsed >= Math.round(minimum * 1e6)))
        events.push({
          type,
          label: labels[type],
          start,
          end,
          duration: elapsed / 1e6,
          endAtFile: open || Math.round(end * 1e6) === Math.round(duration * 1e6),
        });
    };
    if (type === 'black' && Number.isFinite(duration)) {
      // Read integer PTS from the metadata header. The human-readable
      // decimal value on the next line has only six significant digits.
      let start;
      for (const m of logs.matchAll(
        /\[Parsed_metadata_[^\]]+\]\s+frame:\s*\d+\s+pts:\s*(-?\d+)[^\n]*\n\[Parsed_metadata_[^\]]+\]\s+lavfi\.black_(start|end)=/g,
      )) {
        const time = Number(m[1]) / 1e6;
        if (m[2] === 'start') start = time;
        else if (start !== undefined) {
          add(start, time);
          start = undefined;
        }
      }
      if (start !== undefined) add(start, duration, true);
    } else if (type === 'black') {
      for (const m of logs.matchAll(
        /black_start:([\d.e+-]+)\s+black_end:([\d.e+-]+)\s+black_duration:/g,
      ))
        add(Number(m[1]), Number(m[2]));
    } else {
      let start, end, measured;
      const prefix = type === 'freeze' ? 'freeze' : 'silence';
      // Freeze prints the duration before the end, silence prints it after.
      const finish = () => {
        if (start !== undefined) add(start, end ?? duration, end === undefined, measured);
      };
      const re = new RegExp(`${prefix}_(start|end|duration):\\s*([\\d.e+-]+)`, 'g');
      for (const m of logs.matchAll(re)) {
        if (m[1] === 'start') {
          finish();
          start = Number(m[2]);
          end = measured = undefined;
        } else if (m[1] === 'end') end = Number(m[2]);
        else measured = Number(m[2]);
      }
      finish();
    }
  }
  events.sort((a, b) => a.start - b.start || a.type.localeCompare(b.type));
  return { checked: runs.map((r) => labels[r.type]), events };
}
