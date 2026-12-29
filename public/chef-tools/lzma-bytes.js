// LZMA-Alone byte input/output for the pinned worker. Its compressor already
// writes an end marker. Its decompressor, however, converts some binary
// streams into JS strings before LZMADecompress.run() can access the bytes.
// Byte-oriented implementation of the LZMA SDK specification (range decoder,
// literal contexts, length and distance models, repetition state machine):
// https://github.com/jljusten/LZMA-SDK/blob/master/DOC/lzma-specification.txt
// https://github.com/tukaani-project/xz/blob/master/doc/lzma-file-format.txt

const maxBytes = 32 * 1024 * 1024;
const unknownSize = 0xffffffffffffffffn;
const invalid = () => Error('LZMA 数据不完整或格式有误，请核对文件头、长度和压缩内容。');
const tooLarge = () => Error('LZMA 解压结果超过 32 MB。');

export function withEndMarker(buffer) {
  // liblzma rejects a known size together with an end marker. Keep the
  // original property, dictionary size, range-coded data and marker intact.
  if (buffer.byteLength < 18) throw invalid();
  new DataView(buffer).setBigUint64(5, unknownSize, true);
  return buffer;
}

function probabilities(length) {
  return new Uint16Array(length).fill(1024);
}

function rangeReader(bytes) {
  let next = 18;
  let range = 0xffffffff;
  let code = new DataView(bytes.buffer, bytes.byteOffset).getUint32(14);
  if (bytes[13] !== 0 || code === range) throw invalid();
  function normalize() {
    if (code >= range) throw invalid();
    if (range < 0x1000000) {
      if (next >= bytes.length) throw invalid();
      range *= 256;
      code = code * 256 + bytes[next++];
    }
  }
  // Bits with no model have a fixed 1/2 probability. Modelled bits adapt
  // towards the last decoded value with a learning rate of 1/32.
  function bit(model, index) {
    const split = model ? (range >>> 11) * model[index] : range >>> 1;
    const value = code < split ? 0 : 1;
    if (value) code -= split;
    range = value && model ? range - split : split;
    if (model) {
      if (value) model[index] -= model[index] >>> 5;
      else model[index] += (2048 - model[index]) >>> 5;
    }
    normalize();
    return value;
  }
  function tree(model, offset, bits, reverse = false) {
    let path = 1,
      result = 0;
    for (let i = 0; i < bits; i++) {
      const b = bit(model, offset + path);
      path = path * 2 + b;
      result += b * 2 ** (reverse ? i : bits - 1 - i);
    }
    return result;
  }
  return { bit, tree, finished: () => code === 0 && next === bytes.length };
}

function lengthReader({ bit, tree }, states) {
  const choice = probabilities(2);
  const low = probabilities(8 * states);
  const middle = probabilities(8 * states);
  const high = probabilities(256);
  return (pos) => {
    if (!bit(choice, 0)) return 2 + tree(low, pos * 8, 3);
    if (!bit(choice, 1)) return 10 + tree(middle, pos * 8, 3);
    return 18 + tree(high, 0, 8);
  };
}

function distanceReader({ bit, tree }) {
  const slots = probabilities(4 * 64);
  const short = probabilities(114);
  const align = probabilities(16);
  return (length) => {
    const slot = tree(slots, Math.min(3, length - 2) * 64, 6);
    if (slot < 4) return slot;
    const bits = (slot >>> 1) - 1;
    const base = (2 + (slot & 1)) * 2 ** bits;
    if (slot < 14) return base + tree(short, base - slot - 1, bits, true);
    let middle = 0;
    for (let i = 4; i < bits; i++) middle = middle * 2 + bit();
    return base + middle * 16 + tree(align, 0, 4, true);
  };
}

export function lzmaBytes(buffer, progress) {
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 18 || bytes[0] >= 225) throw invalid();
  const header = new DataView(buffer);
  const dictionary = Math.max(4096, header.getUint32(1, true));
  const size = header.getBigUint64(5, true);
  const expected = size === unknownSize ? null : Number(size);
  if (expected > maxBytes) throw tooLarge();
  const contextBits = bytes[0] % 9;
  const literalPositions = 1 << (Math.floor(bytes[0] / 9) % 5);
  const positions = 1 << Math.floor(bytes[0] / 45);
  const reader = rangeReader(bytes);
  const lengthOf = lengthReader(reader, positions);
  const repeatLength = lengthReader(reader, positions);
  const distanceOf = distanceReader(reader);
  const match = probabilities(12 * positions);
  const single = probabilities(12 * positions);
  const repeated = probabilities(12);
  const historyChoice = [probabilities(12), probabilities(12), probabilities(12)];
  const literals = probabilities(768 * literalPositions * (1 << contextBits));
  const history = [1, 1, 1, 1];
  let data = new Uint8Array(Math.min(expected ?? 4096, 65536));
  let at = 0,
    state = 0,
    nextProgress = 1048576;

  function reserve(count) {
    if (expected !== null && at + count > expected) throw invalid();
    if (at + count > maxBytes) throw tooLarge();
    if (at + count > data.length) {
      const larger = new Uint8Array(Math.min(data.length * 2, expected ?? maxBytes));
      larger.set(data);
      data = larger;
    }
  }
  function literal() {
    const previous = at ? data[at - 1] : 0;
    const context = ((at % literalPositions) << contextBits) + (previous >>> (8 - contextBits));
    const offset = context * 768;
    let path = 1;
    let predicting = state >= 7;
    const reference = data[at - history[0]];
    for (let i = 7; i >= 0; i--) {
      const hint = (reference >>> i) & 1;
      const model = predicting ? (hint + 1) * 256 : 0;
      const b = reader.bit(literals, offset + model + path);
      path = path * 2 + b;
      if (b !== hint) predicting = false;
    }
    return path - 256;
  }

  while (expected !== at || !reader.finished()) {
    if (at >= nextProgress) {
      progress?.(at, expected);
      nextProgress += 1048576;
    }
    const pos = at % positions;
    const index = state * positions + pos;
    if (!reader.bit(match, index)) {
      reserve(1);
      data[at] = literal();
      at++;
      state = state < 4 ? 0 : state < 10 ? state - 3 : state - 6;
      continue;
    }
    let length;
    if (reader.bit(repeated, state)) {
      let rank = 0;
      if (reader.bit(historyChoice[0], state)) {
        rank = reader.bit(historyChoice[1], state) ? 2 + reader.bit(historyChoice[2], state) : 1;
      }
      if (!rank && !reader.bit(single, index)) {
        length = 1;
        state = state < 7 ? 9 : 11;
      } else {
        const distance = history[rank];
        for (let j = rank; j > 0; j--) history[j] = history[j - 1];
        history[0] = distance;
        length = repeatLength(pos);
        state = state < 7 ? 8 : 11;
      }
    } else {
      length = lengthOf(pos);
      const distance = distanceOf(length);
      if (distance === 0xffffffff) {
        if (!reader.finished() || (expected !== null && at !== expected)) throw invalid();
        break;
      }
      history[3] = history[2];
      history[2] = history[1];
      history[1] = history[0];
      history[0] = distance + 1;
      state = state < 7 ? 7 : 10;
    }
    const back = history[0];
    if (back > at || back > dictionary) throw invalid();
    reserve(length);
    // The copied run can overlap itself.
    for (let end = at + length; at < end; at++) data[at] = data[at - back];
  }
  return at === data.length ? data.buffer : data.slice(0, at).buffer;
}
