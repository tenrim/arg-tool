// Corrections at the input boundaries of CyberChef 11.5.0. References below
// are to 11b86fec, src/core/operations/*.mjs. The shipped vendor stays intact.

// ParseColourCode:33–90 searches for a prefix and defaults to black on a
// miss. Normalize only a fully recognized colour, retaining its alpha.
export function colourCode(input, args, original) {
  const text = input.trim();
  const hex = /^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.exec(text);
  if (hex) {
    const digits = hex[1].length <= 4 ? hex[1].replace(/./g, '$&$&') : hex[1];
    if (digits.length === 6) return original('#' + digits, args);
    const [r, g, b, alpha] = digits.match(/../g).map((pair) => parseInt(pair, 16));
    return original(`rgba(${r},${g},${b},${alpha / 255})`, args);
  }
  const fn = /^(rgba?|hsla?|cmyk)\(([^()]*)\)$/i.exec(text);
  if (!fn)
    throw Error(
      '无法识别颜色代码。请输入 #RGB、#RGBA、#RRGGBB、#RRGGBBAA 或 RGB、HSL、CMYK 函数。',
    );
  const type = fn[1].toLowerCase();
  const values = fn[2].split(',').map((v) => v.trim());
  if (type === 'cmyk' ? values.length !== 4 : values.length !== 3 && values.length !== 4)
    throw Error('颜色分量数量不正确，请用逗号分隔各分量。');
  const channels = values.map((value, index) => {
    const percent = type.startsWith('hsl') && (index === 1 || index === 2);
    const max =
      index === 3 || type === 'cmyk' ? 1 : percent ? 100 : type.startsWith('hsl') ? 360 : 255;
    if (percent !== value.endsWith('%') || !/^(?:\d+(?:\.\d+)?|\.\d+)%?$/.test(value))
      throw Error('颜色分量格式不正确。HSL 的饱和度和亮度需要百分号。');
    const number = parseFloat(value);
    if (number > max)
      throw Error(`第 ${index + 1} 个颜色分量应在 0–${max}${percent ? '%' : ''} 之间。`);
    // The upstream grammar accepts fixed-point numbers only.
    const digits = value
      .replace(/%$/, '')
      .replace(/^0+(?=\d)/, '')
      .replace(/^\./, '0.');
    return digits + (percent ? '%' : '');
  });
  return original(type + '(' + channels.join(',') + ')', args);
}

// Head:51, Tail:52, Unique:51/62, Sort:56, Filter:68, Shuffle:63 and
// FileTree:62 share input.split(delimiter). Replace just the empty separator
// on this invocation, keeping the real options, comparators, counts and RNG.
export function characterItems(input, args, original) {
  if (!/[\uD800-\uDBFF][\uDC00-\uDFFF]/.test(input)) return original(input, args);
  const source = Object(input);
  source.split = (delimiter, limit) =>
    delimiter === '' && limit === undefined ? Array.from(input) : input.split(delimiter, limit);
  return original(source, args);
}

// FromCharcode:69–80 assumes no scalar can exceed 17 digits. Normalize
// the whole field before that heuristic, without treating a delimited list
// or a concatenated byte stream as one character.
export function fromCharcode(input, args, original) {
  const base = Number(args[1]);
  if (input.length > 17 && Number.isInteger(base) && base >= 2 && base <= 36) {
    const token = input.trim().replace(/^0+(?=.)/, '');
    // Bound temporary allocations even for a long, undelimited byte stream.
    if (token.length <= (0x10ffff).toString(base).length && /^[a-z0-9]+$/i.test(token)) {
      const scalar = parseInt(token, base);
      if (
        scalar <= 0x10ffff &&
        !(scalar >= 0xd800 && scalar <= 0xdfff) &&
        scalar.toString(base) === token.toLowerCase()
      )
        return original(String(scalar), [args[0], 10]);
    }
  }
  return original(input, args);
}

// UnicodeTextFormat:46–62 adds marks after each byte. Validate the whole
// UTF-8 stream first, then append marks only at complete scalar boundaries.
export function unicodeFormat(input, [underline, strike]) {
  if (!underline && !strike) return input;
  try {
    new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(input);
  } catch {
    throw Error('Unicode 文本样式需要有效的 UTF-8 文字，请核对输入的字节编码。');
  }
  const source = new Uint8Array(input);
  const marks = new TextEncoder().encode((strike ? '\u0336' : '') + (underline ? '\u0332' : ''));
  let size = source.length;
  for (const byte of source) {
    if ((byte & 0xc0) !== 0x80) size += marks.length;
  }
  if (size > 32 * 1024 * 1024) throw Error('结果超过 32 MB，请缩小输入。');
  const output = new Uint8Array(size);
  let offset = 0;
  for (let i = 0; i < source.length; i++) {
    output[offset++] = source[i];
    if ((source[i + 1] & 0xc0) === 0x80) continue;
    output.set(marks, offset);
    offset += marks.length;
  }
  return output.buffer;
}

// HammingDistance:53–93 validates JS string lengths before converting to
// bytes. Split the unmodified byte stream (including non-UTF-8 files) first.
function byteString(bytes) {
  const parts = [];
  for (let i = 0; i < bytes.length; i += 16384)
    parts.push(String.fromCharCode(...bytes.subarray(i, i + 16384)));
  return parts.join('');
}
export function hammingDistance(input, [separator, unit, format], FromHex) {
  const bytes = new Uint8Array(input);
  const delimiter = byteString(new TextEncoder().encode(separator));
  const encoded = byteString(bytes);
  let middle = encoded.indexOf(delimiter);
  if (!delimiter) {
    // Empty separators mean two adjacent characters. A binary pair still
    // has a boundary even if it is not valid UTF-8.
    middle = -1;
    if (bytes.length <= 8) {
      try {
        const pair = Array.from(
          new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes),
        );
        if (pair.length === 2) middle = new TextEncoder().encode(pair[0]).length;
      } catch {
        if (bytes.length === 2) middle = 1;
      }
    }
  }
  if (middle < 0 || (delimiter && encoded.indexOf(delimiter, middle + delimiter.length) !== -1))
    throw Error('请用指定的分隔符隔开两份样本，默认中间空一行。');
  let left = bytes.subarray(0, middle);
  let right = bytes.subarray(middle + delimiter.length);
  if (format === 'Hex') {
    const decoder = new FromHex();
    const fromHex = (sample) => decoder.run(new TextDecoder().decode(sample), ['Auto']);
    left = fromHex(left);
    right = fromHex(right);
  }
  if (left.length !== right.length)
    throw Error(`两份样本的字节长度不同（${left.length} 和 ${right.length}），请使用等长样本。`);
  let distance = 0;
  for (let i = 0; i < left.length; i++) {
    let difference = left[i] ^ right[i];
    if (unit === 'Byte') distance += Number(difference !== 0);
    else
      while (difference) {
        difference &= difference - 1;
        distance++;
      }
  }
  return String(distance);
}

// ExtractEmailAddresses:51–66 uses the broad international ranges in
// lib/Extract.mjs. Chinese prose punctuation within these ranges must mark
// separate addresses. Leave quoted local parts and Unicode letters intact.
export function emailAddresses(input, args, original) {
  const separated = input.replace(
    /"(?:[^"\\\r\n]|\\.)*"(?=@)|[，、；：。！？【】（）《》「」『』“”‘’]/gu,
    (part) => (part.startsWith('"') ? part : '\n'),
  );
  return original(separated, args);
}
