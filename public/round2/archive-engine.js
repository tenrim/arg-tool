import { Inflate, Gunzip, zipSync } from '../vendor/round2/fflate.js';
export const LIMIT = 32 * 1024 * 1024;
const table = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
export function crc32(bytes) {
  let crc = 0xffffffff;
  for (const b of bytes) crc = table[(crc ^ b) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
// PKWARE APPNOTE Appendix D: UTF-8 flag, then validated Unicode Path, then CP437.
// Nonstandard legacy archives can explicitly select their original code page.
const CP437_HIGH =
  'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ ';
export const ZIP_NAME_ENCODINGS = Object.freeze([
  ['cp437', '标准 ZIP（CP437）'],
  ['gb18030', '旧中文 ZIP（GB18030 / GBK）'],
  ['shift_jis', '旧日文 ZIP（Shift_JIS）'],
  ['utf-8', '未标记的 UTF-8'],
]);
function archiveName(raw, extra, flags, encoding) {
  const utf8 = (value) => new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(value);
  if (flags & 2048) return { name: utf8(raw) };
  const view = new DataView(extra.buffer, extra.byteOffset, extra.byteLength);
  for (let p = 0; p < extra.length;) {
    if (p + 4 > extra.length) throw Error('ZIP 扩展字段头不完整。');
    const tag = view.getUint16(p, true),
      size = view.getUint16(p + 2, true);
    p += 4;
    if (p + size > extra.length) throw Error('ZIP 扩展字段越界。');
    if (tag === 0x7075 && size >= 5 && extra[p] === 1 && view.getUint32(p + 1, true) === crc32(raw))
      return { name: utf8(extra.subarray(p + 5, p + size)) };
    p += size;
  }
  const name =
    encoding === 'cp437'
      ? Array.from(raw, (b) => (b < 128 ? String.fromCharCode(b) : CP437_HIGH[b - 128])).join('')
      : new TextDecoder(encoding, { fatal: true, ignoreBOM: true }).decode(raw);
  return { name, legacy: raw.some((b) => b >= 128) };
}
export function listArchive(bytes, encoding = 'cp437') {
  if (!ZIP_NAME_ENCODINGS.some(([id]) => id === encoding))
    throw Error('请选择受支持的 ZIP 文件名编码。');
  if (bytes.length > LIMIT) throw Error('压缩包最多 32 MB。');
  if (bytes[0] === 31 && bytes[1] === 139)
    return { type: 'gzip', entries: [{ name: '解压内容', size: null, method: 8, index: 0 }] };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--)
    if (
      view.getUint32(i, true) === 0x06054b50 &&
      i + 22 + view.getUint16(i + 20, true) === bytes.length
    ) {
      end = i;
      break;
    }
  if (end < 0)
    throw Error('没有找到有效 ZIP 目录。支持普通 ZIP 与 GZIP；7z、RAR 不在本工具范围内。');
  const count = view.getUint16(end + 10, true),
    offset = view.getUint32(end + 16, true),
    size = view.getUint32(end + 12, true);
  if (
    view.getUint16(end + 4, true) ||
    view.getUint16(end + 6, true) ||
    view.getUint16(end + 8, true) !== count
  )
    throw Error('暂不支持分卷 ZIP。');
  if (count === 65535 || offset === 0xffffffff || size === 0xffffffff)
    throw Error('暂不支持 ZIP64。');
  if (count > 500) throw Error('压缩包条目超过 500 项。');
  if (offset + size > end) throw Error('ZIP 目录范围损坏。');
  const entries = [];
  let pos = offset;
  for (let i = 0; i < count; i++) {
    if (pos + 46 > offset + size || view.getUint32(pos, true) !== 0x02014b50)
      throw Error('ZIP 目录条目损坏。');
    const flags = view.getUint16(pos + 8, true),
      method = view.getUint16(pos + 10, true),
      crc = view.getUint32(pos + 16, true),
      compressed = view.getUint32(pos + 20, true),
      length = view.getUint32(pos + 24, true),
      nameLength = view.getUint16(pos + 28, true),
      extra = view.getUint16(pos + 30, true),
      comment = view.getUint16(pos + 32, true),
      local = view.getUint32(pos + 42, true);
    if (pos + 46 + nameLength + extra + comment > offset + size)
      throw Error('ZIP 文件名或扩展字段损坏。');
    if (compressed === 0xffffffff || length === 0xffffffff || local === 0xffffffff)
      throw Error('暂不支持 ZIP64 条目。');
    const { name, legacy } = archiveName(
      bytes.subarray(pos + 46, pos + 46 + nameLength),
      bytes.subarray(pos + 46 + nameLength, pos + 46 + nameLength + extra),
      flags,
      encoding,
    );
    entries.push({
      index: i,
      name,
      legacy: Boolean(legacy),
      size: length,
      compressed,
      method,
      crc,
      local,
      encrypted: !!(flags & 1),
      directory: name.endsWith('/'),
    });
    pos += 46 + nameLength + extra + comment;
  }
  return { type: 'zip', entries };
}
function inflateBounded(data, gzip = false) {
  const chunks = [];
  let total = 0;
  const stream = new (gzip ? Gunzip : Inflate)((chunk) => {
    total += chunk.length;
    if (total > LIMIT) throw Error('解压内容超过 32 MB，已停止。');
    chunks.push(chunk);
  });
  try {
    for (let i = 0; i < data.length; i += 512)
      stream.push(data.subarray(i, i + 512), i + 512 >= data.length);
    if (!data.length) stream.push(data, true);
  } catch (e) {
    throw Error(e.message?.includes('32 MB') ? e.message : '压缩数据损坏或不完整。');
  }
  const output = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    output.set(c, offset);
    offset += c.length;
  }
  return output;
}
export function extractArchive(bytes, index, encoding = 'cp437') {
  const archive = listArchive(bytes, encoding);
  if (archive.type === 'gzip') {
    if (bytes.length < 18) throw Error('GZIP 文件不完整。');
    const data = inflateBounded(bytes, true),
      view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (
      crc32(data) !== view.getUint32(bytes.length - 8, true) ||
      data.length !== view.getUint32(bytes.length - 4, true)
    )
      throw Error('GZIP 校验失败；暂不支持拼接的多成员 GZIP。');
    return { name: '解压内容.bin', bytes: data };
  }
  const entry = archive.entries[index];
  if (!entry) throw Error('请选择 ZIP 条目。');
  if (entry.directory) throw Error('这是目录，请选择文件。');
  if (entry.encrypted) throw Error('该条目已加密，当前仅支持未加密 ZIP。');
  if (entry.size > LIMIT) throw Error('该文件解压后超过 32 MB。');
  if (![0, 8].includes(entry.method)) throw Error('该压缩方法暂不支持；支持存储和 Deflate。');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    p = entry.local;
  if (p + 30 > bytes.length || view.getUint32(p, true) !== 0x04034b50)
    throw Error('ZIP 本地文件头损坏。');
  if (view.getUint16(p + 6, true) & 1 || view.getUint16(p + 8, true) !== entry.method)
    throw Error('ZIP 本地文件头与目录不一致。');
  const start = p + 30 + view.getUint16(p + 26, true) + view.getUint16(p + 28, true);
  if (start + entry.compressed > bytes.length) throw Error('ZIP 压缩数据超出文件范围。');
  const packed = bytes.subarray(start, start + entry.compressed),
    data = entry.method === 0 ? packed.slice() : inflateBounded(packed);
  if (data.length !== entry.size || crc32(data) !== entry.crc)
    throw Error('解压后的长度或 CRC32 校验不匹配，文件可能损坏。');
  return { name: downloadName(entry, archive.entries), bytes: data };
}
// ZIP entries are identified by the central-directory index, not their path.
// Browsers flatten folders on download, so duplicate basenames also need IDs.
function downloadName(entry, entries) {
  const basename = ({ name }) => name.split(/[\\/]/).pop() || '解压内容.bin';
  const name = basename(entry);
  const others = new Set(
    entries.filter((e) => !e.directory && e !== entry).map((e) => basename(e).toLowerCase()),
  );
  if (!others.has(name.toLowerCase())) return name;
  let candidate = name;
  do {
    candidate = '条目' + (entry.index + 1) + '-' + candidate;
  } while (others.has(candidate.toLowerCase()));
  return candidate;
}
// Validate only newly written archives. Imported entries keep their original
// names and remain independently readable by central-directory index.
export function validateArchivePaths(names) {
  const files = new Map();
  for (const name of names) {
    const key = name.replaceAll('\\', '/').normalize('NFC').toLowerCase();
    if (files.has(key)) throw Error('同名文件冲突：' + files.get(key) + ' 与 ' + name);
    files.set(key, name);
  }
  for (const [key, name] of files) {
    for (let i = key.indexOf('/'); i >= 0; i = key.indexOf('/', i + 1)) {
      const parent = key.slice(0, i);
      if (files.has(parent))
        throw Error('文件与目录路径冲突：' + files.get(parent) + ' 与 ' + name);
    }
  }
}
export function createArchive(files) {
  if (!files.length || files.length > 200) throw Error('请选择 1–200 个文件。');
  if (files.reduce((n, f) => n + f.bytes.length, 0) > LIMIT)
    throw Error('待打包文件合计最多 32 MB。');
  const entries = Object.create(null);
  for (const f of files) {
    if (
      !f.name ||
      f.name.includes('/') ||
      f.name.includes('\\') ||
      ['.', '..', '__proto__'].includes(f.name)
    )
      throw Error('文件名不适合打包。');
    entries[f.name] = f.bytes;
  }
  validateArchivePaths(files.map((file) => file.name));
  return zipSync(entries, { level: 6 });
}
