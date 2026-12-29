// Loaded in the classic CyberChef worker. Keep a byte-exact JPEG instead of
// re-encoding pixels. ITU T.81 B.1/B.2: scans may contain stuffed FF bytes,
// restart markers, or further marker segments before the end of the image.
(() => {
  'use strict';
  function withoutExif(input) {
    const bytes = new Uint8Array(input);
    if (!bytes.length) return [];
    const invalid = () => {
      throw Error('JPEG 数据段不完整或格式不正确，无法确认已移除 EXIF。');
    };
    if (bytes[0] !== 255 || bytes[1] !== 216) invalid();
    let offset = 2,
      start = 0,
      inScan = false,
      removed = 0;
    const keep = [];
    while (offset < bytes.length) {
      if (inScan) offset = bytes.indexOf(255, offset);
      if (offset < 0 || bytes[offset] !== 255) invalid();
      while (bytes[offset] === 255) offset++;
      const marker = offset - 1,
        tag = bytes[offset++];
      if (inScan && (!tag || (tag >= 0xd0 && tag <= 0xd7))) continue;
      if (!tag || tag === 0xd8) invalid();
      if (tag === 0xd9) {
        keep.push(bytes.subarray(start));
        const output = new Uint8Array(bytes.length - removed);
        let written = 0;
        for (const chunk of keep) {
          output.set(chunk, written);
          written += chunk.length;
        }
        return Array.from(output);
      }
      if (tag === 1) continue;
      const length = (bytes[offset] << 8) | bytes[offset + 1];
      if (length < 2 || offset + length > bytes.length) invalid();
      if (
        tag === 0xe1 &&
        length >= 8 &&
        [69, 120, 105, 102, 0, 0].every((value, index) => bytes[offset + 2 + index] === value)
      ) {
        keep.push(bytes.subarray(start, marker));
        start = offset + length;
        removed += start - marker;
      }
      inScan = tag === 0xda || (inScan && tag === 0xdc);
      offset += length;
    }
    invalid();
  }

  function latin(bytes) {
    let text = '';
    for (let i = 0; i < bytes.length; i += 8192)
      text += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return text;
  }
  // ID3v2.4 native frames §§4.2.6, 4.3.2, 4.8 and 4.10. Descriptors
  // terminate on a whole code unit. A second UTF-16 string can have its own
  // BOM, or use the byte order established by the first string.
  function readFrameText(id, payload) {
    const encoding = payload[0],
      step = encoding === 1 || encoding === 2 ? 2 : 1;
    if (encoding > 3) throw Error('未知字符编码');
    let codec = encoding === 3 ? 'utf-8' : encoding === 2 ? 'utf-16be' : null;
    function decode(bytes) {
      if (!bytes.length) return '';
      if (!encoding) return latin(bytes);
      if (encoding === 1) {
        if (bytes[0] === 255 && bytes[1] === 254) codec = 'utf-16le';
        else if (bytes[0] === 254 && bytes[1] === 255) codec = 'utf-16be';
        if (!codec) throw Error('UTF-16 缺少字节序标记');
      }
      return new TextDecoder(codec, { fatal: true }).decode(bytes);
    }
    const frame = {},
      language = ['COMM', 'COM', 'USLT', 'ULT'].includes(id),
      url = ['WXXX', 'WXX'].includes(id);
    let start = 1;
    if (language) {
      if (payload.length < 4) throw Error('缺少语言代码');
      frame.Language = latin(payload.subarray(1, 4));
      start = 4;
    }
    if (language || url || ['TXXX', 'TXX'].includes(id)) {
      let end = start;
      while (end + step <= payload.length && (payload[end] || (step === 2 && payload[end + 1])))
        end += step;
      if (end + step > payload.length) throw Error('描述字段缺少结束符');
      frame.Descriptor = decode(payload.subarray(start, end));
      start = end + step;
    }
    const body = payload.subarray(start);
    const content = url ? latin(body) : decode(body);
    frame.Data = content.replace(/\0+$/, '').replace(/\0\uFEFF/g, '\0');
    return frame;
  }
  function unstuff(bytes) {
    return bytes.filter((value, index) => value || bytes[index - 1] !== 255);
  }
  // ID3v2.3 §§3.1–3.3, v2.4 structure §§3–4. Only v2.4 uses synchsafe frame
  // lengths. Reuse the pinned AudioParsers.mjs frame catalogue, but preserve
  // whitespace, repeated frames and unmapped binary fields in the ID3 view.
  function id3(input, audio) {
    let bytes = new Uint8Array(input);
    const major = bytes[3],
      minor = bytes[4],
      flags = bytes[5];
    if (bytes.length < 10 || latin(bytes.subarray(0, 3)) !== 'ID3' || ![2, 3, 4].includes(major))
      throw Error('未找到可读取的 ID3v2 标签。');
    function size(offset, count, safe) {
      let n = 0;
      for (let i = offset; i < offset + count; i++) {
        if (i >= bytes.length || (safe && bytes[i] > 127)) throw Error('ID3 长度字段无效。');
        n = n * (safe ? 128 : 256) + bytes[i];
      }
      return n;
    }
    const length = size(6, 4, true);
    if (length > bytes.length - 10) throw Error('ID3 标签长度超出文件。');
    const descriptions = new Map();
    if (major !== 2 && !(flags & 0xc0) && audio) {
      const info = new audio().run(input, ['', 524288]);
      for (const frame of info.tags?.raw?.id3v2?.frames || [])
        if (frame.description) descriptions.set(frame.id, frame.description);
    }
    bytes = bytes.subarray(10, 10 + length);
    if (major < 4 && flags & 128) bytes = unstuff(bytes);
    let pos = 0;
    if (flags & 64) {
      if (major === 2) throw Error('暂不支持压缩的 ID3v2.2 标签。');
      pos = size(0, 4, major === 4) + (major === 3 ? 4 : 0);
      if (pos < 6 || pos > bytes.length) throw Error('ID3 扩展头无效。');
    }
    const tags = {},
      legacy = major === 2,
      header = legacy ? 6 : 10,
      idSize = legacy ? 3 : 4;
    while (pos < bytes.length && bytes[pos]) {
      const id = latin(bytes.subarray(pos, pos + idSize));
      if (!/^[A-Z0-9]+$/.test(id) || pos + header > bytes.length) throw Error('ID3 帧头无效。');
      const n = size(pos + idSize, idSize, major === 4);
      const format = legacy ? 0 : bytes[pos + 9];
      pos += header;
      if (!n || n > bytes.length - pos) throw Error('ID3 帧长度无效，文件可能不完整。');
      let payload = bytes.subarray(pos, pos + n);
      pos += n;
      if (major === 4 && (flags & 128 || format & 2)) payload = unstuff(payload);
      const frame = { Size: String(n), Description: descriptions.get(id) || id };
      const encoded = format & (major === 4 ? 12 : 192);
      if (!encoded) {
        const prefix =
          (format & (major === 4 ? 64 : 32) ? 1 : 0) + (major === 4 && format & 1 ? 4 : 0);
        if (prefix >= payload.length) throw Error('ID3 帧前缀无效。');
        payload = payload.subarray(prefix);
        try {
          if (
            id.startsWith('T') ||
            ['IPL', 'COMM', 'COM', 'USLT', 'ULT', 'WXXX', 'WXX'].includes(id)
          )
            Object.assign(frame, readFrameText(id, payload));
          else if (id.startsWith('W')) frame.Data = latin(payload).replace(/\0+$/, '');
        } catch (error) {
          frame.Warning = '文字无法按声明的编码读取，保留原始帧数据。' + error.message;
        }
      }
      if (frame.Data === undefined) {
        frame.Encoding = 'Base64';
        frame.Data = btoa(latin(payload));
        if (encoded) frame.Warning = '已压缩或加密的帧，仅提供原始数据。';
      }
      if (!Object.hasOwn(tags, id)) tags[id] = frame;
      else (tags[id].Additional ||= []).push(frame);
    }
    if (bytes.subarray(pos).some((value) => value)) throw Error('ID3 填充区中存在未解析的帧。');
    return {
      Type: 'ID3',
      Version: major + '.' + minor,
      Flags: String(flags),
      Size: String(length),
      Tags: tags,
    };
  }

  self.ChefWorkerMedia = Object.freeze({
    apply(modules, adapt, dimensions, pngDimensions) {
      const image = modules?.Image;
      adapt(image, 'Remove EXIF', withoutExif);
      adapt(image, 'Crop Image', async (input, args, original) => {
        if (!args[4]) {
          const [x, y, w, h] = args;
          const { width, height } = await dimensions(input, image);
          if (
            ![x, y, w, h].every(Number.isSafeInteger) ||
            x < 0 ||
            y < 0 ||
            w < 1 ||
            h < 1 ||
            x + w > width ||
            y + h > height
          )
            throw Error('裁剪区域超出输入图片边界或包含无效坐标。');
        }
        return original(input, args);
      });
      adapt(image, 'Image Opacity', async (input, args, original) => {
        if (args[0] < 100 && !pngDimensions(input)) {
          const converter = new image['Convert Image Format']();
          input = await converter.run(input, ['PNG', 80, 'Auto', 1]);
        }
        return original(input, args);
      });
      adapt(modules?.Default, 'Extract ID3', (input) =>
        id3(input, modules.Default['Extract Audio Metadata']),
      );
    },
  });
})();
