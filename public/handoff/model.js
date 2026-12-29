// Only explicit result snapshots cross this boundary. No DOM or storage access.
export const MAX_HANDOFF_BYTES = 32 * 1024 * 1024;
// Labels and previews have UTF-16 storage limits. A complete displayed glyph
// can span several code points, including both surrogate pairs and joiners.
export function textPrefix(text, limit) {
  if (text.length <= limit) return text;
  const boundary = new Intl.Segmenter('zh-CN').segment(text).containing(limit);
  return text.slice(0, boundary.index);
}
export function isPrintableText(text) {
  return typeof text === 'string' && !/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F]/.test(text);
}
export function readableUtf8(bytes) {
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    return isPrintableText(text) ? text : null;
  } catch {
    return null;
  }
}
export function detectFileKind(bytes) {
  const starts = (...head) => head.every((n, i) => bytes[i] === n);
  const head = String.fromCharCode(...bytes.subarray(0, 32));
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const image = (ext, mime = 'image/' + ext) => ({ ext, mime, image: true });
  if (starts(137, 80, 78, 71, 13, 10, 26, 10)) return image('png');
  if (starts(255, 216, 255)) return image('jpg', 'image/jpeg');
  // A signature alone can be ordinary text ("GIF89a is ...", "BMW", "PK").
  // The first GIF block follows the screen descriptor and optional color table.
  if (/^GIF8[79]a/.test(head) && bytes.length >= 14) {
    const block = 13 + (bytes[10] & 128 ? 3 * (2 << (bytes[10] & 7)) : 0);
    // A complete image has at least one sub-block terminator. Plain text can
    // otherwise put a comma or exclamation mark at precisely this offset.
    if (
      view.getUint16(6, true) &&
      view.getUint16(8, true) &&
      [0x21, 0x2c].includes(bytes[block]) &&
      bytes.includes(0, block + 1)
    )
      return image('gif');
  }
  if (head.startsWith('BM') && bytes.length >= 26) {
    const size = view.getUint32(2, true),
      offset = view.getUint32(10, true),
      headerSize = view.getUint32(14, true);
    if (headerSize >= 12 && offset >= 14 + headerSize && offset < size && size <= bytes.length)
      return image('bmp');
  }
  if (
    head.startsWith('RIFF') &&
    bytes.length >= 20 &&
    view.getUint32(4, true) + 8 <= bytes.length
  ) {
    if (/^WEBPVP8[ LX]/.test(head.slice(8))) return image('webp');
    if (head.slice(8, 12) === 'WAVE') return { mime: 'audio/wav', ext: 'wav', media: true };
  }
  if (starts(73, 73, 42, 0) || starts(77, 77, 0, 42)) return { mime: 'image/tiff', ext: 'tiff' };
  if (starts(80, 75, 3, 4) || starts(80, 75, 5, 6) || starts(80, 75, 7, 8))
    return { mime: 'application/zip', ext: 'zip' };
  if (starts(31, 139)) return { mime: 'application/gzip', ext: 'gz' };
  if (/^BZh[1-9](?:1AY&SY|\x17rE8P\x90)/.test(head))
    return { mime: 'application/x-bzip2', ext: 'bz2' };
  if (/^%PDF-\d\.\d(?:[\r\n]|$)/.test(head)) return { mime: 'application/pdf', ext: 'pdf' };
  return null;
}
export const playableMedia = (mime) =>
  typeof mime === 'string' &&
  mime.length <= 100 &&
  /^(?:audio\/(?:webm|ogg|mpeg|wav|mp4)|video\/(?:webm|mp4))(?:;[\w.+-]+=[\w.+-]+)*$/i.test(mime);
export async function snapshotFile(file) {
  return snapshot({
    bytes: new Uint8Array(await file.arrayBuffer()),
    name: file.name,
    mime: file.type,
  });
}
export function snapshot(value) {
  let bytes = value?.bytes;
  if (typeof value?.text === 'string' && bytes == null)
    bytes = new TextEncoder().encode(value.text);
  if (bytes instanceof ArrayBuffer) bytes = new Uint8Array(bytes);
  if (!(bytes instanceof Uint8Array) || bytes.length > MAX_HANDOFF_BYTES)
    throw Error('当前结果无法交接，最多支持 32 MB。');
  bytes = new Uint8Array(bytes);
  const kind = detectFileKind(bytes),
    text = readableUtf8(bytes),
    declared = value.mime || value.type;
  const mime =
    kind?.mime ||
    (playableMedia(declared) && !/^audio\/wav(?:;|$)/i.test(declared)
      ? declared
      : text !== null
        ? 'text/plain;charset=utf-8'
        : 'application/octet-stream');
  return {
    bytes,
    text,
    mime,
    name:
      typeof value.name === 'string' && value.name
        ? textPrefix(value.name, 180)
        : '处理结果.' + (kind?.ext || (mime.startsWith('text/') ? 'txt' : 'bin')),
  };
}

// Recommendation hints refer to registered tasks, never duplicate their names,
// directions or algorithm implementations. Ordering depends on the source.
export function recommendations(data, source, registry) {
  const candidates = [],
    seen = new Set();
  const native = (id, reason) => {
    const entry = registry.byId.get(id);
    if (entry && entry.listed !== false && !seen.has(id)) {
      seen.add(id);
      candidates.push({ entry, reason });
    }
  };
  const operation = (op, reason) => {
    const entry = registry.byOperation.get(op);
    if (entry && entry.listed !== false && !seen.has(entry.id)) {
      seen.add(entry.id);
      candidates.push({ entry, op, reason });
    }
  };
  if (data.mime.startsWith('image/'))
    native('native:image', '结果具有图片文件头，可查看图像和通道');
  if (['application/zip', 'application/gzip'].includes(data.mime))
    operation('Unzip', '结果具有压缩包文件头，可查看目录并逐条提取');
  if (source === 'image' || source === 'archive' || data.mime === 'application/octet-stream') {
    native('native:hex-editor', '直接检查提取结果的原始字节');
    native('native:file', '检查文件头、字节分布和可读字符串');
  }
  if (data.text !== null && data.mime.startsWith('text/')) {
    const sample = data.text.trim();
    if (sample.length >= 4 && sample.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(sample))
      operation('From Base64', '字符形式符合 Base64，可尝试解码');
    if (sample.length >= 2 && /^(?:[0-9a-f]{2}[\s:]*)+$/i.test(sample))
      operation('From Hex', '字符形式符合十六进制字节，可尝试解码');
    if (/%[0-9a-f]{2}/i.test(sample)) operation('URL Decode', '含百分号转义，可尝试 URL 解码');
    operation('Magic', '尝试识别常见编码；建议需要自行核对');
    operation('From Base64', '尝试常见 Base64 编码');
    operation('ROT13', '尝试字母移位，保留原结果以便比较');
  }
  operation('To Hex', '将完整结果按原始字节显示为十六进制');
  operation('Entropy', '查看字节熵，辅助判断数据特征');
  native('native:file', '保留完整字节并进行文件检查');
  return candidates.slice(0, 8);
}

export function compatibleTargets(data, registry, catalogue, imageOperations = new Set()) {
  const nativeIds = new Set([
    'native:file',
    'native:hex-editor',
    ...(data.mime.startsWith('image/') ? ['native:image'] : []),
  ]);
  const archive = ['application/zip', 'application/gzip'].includes(data.mime)
    ? registry.byOperation?.get('Unzip')?.id
    : null;
  return registry.entries
    .filter((entry) => entry.listed !== false)
    .flatMap((entry) => {
      if (nativeIds.has(entry.id) || entry.id === archive)
        return [{ entry, directions: [{ label: '打开工具' }] }];
      if (entry.open.kind !== 'operation') return [];
      const directions = (
        entry.actions ||
        entry.directions || [{ op: entry.open.operation, label: entry.title }]
      ).filter((direction) => {
        const definition = catalogue.operations[direction.op];
        if (!definition) return false;
        if (imageOperations.has(direction.op) && !data.mime.startsWith('image/')) return false;
        if (definition.inputType === 'string')
          return data.text !== null && data.mime.startsWith('text/');
        return ['ArrayBuffer', 'byteArray'].includes(definition.inputType);
      });
      return directions.length ? [{ entry, directions }] : [];
    });
}

// Project the same category/group order as navigation; never classify a target
// by its label or create a fallback bucket for unregistered destinations.
export function groupTargets(targets, registry) {
  return registry.categories.flatMap((category) => {
    const groups = registry.groups
      .filter((group) => group.category === category.id)
      .flatMap((group) => {
        const members = targets.filter(
          (target) => target.entry.category === category.id && target.entry.group === group.id,
        );
        return members.length ? [{ id: group.id, title: group.title, targets: members }] : [];
      });
    return groups.length
      ? [
          {
            id: category.id,
            title: category.title,
            groups,
            count: groups.reduce((n, g) => n + g.targets.length, 0),
          },
        ]
      : [];
  });
}
