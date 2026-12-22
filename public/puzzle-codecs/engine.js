import { codecTask } from './catalog.js';
import { requireCodec, strictText } from './bits.js';
import { sourceBytes } from './byte-io.js';

async function game(id, text, decode, options) {
  requireCodec(text.length <= 1024 * 1024, '游戏文字单次最多 1 Mi 个字符。');
  if (id === 'noita-eyes') return (await import('./eyes.js')).noitaEyes(text, decode, options);
  if (id === 'dni') return (await import('./dni.js')).dni(text, decode, options);
  if (id === 'animal-flute') return (await import('./music.js')).flute(text, decode, options);
  if (id === 'trunic' || id === 'tuneic')
    return (await import('./trunic.js')).trunic(id, text, decode, options);
  return (await import('./glyphs.js')).glyphCodec(id, text, decode, options);
}
export async function convertPuzzle({
  id,
  text = '',
  bytes,
  file,
  source = 'text',
  decode = false,
  options = {},
}) {
  const task = codecTask(id);
  requireCodec(task, '未登记的编码方式。');
  if (file) {
    requireCodec(file.size <= 4 * 1024 * 1024, '请使用 4 MiB 以内的输入文件。');
    bytes = new Uint8Array(await file.arrayBuffer());
  }
  requireCodec((bytes ? bytes.length : text.length) > 0, '请先输入内容。');
  requireCodec((bytes ? bytes.length : text.length) <= 4 * 1024 * 1024, '输入过大，请拆分处理。');
  if (task.group === 'game-scripts')
    return game(id, bytes ? strictText(bytes) : text, decode, options);
  const { convertBytes } = await import('./conversion.js');
  const input = bytes || sourceBytes(text, source);
  return convertBytes(id, input, decode, options);
}
