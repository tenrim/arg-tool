// Diagnostic presentation only. CyberChef remains the decoder and validates
// custom alphabets, padding and strict mode. Never repair or reject input here.
const variants = {
  'From Base64': new Map([
    ['A-Za-z0-9+/=', 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'],
    ['A-Za-z0-9-_=', 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'],
    ['A-Za-z0-9-_', 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'],
  ]),
  'From Base32': new Map([
    ['A-Z2-7=', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'],
    ['0-9A-V=', '0123456789ABCDEFGHIJKLMNOPQRSTUV'],
  ]),
};
function hexWarnings(text, delimiter) {
  // Hex.mjs:96–116 groups independently between separators. Count incomplete
  // bytes as well as unknown characters that Auto silently treats as separators.
  const auto = delimiter === 'Auto';
  if (!auto && !['None', 'Space'].includes(delimiter)) return [];
  let odd = false,
    partial = 0,
    invalid = 0,
    prefix = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (auto && ch === '0' && /[xX]/.test(text[i + 1] || '')) {
      if (prefix) invalid++;
      prefix = true;
      i++;
    } else if (/[a-f\d]/i.test(ch)) {
      odd = !odd;
      prefix = false;
      continue;
    } else if (
      !(auto
        ? /[\s,:;%-]/.test(ch) || (ch === '\\' && text[i + 1] === 'x')
        : ch === ' ' && delimiter === 'Space')
    )
      invalid++;
    else if (ch === '\\') i++;
    if (odd) partial++;
    odd = false;
  }
  if (odd) partial++;
  if (prefix) invalid++;
  return invalid || partial
    ? [
        '十六进制输入有 ' +
          invalid +
          ' 处异常字符或空前缀、' +
          partial +
          ' 组末尾不足两位。请核对分隔符与每个字节，结果可能与原文不符。',
      ]
    : [];
}
export function inputWarnings(op, input, args, source = 'text') {
  if (!['text', 'shared', 'file', 'result'].includes(source)) return [];
  if (op === 'To Base62') {
    // ToBase62.mjs:42–54 reads a single integer, not a framed stream.
    const zero =
      typeof input === 'string'
        ? input[0] === '\0'
        : ArrayBuffer.isView(input)
          ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength)[0] === 0
          : input instanceof ArrayBuffer && new Uint8Array(input)[0] === 0;
    return zero
      ? [
          'Base62 按一个整数编码，不能记录开头有多少个 00 字节。需要原样还原时请使用 Base64 或十六进制。',
        ]
      : [];
  }
  if (op !== 'From Hex' && op !== 'From Binary' && !Object.hasOwn(variants, op)) return [];
  if (input instanceof ArrayBuffer || ArrayBuffer.isView(input))
    input = new TextDecoder().decode(input);
  if (typeof input !== 'string') return [];
  if (op === 'From Hex') return hexWarnings(input, args[0] || 'Auto');
  if (op === 'From Binary') {
    // Binary.mjs:70–76 removes separators, then consumes fixed-width
    // groups. Short adjacent tokens are not individually left-padded.
    const [separator, width = 8] = args;
    if (!['Space', 'None'].includes(separator) || !Number.isSafeInteger(width) || width < 1)
      return [];
    let digits = 0;
    for (const char of input) {
      if (char === '0' || char === '1') digits++;
      else if (!/\s/.test(char))
        return ['二进制输入含有 0、1 和指定分隔符以外的字符。请核对分隔符与输入内容。'];
      else if (digits % width) break;
    }
    return digits % width
      ? [
          '引擎先去掉分隔符，再按每组 ' +
            width +
            ' 位读取。输入中有不足一组的片段，请逐组补齐或调整位宽。',
        ]
      : [];
  }
  const alphabet = variants[op].get(args[0]);
  if (!alphabet || !args[1]) return [];
  const warnings = [];
  let count = 0,
    digits = 0,
    padding = 0,
    last = 0,
    misplaced = false;
  for (const char of input) {
    if (/\s/.test(char)) continue;
    if (char === '=' && args[0].endsWith('=')) {
      padding++;
      continue;
    }
    const value = alphabet.indexOf(char);
    if (value === -1) {
      count++;
      continue;
    }
    if (padding) misplaced = true;
    last = value;
    digits++;
  }
  const name = op.slice(5),
    bits = alphabet.length === 64 ? 6 : 5,
    block = bits === 6 ? 4 : 8;
  const extra = (digits * bits) % 8;
  if (count)
    warnings.push(
      '当前宽容选项忽略了 ' +
        count +
        ' 个非字符表字符（不含空白）。能输出字节不代表输入是有效 ' +
        name +
        '，请核对原文。',
    );
  if (
    misplaced ||
    (padding && padding !== (block - (digits % block)) % block) ||
    extra >= bits ||
    last & ((1 << extra) - 1)
  )
    warnings.push(name + ' 尾组不完整、填充位置或末尾补位有误，解码结果可能不完整。');
  return warnings;
}
export function errorGuidance(op, message) {
  if (!/^AES (?:Encrypt|Decrypt)$/.test(op)) return null;
  if (/Invalid key length/i.test(message))
    return {
      field: 'Key',
      text: '密钥长度不符合 AES 要求。请检查“密钥”和所选格式：需要 16、24 或 32 字节；Hex 应填写 32、48 或 64 个十六进制字符，UTF-8 按字节计数。',
    };
  if (/initiali[sz]ation vector|Invalid IV|IV.{0,40}(?:length|byte)/i.test(message))
    return {
      field: 'IV',
      text: '初始化向量（IV）不符合当前模式要求。请核对模式、IV 内容及格式，使用加密时的原始 IV。具体长度要求见引擎原始错误。',
    };
  if (/padding|decrypt|authenticate|authentication/i.test(message))
    return {
      field: 'Key',
      text: '无法按当前设置解密。请核对密钥、模式、IV 和密文输入格式；认证模式还需核对认证标签。此错误不能单独证明密码错误。',
    };
  return null;
}
