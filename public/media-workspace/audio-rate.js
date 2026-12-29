// AAC: a header can advertise the core rate while HE-AAC/SBR plays at a
// higher rate. Do not assume a browser or device rate is the source rate.
const rates = [
  96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350,
];

// WebCodecs AAC registration §4: without a description each chunk is one
// ADTS frame. Read the actual decoded rate, probing only the first 3 frames.
export async function adtsRate(bytes) {
  if (typeof AudioDecoder === 'undefined' || typeof EncodedAudioChunk === 'undefined') return null;
  const frames = [];
  const rate = rates[(bytes[2] >> 2) & 15],
    channels = ((bytes[2] & 1) << 2) | (bytes[3] >> 6);
  if (!rate || !channels) return null;
  for (let pos = 0; pos < bytes.length && frames.length < 3;) {
    if (
      pos + 7 > bytes.length ||
      bytes[pos] !== 255 ||
      (bytes[pos + 1] & 246) !== 240 ||
      bytes[pos + 2] !== bytes[2] ||
      (bytes[pos + 3] ^ bytes[3]) & 192
    )
      return null;
    const n = ((bytes[pos + 3] & 3) << 11) | (bytes[pos + 4] << 3) | (bytes[pos + 5] >> 5);
    if (n <= (bytes[pos + 1] & 1 ? 7 : 9) || pos + n > bytes.length) return null;
    frames.push(bytes.subarray(pos, pos + n));
    pos += n;
  }
  let decoder,
    timer,
    failed = false;
  const seen = new Set();
  try {
    decoder = new AudioDecoder({
      output(frame) {
        seen.add(frame.sampleRate);
        frame.close();
      },
      error() {
        failed = true;
      },
    });
    decoder.configure({
      codec: 'mp4a.40.2',
      sampleRate: rate,
      numberOfChannels: channels === 7 ? 8 : channels,
    });
    frames.forEach((data, i) =>
      decoder.decode(
        new EncodedAudioChunk({ data, type: 'key', timestamp: Math.round((i * 1024e6) / rate) }),
      ),
    );
    const finished = await Promise.race([
      decoder.flush().then(() => true),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(false), 1500);
      }),
    ]);
    return finished && !failed && seen.size === 1 ? [...seen][0] : null;
  } catch {
    // AAC decoding via WebCodecs is optional, even when Web Audio supports it.
    return null;
  } finally {
    clearTimeout(timer);
    if (decoder && decoder.state !== 'closed') decoder.close();
  }
}

// Follow the MP4 container hierarchy only. Never scan media payloads for
// magic strings or use the movie time scale as an audio sample rate.
const u32 = (b, p) => new DataView(b.buffer, b.byteOffset + p, 4).getUint32(0);
function* boxes(data, name, start = 0) {
  if (!data) return;
  for (let p = start, count = 0; p + 8 <= data.length && count < 4096; count++) {
    let size = u32(data, p),
      header = 8;
    if (size === 0) size = data.length - p;
    else if (size === 1) {
      if (p + 16 > data.length || u32(data, p + 8)) return;
      size = u32(data, p + 12);
      header = 16;
    }
    if (size < header || size > data.length - p) return;
    if (String.fromCharCode(...data.subarray(p + 4, p + 8)) === name)
      yield data.subarray(p + header, p + size);
    p += size;
  }
}
const first = (...args) => boxes(...args).next().value;
// ES_Descriptor -> DecoderConfigDescriptor -> DecoderSpecificInfo.
// Accept basic AAC-LC only when the sync extension explicitly rules out SBR.
function lcRate(esds) {
  if (!esds) return null;
  let pos = 4,
    end = esds.length;
  for (const tag of [3, 4, 5]) {
    if (esds[pos++] !== tag) return null;
    let len = 0;
    for (let i = 0; ; i++) {
      if (i === 4 || pos >= end) return null;
      const b = esds[pos++];
      len = len * 128 + (b & 127);
      if (!(b & 128)) break;
    }
    if (pos + len > end) return null;
    end = pos + len;
    if (tag === 3) {
      if (len < 3 || esds[pos + 2] & 224) return null;
      pos += 3;
    } else if (tag === 4) {
      if (len < 13 || esds[pos] !== 64) return null;
      pos += 13;
    }
  }
  if (end - pos !== 5 || esds[pos] >> 3 !== 2 || esds[pos + 1] & 7) return null;
  if (esds[pos + 2] !== 0x56 || esds[pos + 3] !== 0xe5 || esds[pos + 4] !== 0) return null;
  return rates[((esds[pos] & 7) << 1) | (esds[pos + 1] >> 7)] ?? null;
}
export function mp4Rate(bytes) {
  const result = new Set();
  for (const track of boxes(first(bytes, 'moov'), 'trak')) {
    const media = first(track, 'mdia');
    const handler = first(media, 'hdlr');
    if (!handler || handler.length < 12 || u32(handler, 8) !== 0x736f756e) continue; // soun
    const table = first(first(first(media, 'minf'), 'stbl'), 'stsd');
    if (!table || table.length < 8 || u32(table, 4) !== 1) return null;
    const audio = first(table, 'mp4a', 8);
    if (!audio || audio.length < 28 || audio[8] || audio[9] > 1) return null;
    const rate = lcRate(first(audio, 'esds', audio[9] ? 44 : 28));
    const nominal = u32(audio, 24) / 65536;
    if (!rate || (nominal && nominal !== rate)) return null;
    result.add(rate);
  }
  return result.size === 1 ? [...result][0] : null;
}
