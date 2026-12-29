// Loaded inside the local CyberChef worker, alongside Crypto/PGP/Ciphers only.
(() => {
  'use strict';
  const utf8 = new TextEncoder();
  function base64url(bytes) {
    let raw = '';
    for (let i = 0; i < bytes.length; i += 8192)
      raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return btoa(raw).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  }
  function decode(value) {
    if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('JWT 的 Base64URL 字段无效。');
    let bytes;
    try {
      bytes = Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), (c) =>
        c.charCodeAt(0),
      );
    } catch {
      throw new Error('JWT 的 Base64URL 字段无效。');
    }
    if (base64url(bytes) !== value) throw new Error('JWT 的 Base64URL 编码不规范。');
    return bytes;
  }
  function jsonObject(value) {
    let obj;
    try {
      obj = JSON.parse(value);
    } catch {
      throw new Error('JWT 头部或载荷不是有效 JSON。');
    }
    if (!obj || Array.isArray(obj) || typeof obj !== 'object')
      throw new Error('JWT 头部和载荷都需要 JSON 对象。');
    return obj;
  }
  function decodedObject(value) {
    return jsonObject(new TextDecoder('utf-8', { fatal: true }).decode(decode(value)));
  }
  function checkDates(payload, verify) {
    for (const name of ['exp', 'nbf', 'iat']) {
      if (Object.hasOwn(payload, name) && !Number.isFinite(payload[name]))
        throw new Error('JWT 的 ' + name + ' 必须是数字时间戳。');
    }
    if (!verify) return;
    const now = Math.floor(Date.now() / 1000);
    if (now >= payload.exp) throw new Error('JWT 已过期。');
    if (now < payload.nbf) throw new Error('JWT 尚未生效。');
  }
  function checkHeader(header) {
    if (Object.hasOwn(header, 'crit') || Object.hasOwn(header, 'b64'))
      throw new Error('不支持此 JWT 头部扩展。');
  }
  // The release's jsonwebtoken requires Node KeyObject. Use the browser's
  // native sign/verify, binding the key family and EC curve to the JWT alg.
  async function jwtKey(alg, text, usage) {
    if (!crypto.subtle) throw new Error('浏览器未提供 Web Crypto，请在 HTTPS 或本机环境中运行。');
    if (typeof alg !== 'string' || !/^(HS|RS|ES)(256|384|512)$/.test(alg))
      throw new Error('需要受支持且包含签名的 JWT。');
    if (!text) throw new Error('请输入 JWT 密钥。');
    const hash = 'SHA-' + alg.slice(2);
    if (alg.startsWith('HS')) {
      if (/-----BEGIN |^(?:ssh-|ecdsa-|\s*\{)/i.test(text))
        throw new Error('HMAC 需要共享密钥，不能使用公私钥。');
      const algorithm = { name: 'HMAC', hash };
      return [
        algorithm,
        await crypto.subtle.importKey('raw', utf8.encode(text), algorithm, false, [usage]),
      ];
    }
    const algorithm = alg.startsWith('RS')
      ? { name: 'RSASSA-PKCS1-v1_5', hash }
      : { name: 'ECDSA', hash, namedCurve: alg === 'ES512' ? 'P-521' : 'P-' + alg.slice(2) };
    const pem = text.trim();
    const privateKey = usage === 'sign';
    if (
      privateKey
        ? !/^-----BEGIN (?:RSA |EC )?PRIVATE KEY-----/.test(pem)
        : !/^-----BEGIN (?:(?:RSA |EC )?PUBLIC KEY|CERTIFICATE)-----/.test(pem)
    )
      throw new Error(privateKey ? '需要 PEM 格式的签名私钥。' : '需要 PEM 格式的验签公钥或证书。');
    let key;
    try {
      const body =
        /^-----BEGIN ((?:PRIVATE|PUBLIC) KEY)-----\s*([A-Za-z0-9+/=\s]+?)\s*-----END \1-----$/.exec(
          pem,
        );
      if (body) {
        const der = Uint8Array.from(atob(body[2]), (c) => c.charCodeAt(0));
        key = await crypto.subtle.importKey(privateKey ? 'pkcs8' : 'spki', der, algorithm, false, [
          usage,
        ]);
      } else {
        if (!self.OpModules.PublicKey?.['PEM to JWK'])
          self.importScripts(self.docURL + '/modules/PublicKey.js');
        const converter = new self.OpModules.PublicKey['PEM to JWK']();
        const jwk = JSON.parse(await converter.run(pem, [false]));
        key = await crypto.subtle.importKey('jwk', jwk, algorithm, false, [usage]);
      }
    } catch {
      throw new Error('JWT 密钥格式无效或与所选算法不匹配。');
    }
    if (privateKey && key.algorithm.modulusLength < 2048)
      throw new Error('RSA 签名至少需要 2048 位密钥。');
    return [algorithm, key];
  }
  async function sign(input, [key, selection, rawHeader]) {
    const alg = selection === 'None' ? 'none' : selection;
    const header = jsonObject(rawHeader || '{}');
    checkHeader(header);
    if (Object.hasOwn(header, 'alg') && header.alg !== alg)
      throw new Error('JWT 头部算法与选择不一致。');
    if (!input || typeof input !== 'object' || Array.isArray(input))
      throw new Error('JWT 载荷需要 JSON 对象。');
    checkDates(input, false);
    const encode = (obj) => base64url(utf8.encode(JSON.stringify(obj)));
    const body =
      encode({ alg, typ: 'JWT', ...header }) +
      '.' +
      encode({ ...input, iat: input.iat ?? Math.floor(Date.now() / 1000) });
    if (selection === 'None') return body + '.';
    const [algorithm, signingKey] = await jwtKey(alg, key, 'sign');
    return (
      body +
      '.' +
      base64url(new Uint8Array(await crypto.subtle.sign(algorithm, signingKey, utf8.encode(body))))
    );
  }
  async function verify(input, [key]) {
    const parts = input.split('.');
    if (parts.length !== 3 || !parts[2]) throw new Error('需要完整的三段式 JWT 和有效签名。');
    const header = decodedObject(parts[0]);
    checkHeader(header);
    const [algorithm, verificationKey] = await jwtKey(header.alg, key, 'verify');
    const valid = await crypto.subtle.verify(
      algorithm,
      verificationKey,
      decode(parts[2]),
      utf8.encode(parts[0] + '.' + parts[1]),
    );
    if (!valid) throw new Error('JWT 签名验证失败。');
    const payload = decodedObject(parts[1]);
    checkDates(payload, true);
    return payload;
  }

  // GeneratePrime.mjs:16–30, 124–156 sets but never masks the top byte.
  // Keep its modular arithmetic, round counts, formats and attempt limit.
  function randomBits(bits) {
    const bytes = crypto.getRandomValues(new Uint8Array(Math.ceil(bits / 8)));
    bytes[0] &= 255 >>> (bytes.length * 8 - bits);
    let n = 0n;
    for (const byte of bytes) n = (n << 8n) | BigInt(byte);
    return n;
  }
  function probablePrime(n, bits, rounds, power) {
    for (let divisor = 3n; divisor <= 59n; divisor += 2n) {
      if (divisor * divisor > n) return true;
      if (n % divisor === 0n) return false;
    }
    let d = n - 1n,
      s = 0;
    while (!(d & 1n)) {
      d >>= 1n;
      s++;
    }
    for (let i = 0; i < rounds; i++) {
      let a;
      do {
        a = randomBits(bits);
      } while (a < 2n || a > n - 2n);
      let x = BigInt(power.run('', [String(a), String(n), String(d)]));
      if (x === 1n || x === n - 1n) continue;
      for (let j = 1; j < s && x !== n - 1n; j++) x = (x * x) % n;
      if (x !== n - 1n) return false;
    }
    return true;
  }
  function prime(input, [bits, strong, format]) {
    if (!Number.isInteger(bits) || bits < 2 || bits > 4096)
      throw new Error('位长必须是 2 至 4096 的整数。');
    const power = new self.OpModules.Crypto['Modular Exponentiation']();
    const high = 1n << BigInt(bits - 1);
    for (let i = 0; i < 10000; i++) {
      const n = randomBits(bits) | high | 1n;
      if (!probablePrime(n, bits, strong ? 40 : 7, power)) continue;
      if (n.toString(2).length !== bits) throw new Error('生成结果的位长与指定值不符。');
      return format === 'Hexadecimal' ? '0x' + n.toString(16) : n.toString();
    }
    throw new Error('尝试 10000 次仍未生成素数，请重试。');
  }

  // PGPDecryptAndVerify.mjs:74–80 adds the recipient first and the signer
  // second. kbpgp stores both in one map keyed by ID. Keep the roles separate,
  // even for a self-addressed message, without bypassing signature validation.
  function importPGP(load) {
    let ring;
    const field = 'KeyRing';
    if (Object.hasOwn(Object.prototype, field)) return load();
    // kbpgp is private to modules/PGP.js. Observe only its synchronous export.
    Object.defineProperty(Object.prototype, field, {
      configurable: true,
      set(value) {
        Object.defineProperty(this, field, {
          value,
          configurable: true,
          enumerable: true,
          writable: true,
        });
        if (this.PgpKeyRing === value && typeof value?.prototype?.add_key_manager === 'function')
          ring = value;
      },
    });
    try {
      load();
    } finally {
      delete Object.prototype[field];
    }
    if (!ring) return;
    const { add_key_manager: add, fetch } = ring.prototype;
    const roles = new WeakMap();
    ring.prototype.add_key_manager = function (manager) {
      if (!roles.has(this)) {
        roles.set(this, null);
        return add.call(this, manager);
      }
      const signer = new ring();
      roles.set(this, signer);
      return add.call(signer, manager);
    };
    ring.prototype.fetch = function (ids, flags, callback) {
      // kbpgp const.ops.verify = 4, const.ops.decrypt = 2.
      const signer = roles.get(this);
      return fetch.call(signer && flags === 4 ? signer : this, ids, flags, callback);
    };
  }
  // Recipe.mjs:207,233-234 requests each operation's input type before run().
  // Utils.mjs:379-394 passes Raw strings through unchanged. These operations
  // require one code unit per byte, including on intermediate and forked steps.
  const byteStringAdapters = new WeakSet();
  function adaptByteStrings(ciphers, utf8OrBytes) {
    if (!ciphers || !utf8OrBytes) return;
    const names = ['AES', 'DES', 'Triple DES', 'Blowfish', 'RC2'].flatMap((family) => [
      family + ' Encrypt',
      family + ' Decrypt',
    ]);
    for (const name of [...names, 'Rabbit']) {
      const Operation = ciphers[name];
      if (!Operation || byteStringAdapters.has(Operation)) continue;
      class ByteStringOperation extends Operation {
        constructor() {
          super();
          const fields = this.args;
          const input = fields.findIndex((a) => a.name === 'Input');
          this.outputIndex = fields.findIndex((a) => a.name === 'Output');
          const original = this.inputType;
          Object.defineProperty(this, 'inputType', {
            get: () => (this.ingValues[input] === 'Raw' ? utf8OrBytes : original),
          });
        }
        run(input, args) {
          if (input instanceof ArrayBuffer) {
            const bytes = new Uint8Array(input);
            input = '';
            for (let i = 0; i < bytes.length; i += 8192)
              input += String.fromCharCode(...bytes.subarray(i, i + 8192));
          }
          const output = super.run(input, args);
          // Keep byte strings binary so a second Raw step cannot re-encode them.
          const raw = args[this.outputIndex] === 'Raw';
          this.outputType = this.presentType = raw ? 'ArrayBuffer' : 'string';
          if (!raw) return output;
          const bytes = new Uint8Array(output.length);
          for (let i = 0; i < bytes.length; i++) bytes[i] = output.charCodeAt(i);
          return bytes.buffer;
        }
      }
      ciphers[name] = ByteStringOperation;
      byteStringAdapters.add(ByteStringOperation);
    }
  }

  self.ChefWorkerCrypto = Object.freeze({
    importPGP,
    apply(modules, adapt, utf8OrBytes) {
      adaptByteStrings(modules?.Ciphers, utf8OrBytes);
      adapt(modules?.Crypto, 'JWT Sign', sign);
      adapt(modules?.Crypto, 'JWT Verify', verify);
      adapt(modules?.Crypto, 'Pseudo-Random Prime Generator', prime);
    },
  });
})();
