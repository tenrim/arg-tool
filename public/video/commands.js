// Commands target the bundled FFmpeg core; media algorithms remain upstream.
import {
  EDIT_MODES,
  MKV_CLIP_CODEC,
  planEditing,
  pcmCodec,
  streamRange,
  alignAudio,
  audioCut,
} from './editing.js';
export const VIDEO_MODES = [
  ...EDIT_MODES,
  ['frame', '提取指定时刻 PNG'],
  ['frames', '连续帧提取'],
  ['audio', '音轨提取'],
  ['native', '媒体格式转换'],
  ['clip', '裁剪视频'],
  ['mute', '移除视频音轨'],
  ['resize', '缩放视频'],
  ['rotate', '旋转／翻转视频'],
  ['speed', '调整视频速度'],
  ['reverse', '视频与音轨倒放'],
  ['gif', '视频转 GIF'],
  ['subtitle', '提取文字字幕'],
  ['inspect', '媒体信息与轨道'],
  ['animation', 'GIF / APNG 完整逐帧分析与精灵图'],
  ['capabilities', '查看固定核心的全部能力'],
];
export const AUDIO_FORMATS = [
  ['wav', 'WAV（PCM，按解码精度）'],
  ['mp3', 'MP3'],
  ['m4a', 'M4A（AAC）'],
  ['flac', 'FLAC（整数，最高 24 位）'],
  ['mka', '原音轨（MKA，不重编码）'],
];
export const MEDIA_TYPES = {
  png: 'image/png',
  gif: 'image/gif',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  mka: 'audio/x-matroska',
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  flac: 'audio/flac',
  srt: 'text/plain',
  vtt: 'text/vtt',
  json: 'application/json',
  txt: 'text/plain',
};
export function numeric(value, title, min, max, integer = false) {
  const n = Number(value);
  if (
    String(value).trim() === '' ||
    !Number.isFinite(n) ||
    n < min ||
    n > max ||
    (integer && !Number.isInteger(n))
  )
    throw Error(`${title}须为 ${min}–${max}${integer ? ' 的整数' : ''}。`);
  return n;
}
export function mediaSummary(meta) {
  return [
    `时长：${meta.format?.duration ?? '未知'} 秒`,
    `格式：${meta.format?.format_long_name || meta.format?.format_name || '未知'}`,
    ...(meta.streams || []).map(
      (s) =>
        `轨道 #${s.index} · ${s.codec_type} · ${s.codec_name || '未知'}${s.width ? ` · ${s.width}×${s.height}` : ''}${s.sample_rate ? ` · ${s.sample_rate} Hz · ${s.channels} 声道` : ''}${s.tags?.language ? ` · ${s.tags.language}` : ''}`,
    ),
  ].join('\n');
}
// The frames filter uses a microsecond time base. Read integer PTS rather
// than the rounded pts_time display or a nominal frame number.
export function frameTimestamps(logs, count) {
  const stamps = [];
  for (const match of logs.matchAll(
    /\[Parsed_showinfo_\d+[^\]]*\]\s+n:\s*(\d+)\s+pts:\s*(-?\d+)\s+pts_time:/g,
  )) {
    const index = Number(match[1]),
      pts = Number(match[2]);
    if (index !== stamps.length || !Number.isSafeInteger(pts) || pts < 0 || pts <= stamps.at(-1))
      throw Error('原始帧时间戳无效，无法可靠定位。');
    stamps.push(pts);
  }
  if (stamps.length !== count) throw Error('原始帧时间戳与导出图片数量不一致，无法可靠定位。');
  return stamps.map((pts) => pts / 1000000);
}
export function planMedia(o, meta) {
  if (EDIT_MODES.some(([id]) => id === o.mode)) return planEditing(o, meta, numeric);
  const mode = o.mode,
    streams = meta.streams || [],
    audio = streams.filter((s) => s.codec_type === 'audio'),
    video = streams.filter((s) => s.codec_type === 'video'),
    subtitles = streams.filter((s) => s.codec_type === 'subtitle');
  const duration = Number(meta.format?.duration || video[0]?.duration || audio[0]?.duration);
  const custom = mode === 'native' && o.custom;
  if (custom) {
    let args;
    try {
      args = JSON.parse(o.command);
    } catch {
      throw Error('自定义命令必须是 JSON 字符串数组。');
    }
    if (
      !Array.isArray(args) ||
      !args.length ||
      args.length > 300 ||
      args.some(
        (x) =>
          typeof x !== 'string' ||
          x.length > 10000 ||
          /(:\/\/|^-protocol_whitelist$|^-protocol_blacklist$)/i.test(x),
      )
    )
      throw Error('参数须为最多 300 项的本地 FFmpeg 字符串数组，不接受网络协议覆盖。');
    return [{ args: ['-protocol_whitelist', 'file,pipe', ...args] }];
  }
  if (!VIDEO_MODES.some(([id]) => id === mode)) throw Error('未知的媒体操作。');
  if (['inspect', 'capabilities'].includes(mode)) return [];
  const needsVideo = [
    'frame',
    'frames',
    'reverse',
    'gif',
    'clip',
    'mute',
    'resize',
    'rotate',
    'speed',
  ].includes(mode);
  if (needsVideo && !video.length) throw Error('文件没有视频轨；请使用音轨提取或音频格式转换。');
  const clip = mode !== 'frame' && o.range === 'clip';
  const start = mode === 'frame' || clip ? numeric(o.start, '起点', 0, 1e9) : 0;
  const length = clip ? numeric(o.duration, '片段长度', 0.001, 1e9) : duration;
  if (Number.isFinite(duration) && start >= duration)
    throw Error(`起点超出媒体时长（${duration} 秒）。`);
  // FFprobe reports the container clock in microseconds. Match that clock
  // before any shorter stream is padded to the selected interval.
  const endMicros = Math.round((start + length) * 1e6);
  if (clip && Number.isFinite(duration) && endMicros > Math.round(duration * 1e6))
    throw Error(`片段终点超出媒体时长（${duration} 秒）；请调整范围。`);
  const videoFormat = mode === 'native' && ['mp4', 'mkv', 'webm'].includes(o.format);
  const timed =
    mode === 'speed' ||
    mode === 'reverse' ||
    (clip && video.length && (videoFormat || ['clip', 'mute', 'resize', 'rotate'].includes(mode)));
  // Input seeking discards the picture already on screen at the cursor.
  // Timed jobs trim decoded frames before their filters (including reverse).
  const packetCopy = clip && mode === 'audio' && o.audioFormat === 'mka';
  // Frame extraction applies its end on the filter's microsecond clock.
  // Input -t would first round the boundary to a possibly much coarser tick.
  const seek = [
    ...(start ? ['-ss', String(start)] : []),
    ...(clip && mode !== 'frames' ? ['-t', String(length)] : []),
  ];
  const base = [
    '-protocol_whitelist',
    'file,pipe',
    ...(mode === 'frames' ? ['-copyts', '-start_at_zero'] : []),
    ...(!packetCopy && !timed && !['frame', 'subtitle', 'gif'].includes(mode) ? seek : []),
    '-i',
    'input',
    ...(packetCopy ? seek : []),
  ];
  const job = (args, name) => ({ args: [...base, ...args, name], name });
  const videoJob = (args, name, { filter, speed, reverse, streams = [video[0]] } = {}) => {
    if (!timed) return job(filter ? [...args, '-vf', filter] : args, name);
    const normalize = Boolean(speed || reverse);
    const align =
      !normalize && mode !== 'mute' && audio.length ? ['-af', alignAudio(length, start)] : [];
    return {
      ...job([...args, ...align], name),
      timing: {
        start,
        length,
        filter,
        speed,
        reverse,
        normalize,
        streams: streams.map((stream) => ({
          index: stream.index,
          end: streamRange(meta, stream).end,
        })),
      },
    };
  };
  const encode = ['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac'];
  const maps = ['-map', '0:v:0', '-map', '0:a?'];
  // Exclude chapter ranges and metadata belonging to the original timeline.
  const omitMetadata = ['-map_metadata', '-1', '-map_chapters', '-1'];
  const width = ['frames', 'gif', 'resize'].includes(mode)
    ? numeric(o.width, '输出宽度（0 保持原尺寸）', 0, 7680, true)
    : 0;
  const scale = width ? `scale=${width}:-2` : '';
  if (mode === 'frame') {
    const stream = video[0];
    const range = streamRange(meta, stream);
    // Audio encoder priming can put the container start before zero even
    // though picture zero is present. Hold that first picture during the
    // preroll only, keeping later selections on the same clock as the frame
    // list. Never advance into intentionally delayed video.
    const preroll = Number(meta.format?.start_time) < 0 && Number(stream.start_time) === 0;
    const cursor = preroll ? Math.max(start, range.start) : start;
    if (cursor < range.start || cursor >= range.end)
      throw Error('指定时刻没有视频画面，请调整时间。');
    // At sample zero the fps filter keeps the last frame at or before the
    // cursor. Round up so even a frame just after it belongs to the next bin.
    const sample = `settb=AVTB,setpts=PTS-${Math.round(cursor * 1e6)},fps=1:start_time=0:round=up:eof_action=pass`;
    return [job(['-map', '0:v:0', '-vf', sample, '-frames:v', '1', '-update', '1'], 'frame.png')];
  }
  if (mode === 'frames' || mode === 'gif') {
    const fps = numeric(o.fps, '采样帧率', 0.01, 60);
    if (mode === 'frames') {
      const max = numeric(o.maxFrames, '帧数上限', 1, 1000, true);
      if (!Number.isFinite(length)) throw Error('媒体时长未知，请选择指定片段以确定抽帧范围。');
      const first = Math.round(start * 1e6),
        intervals = ((endMicros - first) * fps) / 1e6,
        count = Math.ceil(intervals - Number.EPSILON * intervals);
      if (count > max)
        throw Error(
          `预计 ${count} 帧，超过设定的 ${max} 帧；请降低帧率、缩短范围或提高上限，不会静默截断。`,
        );
      // Reject early frames before they can occupy a bucket. Use the
      // original rational timestamps for buckets (e.g. 1/30 s), then put
      // the exclusive end and the labels on the same microsecond clock.
      // A rational PTS can be just below its displayed microsecond (e.g.
      // 2/30 shows as 0.066667). Apply the same half-tick rounding to each
      // bucket boundary, otherwise that first frame occupies bucket -1.
      const bucket = (time) => `floor((${time}-${first / 1e6}+0.0000005)*${fps})`;
      const filters = [
        `select='gte(round(t*1000000),${first})*(isnan(prev_selected_t)+gt(${bucket('t')},${bucket('prev_selected_t')}))'`,
        'settb=1/1000000',
        `trim=end_pts=${endMicros}`,
        scale,
        'showinfo',
      ];
      return [
        job(
          ['-map', '0:v:0', '-vf', filters.filter(Boolean).join(','), '-vsync', '0'],
          'frame-%06d.png',
        ),
      ];
    }
    const range = streamRange(meta, video[0]);
    if (clip && (start + length <= range.start || start >= range.end))
      throw Error('所选区间没有视频画面，请调整时间范围。');
    const sampling = clip
      ? `settb=AVTB,setpts=PTS-${Math.round(start * 1e6)},fps=${fps}:start_time=0:round=up:eof_action=pass,trim=duration=${length}`
      : `fps=${fps}`;
    return [
      job(
        [
          '-filter_complex',
          `[0:v:0]${sampling}${scale ? ',' + scale : ''},split[a][b];[a]palettegen[p];[b][p]paletteuse`,
          '-an',
          '-loop',
          '0',
        ],
        'clip.gif',
      ),
    ];
  }
  if (mode === 'audio') {
    if (!audio.length) throw Error('文件没有音轨，无法提取声音。');
    const selected =
      o.track === 'all'
        ? audio
        : [audio[numeric(o.track, '音轨序号（从 1 开始）', 1, audio.length, true) - 1]];
    const codec = { mp3: 'libmp3lame', m4a: 'aac', flac: 'flac', mka: 'copy' }[o.audioFormat];
    if (!codec && o.audioFormat !== 'wav') throw Error('请选择支持的音频格式。');
    return selected.map((s) =>
      job(
        [
          '-map',
          `0:${s.index}`,
          '-vn',
          ...(clip ? audioCut(meta, s, start, length, packetCopy) : []),
          '-c:a',
          codec || pcmCodec(s),
          ...(clip ? omitMetadata : []),
        ],
        `audio-${audio.indexOf(s) + 1}.${o.audioFormat}`,
      ),
    );
  }
  if (mode === 'subtitle') {
    if (!subtitles.length)
      throw Error('文件没有内嵌字幕轨。画面上烧录的字幕不能通过轨道提取获得。');
    const s =
      subtitles[numeric(o.subtitleTrack, '字幕轨序号（从 1 开始）', 1, subtitles.length, true) - 1];
    if (['hdmv_pgs_subtitle', 'dvd_subtitle', 'dvb_subtitle', 'xsub'].includes(s.codec_name))
      throw Error('这是图像字幕，不能直接转为文字字幕。');
    const subtitlesJob = job(['-map', `0:${s.index}`, '-c:s', 'srt'], 'subtitles.srt');
    if (clip) subtitlesJob.subtitleRange = { start, length };
    return [subtitlesJob];
  }
  if (mode === 'mute')
    return [
      videoJob(
        [
          '-map',
          '0:V:0',
          ...(clip ? [...MKV_CLIP_CODEC, ...omitMetadata] : ['-c:v', 'copy']),
          '-an',
        ],
        'muted.mkv',
        { streams: video.filter((s) => !s.disposition?.attached_pic).slice(0, 1) },
      ),
    ];
  if (mode === 'clip') return [videoJob([...maps, ...encode], 'clip.mp4')];
  if (mode === 'resize')
    return [videoJob([...maps, ...encode], 'resized.mp4', { filter: scale || 'null' })];
  if (mode === 'rotate') {
    const filter = {
      right: 'transpose=1',
      left: 'transpose=2',
      half: 'hflip,vflip',
      horizontal: 'hflip',
      vertical: 'vflip',
    }[o.rotation];
    if (!filter) throw Error('请选择旋转／翻转方式。');
    return [videoJob([...maps, ...encode], 'rotated.mp4', { filter })];
  }
  const videoAudio = (speed = 1) => {
    const range = streamRange(meta, video[0]);
    const offset = Math.max(start, range.start);
    const end = Number.isFinite(range.end) ? Math.min(range.end, start + length) : start + length;
    if (end <= offset) throw Error('所选区间没有视频画面，请调整时间范围。');
    const aligned = alignAudio(end - offset, offset);
    if (speed === 1) return aligned;
    const tempo =
      speed < 0.5
        ? `atempo=0.5,atempo=${speed / 0.5}`
        : speed > 2
          ? `atempo=2,atempo=${speed / 2}`
          : `atempo=${speed}`;
    const pad = Number.isFinite(end) ? `,apad,atrim=duration=${(end - offset) / speed}` : '';
    return `${aligned},${tempo}${pad}`;
  };
  if (mode === 'reverse')
    return [
      videoJob(
        [
          '-map',
          '0:v:0',
          ...(o.keepAudio ? ['-map', '0:a?'] : []),
          ...(o.keepAudio && audio.length ? ['-af', `${videoAudio()},areverse`] : ['-an']),
          ...encode,
        ],
        'reverse.mp4',
        { reverse: true },
      ),
    ];
  if (mode === 'speed') {
    const speed = numeric(o.speed, '速度倍数', 0.25, 4);
    return [
      videoJob(
        [...maps, ...(audio.length ? ['-af', videoAudio(speed)] : []), ...encode],
        'speed.mp4',
        { speed },
      ),
    ];
  }
  if (mode === 'native') {
    if (clip && o.format === 'mkv') {
      const args = [
        '-map',
        '0:V?',
        '-map',
        '0:a?',
        ...omitMetadata,
        ...(video.length ? MKV_CLIP_CODEC : []),
        ...audio.flatMap((stream, index) => [`-c:a:${index}`, pcmCodec(stream)]),
      ];
      return [
        videoJob(args, 'converted.mkv', {
          streams: video.filter((s) => !s.disposition?.attached_pic),
        }),
      ];
    }
    if (o.format === 'wav') {
      if (!audio.length) throw Error('文件没有音轨，无法转换为音频。');
      return [
        job(
          [
            '-map',
            `0:${audio[0].index}`,
            '-vn',
            ...(clip ? audioCut(meta, audio[0], start, length) : []),
            '-c:a',
            pcmCodec(audio[0]),
          ],
          'converted.wav',
        ),
      ];
    }
    const codecs = {
      mp4: ['-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac'],
      webm: [
        '-c:v',
        'libvpx',
        '-deadline',
        'realtime',
        '-cpu-used',
        '5',
        '-b:v',
        '1M',
        '-c:a',
        'libvorbis',
      ],
      mkv: ['-map', '0', '-c', 'copy'],
      mp3: ['-vn', '-c:a', 'libmp3lame'],
      flac: ['-vn', '-c:a', 'flac'],
    }[o.format];
    if (!codecs) throw Error('请选择支持的输出格式。');
    if (['mp3', 'flac'].includes(o.format)) {
      if (!audio.length) throw Error('文件没有音轨，无法转换为音频。');
      if (clip) {
        // Match FFmpeg's automatic preference for the greatest channel count.
        const selected = audio.reduce((a, b) => (b.channels > a.channels ? b : a));
        codecs.unshift('-map', `0:${selected.index}`, ...audioCut(meta, selected, start, length));
      }
    }
    if (videoFormat && timed) {
      const selected = video
        .filter((stream) => !stream.disposition?.attached_pic)
        .sort(
          (a, b) =>
            (b.disposition?.default || 0) - (a.disposition?.default || 0) ||
            b.width * b.height - a.width * a.height,
        )[0];
      // Vorbis' encoder delay otherwise moves the entire picture forward.
      const timestamps = o.format === 'webm' ? ['-avoid_negative_ts', 'disabled'] : [];
      if (selected)
        return [
          videoJob(
            ['-map', `0:${selected.index}`, '-map', '0:a?', ...codecs, ...timestamps],
            `converted.${o.format}`,
            { streams: [selected] },
          ),
        ];
    }
    return [job(codecs, `converted.${o.format}`)];
  }
  throw Error('此操作使用独立动画工作台。');
}
