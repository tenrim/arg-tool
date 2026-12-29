// Operation-level compatibility for the pinned CyberChef 11.5.0 runtime.
// These corrections run inside the shared ChefWorker, so native tasks and
// complete recipes receive identical bytes. The upstream bundle on disk is
// unchanged; this file does not patch display text or suppress failed modes.
//
// ExtractLSB's Column branch indexes interleaved RGBA as row*width*4 + col +
// channel*4. The correct location is (row*width + col)*4 + channel. Reuse the
// original Row decoder/bit selection and transpose only the resulting bits.
// This retains Jimp's supported input formats, selected channel order, bit
// numbering and fromBinary's right-aligned final partial byte. PNG dimensions
// come from IHDR (PNG specification §11.2.2); other images are decoded by the
// existing, unmodified Convert Image Format operation to obtain PNG dimensions.
//
// TCPIPChecksum folds the accumulated sum only once and uses a signed 32-bit
// shift. A second carry can remain (FFFF FFFF 0001), and sufficiently long
// input can overflow that shift. RFC 1071 §1 requires one's-complement addition
// with end-around carry: fold while adding each network-order 16-bit word,
// including a final high-order byte for odd input. Preserve Utils.hex's existing
// lowercase output with a minimum of two digits.
//
// ChiSquare omits unobserved byte values even though every one of the 256
// classes has expectation N/256. Pearson's sum includes those zero-frequency
// classes. Its equivalent sum(O_i^2)/E - N includes their contribution without
// repeatedly adding small floating-point terms. Counts/squares remain exact
// integers within the client's 32 MB limit. Keep the old empty-input sentinel
// 0 for protocol compatibility; it is not a meaningful chi-square sample.
//
// AMF3's pinned @astronautlabs/amf 0.0.6 factory assigns value to getter-only
// literal nodes, omits ArrayValue's setter, and constructs the associative-array
// terminator before its embedded string node. Capture this library's class
// registration only during the exact Encodings module's synchronous import,
// restoring Object.defineProperty in finally even if import fails. Fully check
// factory ownership, variants, markers and field syntax before changing only
// those AMF3 prototypes. Reuse the original factories and byte serializer, keep
// immutable literal getters and the decoder's existing node-tree output. If
// any shape check fails, leave the original error/behaviour intact.
// AMF0's string/value and property-key setters store UTF-16 code-unit lengths,
// but their existing serializer writes UTF-8 bytes. Fix only those measured
// lengths and the short/long-string factory boundary (65535 UTF-8 bytes).
// The original serializers, node classes and Decoder output remain in place.
// Both AMF versions delimit strings/property names by UTF-8 byte length. The
// pinned StringSerializer instead inherits BitstreamReader's C-string default,
// truncating a correctly encoded embedded NUL. After validating all four AMF
// fields and their shared serializer, set only their nullTerminated option to
// false. No global Reader behaviour, byte encoder or output schema is changed.
(() => {
  const installed = new WeakSet();
  const amfInstalled = new WeakSet();

  function inspectAMF0(roots) {
    const candidates = [...roots].filter(
      (Type) =>
        typeof Type === 'function' &&
        ['any', 'number', 'boolean', 'string', 'object', 'array', 'associativeArray'].every(
          (name) => Object.hasOwn(Type, name) && typeof Type[name] === 'function',
        ) &&
        !Object.hasOwn(Type, 'int'),
    );
    if (candidates.length !== 1 || amfInstalled.has(candidates[0])) return null;
    const Value = candidates[0],
      variants = Object.hasOwn(Value, 'ownVariants') && Value.ownVariants;
    if (
      !Array.isArray(variants) ||
      variants.length !== 15 ||
      variants.some(
        (item) => typeof item?.type !== 'function' || typeof item.discriminant !== 'function',
      )
    )
      return null;
    const markers = [0, 1, 2, undefined, 5, 6, 7, 9, 11, 12, 13, 14, 4, 15, 17];
    for (let index = 0; index < variants.length; index++) {
      const node = new variants[index].type();
      if (!(node instanceof Value) || node.marker !== markers[index]) return null;
    }
    const number = Value.number(1),
      boolean = Value.boolean(false),
      empty = Value.string('');
    if (
      number.marker !== 0 ||
      variants[0].type !== number.constructor ||
      boolean.marker !== 1 ||
      variants[1].type !== boolean.constructor ||
      empty.marker !== 2 ||
      variants[2].type !== empty.constructor ||
      empty.value !== ''
    )
      return null;
    const ShortString = variants[2].type,
      LongString = variants[9].type;
    const long = new LongString().with({ value: 'A' });
    if (
      long.marker !== 12 ||
      long.value !== 'A' ||
      !variants[2].discriminant(empty) ||
      !variants[9].discriminant(long)
    )
      return null;
    const strings = [];
    for (const [Type, node, field, width] of [
      [ShortString, empty, 'length', 16],
      [LongString, long, '_length', 32],
    ]) {
      const descriptor = Object.getOwnPropertyDescriptor(Type.prototype, 'value'),
        syntax = Type.syntax;
      if (
        Object.getPrototypeOf(Type.prototype) !== Value.prototype ||
        !descriptor?.configurable ||
        typeof descriptor.get !== 'function' ||
        typeof descriptor.set !== 'function' ||
        !Array.isArray(syntax) ||
        syntax.length !== 3 ||
        syntax[0].name !== 'marker' ||
        syntax[0].type !== Number ||
        syntax[0].length !== 8 ||
        syntax[1].name !== field ||
        syntax[1].type !== Number ||
        syntax[1].length !== width ||
        typeof syntax[1].options?.writtenValue !== 'function' ||
        syntax[1].options.writtenValue({ value: '你' }) !== 3 ||
        syntax[2].name !== '$value' ||
        syntax[2].type !== String ||
        typeof syntax[2].length !== 'function' ||
        syntax[2].length(node) !== node[field] ||
        syntax[2].options?.string?.encoding !== 'utf-8' ||
        typeof syntax[2].options?.serializer?.read !== 'function' ||
        typeof syntax[2].options?.serializer?.write !== 'function'
      )
        return null;
      strings.push({ Type, descriptor, field });
    }
    const object = Value.object({ a: null }),
      properties = object.properties;
    if (
      object.marker !== 3 ||
      !Array.isArray(properties) ||
      properties.length !== 1 ||
      properties[0].key !== 'a' ||
      properties[0].value.marker !== 5
    )
      return null;
    const Property = properties[0].constructor,
      key = Object.getOwnPropertyDescriptor(Property.prototype, 'key'),
      syntax = Property.syntax;
    const objectField = object.constructor.syntax.find((field) => field.name === 'properties');
    if (
      objectField?.options?.array?.type !== Property ||
      !key?.configurable ||
      typeof key.get !== 'function' ||
      typeof key.set !== 'function' ||
      !Array.isArray(syntax) ||
      syntax.length !== 3 ||
      syntax[0].name !== 'keyLength' ||
      syntax[0].type !== Number ||
      syntax[0].length !== 16 ||
      typeof syntax[0].options?.writtenValue !== 'function' ||
      syntax[0].options.writtenValue({ key: '你' }) !== 3 ||
      syntax[1].name !== 'key' ||
      syntax[1].type !== String ||
      typeof syntax[1].length !== 'function' ||
      syntax[1].options?.string?.encoding !== 'utf-8' ||
      syntax[2].name !== 'value' ||
      syntax[2].type !== Value ||
      syntax[2].length !== 0
    )
      return null;
    const factory = Object.getOwnPropertyDescriptor(Value, 'string');
    if (!factory?.writable || !factory.configurable || typeof factory.value !== 'function')
      return null;
    return { Value, ShortString, LongString, Property, key, strings, factory };
  }

  function patchAMF0(shape) {
    if (!shape) return;
    const { Value, ShortString, LongString, Property, key, strings, factory } = shape;
    const encoder = new TextEncoder();
    for (const { Type, descriptor, field } of strings)
      Object.defineProperty(Type.prototype, 'value', {
        ...descriptor,
        set(value) {
          descriptor.set.call(this, value);
          this[field] = encoder.encode(value).length;
        },
      });
    Object.defineProperty(Property.prototype, 'key', {
      ...key,
      set(value) {
        key.set.call(this, value);
        const bytes = encoder.encode(value).length;
        if (bytes > 0xffff) throw new RangeError('AMF0 对象属性名不能超过 65535 个 UTF-8 字节。');
        this.keyLength = bytes;
      },
    });
    Object.defineProperty(Value, 'string', {
      ...factory,
      value(value) {
        if (typeof value !== 'string') return new ShortString().with({ value });
        const Type = encoder.encode(value).length > 0xffff ? LongString : ShortString;
        return new Type().with({ value });
      },
    });
    amfInstalled.add(Value);
  }

  function inspectAMF3(roots) {
    const candidates = [...roots].filter(
      (Type) =>
        typeof Type === 'function' &&
        ['any', 'int', 'array', 'boolean', 'double', 'string', 'object'].every(
          (name) => Object.hasOwn(Type, name) && typeof Type[name] === 'function',
        ) &&
        !Object.hasOwn(Type, 'number'),
    );
    if (candidates.length !== 1 || amfInstalled.has(candidates[0])) return null;
    const Value = candidates[0];
    const variants = Object.hasOwn(Value, 'ownVariants') && Value.ownVariants;
    if (
      !Array.isArray(variants) ||
      variants.length !== 7 ||
      variants.some(
        (item) => typeof item?.type !== 'function' || typeof item.discriminant !== 'function',
      )
    )
      return null;
    const expected = [undefined, null, false, true];
    const nodes = [Value.undefined, Value.null, Value.boolean(false), Value.boolean(true)];
    const descriptors = [];
    for (let marker = 0; marker < nodes.length; marker++) {
      const node = nodes[marker],
        prototype = Object.getPrototypeOf(node);
      const descriptor = Object.getOwnPropertyDescriptor(prototype, 'value');
      if (
        node.marker !== marker ||
        !(node instanceof Value) ||
        Object.getPrototypeOf(prototype) !== Value.prototype ||
        !descriptor ||
        typeof descriptor.get !== 'function' ||
        descriptor.set !== undefined ||
        !descriptor.configurable ||
        !Object.is(descriptor.get.call(node), expected[marker]) ||
        variants[marker].type !== node.constructor ||
        !variants[marker].discriminant(node)
      )
        return null;
      descriptors.push({ prototype, descriptor });
    }
    const integer = Value.int(1),
      double = Value.double(1),
      string = Value.string(''),
      array = Value.array([]);
    if (
      integer.marker !== 4 ||
      double.marker !== 5 ||
      string.marker !== 6 ||
      array.marker !== 9 ||
      variants[4].type !== integer.constructor ||
      variants[5].type !== double.constructor ||
      !variants[4].discriminant(integer) ||
      !variants[5].discriminant(double) ||
      new variants[6].type().marker !== undefined ||
      !variants[6].discriminant(array) ||
      !(array instanceof variants[6].type)
    )
      return null;
    const ArrayType = array.constructor;
    if (Object.hasOwn(ArrayType.prototype, 'value') || !Object.isExtensible(ArrayType.prototype))
      return null;
    const syntax = ArrayType.syntax;
    if (
      !Array.isArray(syntax) ||
      syntax.length !== 4 ||
      syntax[0].name !== 'marker' ||
      syntax[0].length !== 8 ||
      syntax[1].name !== '$denseLengthOrReference' ||
      syntax[1].length !== 0 ||
      syntax[2].name !== 'associativeValues' ||
      syntax[2].type !== Array ||
      syntax[2].length !== 0 ||
      syntax[3].name !== '$values' ||
      syntax[3].type !== Array ||
      syntax[3].options?.array?.type !== Value ||
      typeof syntax[3].length !== 'function'
    )
      return null;
    const AssociativeType = syntax[2].options?.array?.type;
    const StringType = string.stringOrReference?.constructor;
    if (typeof AssociativeType !== 'function' || typeof StringType !== 'function') return null;
    const assocSyntax = AssociativeType.syntax,
      stringSyntax = StringType.syntax;
    const key = Object.getOwnPropertyDescriptor(AssociativeType.prototype, 'key');
    if (
      assocSyntax?.length !== 2 ||
      assocSyntax[0].name !== '$key' ||
      assocSyntax[0].type !== StringType ||
      assocSyntax[1].name !== 'value' ||
      assocSyntax[1].type !== Value ||
      !key?.configurable ||
      typeof key.get !== 'function' ||
      typeof key.set !== 'function' ||
      stringSyntax?.length !== 2 ||
      stringSyntax[0].name !== '$lengthOrReference' ||
      stringSyntax[1].name !== '$value'
    )
      return null;
    return { Value, ArrayType, AssociativeType, StringType, descriptors, key };
  }

  function patchAMF3(shape) {
    if (!shape) return;
    const { Value, ArrayType, AssociativeType, StringType, descriptors, key } = shape;
    for (const { prototype, descriptor } of descriptors) {
      Object.defineProperty(prototype, 'value', {
        ...descriptor,
        set(value) {
          if (!Object.is(value, descriptor.get.call(this)))
            throw new TypeError('AMF3 字面类型与输入值不一致。');
        },
      });
    }
    Object.defineProperty(AssociativeType.prototype, 'key', {
      ...key,
      set(value) {
        if (this.$key === undefined) this.$key = new StringType();
        key.set.call(this, value);
      },
    });
    Object.defineProperty(ArrayType.prototype, 'value', {
      configurable: true,
      get() {
        const result = (this.values || []).map((node) => node.value);
        for (const item of this.associativeValues || [])
          Object.defineProperty(result, item.key, {
            value: item.value.value,
            writable: true,
            enumerable: true,
            configurable: true,
          });
        return result;
      },
      set(value) {
        if (!Array.isArray(value)) throw new TypeError('AMF3 数组需要数组输入。');
        const node = Value.array(value);
        this.values = node.values;
        this.associativeValues = node.associativeValues;
      },
    });
    amfInstalled.add(Value);
  }

  function inspectAMFNulFields(amf0, amf3) {
    if (!amf0 || !amf3) return null;
    const specifications = [
      [amf0.ShortString, '$value', true],
      [amf0.LongString, '$value', true],
      [amf0.Property, 'key', true],
      [amf3.StringType, '$value', false],
    ];
    const fields = [];
    let serializerType;
    for (const [Type, name, hasEncoding] of specifications) {
      const matches = Type.syntax.filter((field) => field.name === name);
      if (matches.length !== 1) return null;
      const field = matches[0],
        options = field.options;
      if (
        field.containingType !== Type ||
        field.type !== String ||
        typeof field.length !== 'function' ||
        !options ||
        typeof options.serializer?.read !== 'function' ||
        typeof options.serializer?.write !== 'function'
      )
        return null;
      if (hasEncoding) {
        if (options.string?.encoding !== 'utf-8') return null;
      } else if (options.string !== undefined && options.string?.encoding !== 'utf-8') return null;
      if (options.string?.nullTerminated !== undefined && options.string.nullTerminated !== false)
        return null;
      serializerType ??= options.serializer.constructor;
      if (options.serializer.constructor !== serializerType || !Object.isExtensible(options))
        return null;
      const descriptor = Object.getOwnPropertyDescriptor(options, 'string');
      if (descriptor && (!descriptor.writable || !descriptor.configurable)) return null;
      fields.push(field);
    }
    return new Set(fields).size === 4 ? fields : null;
  }

  function patchAMFNulFields(fields) {
    if (!fields) return;
    for (const field of fields)
      field.options.string = { ...(field.options.string || {}), nullTerminated: false };
  }

  function observeDefinitions(importModule, observe) {
    const define = Object.defineProperty;
    let active = true;
    Object.defineProperty = function (target, key, descriptor) {
      const result = Reflect.apply(define, this, arguments);
      if (active) observe(target, key, descriptor);
      return result;
    };
    try {
      importModule();
    } finally {
      active = false;
      Object.defineProperty = define;
    }
  }

  function importEncodings(importModule) {
    const roots = new Set();
    observeDefinitions(importModule, (target, key, descriptor) => {
      if (key === 'ownVariants' && Array.isArray(descriptor?.value)) roots.add(target);
    });
    let amf3, amf0, nulFields;
    try {
      amf3 = inspectAMF3(roots);
      amf0 = inspectAMF0(roots);
      nulFields = inspectAMFNulFields(amf0, amf3);
    } catch {
      return;
    }
    patchAMF3(amf3);
    patchAMF0(amf0);
    patchAMFNulFields(nulFields);
  }

  function pngDimensions(input) {
    const bytes = new Uint8Array(input);
    if (
      bytes.length < 24 ||
      ![137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value)
    )
      return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (view.getUint32(8) !== 13 || view.getUint32(12) !== 0x49484452) return null;
    const width = view.getUint32(16),
      height = view.getUint32(20);
    if (!width || !height || !Number.isSafeInteger(width * height))
      throw new Error('CyberChef 图片尺寸无效。');
    return { width, height };
  }

  async function dimensions(input, imageModule) {
    const direct = pngDimensions(input);
    if (direct) return direct;
    // Keep decoding in the original Jimp implementation. Browser image APIs
    // would silently narrow upstream TIFF/BMP/GIF input support.
    const converter = new imageModule['Convert Image Format']();
    const png = await converter.run(input, ['PNG', 80, 'Auto', 1]);
    const converted = pngDimensions(png);
    if (!converted) throw new Error('CyberChef 无法读取转换后的图片尺寸。');
    return converted;
  }

  function columnBits(rowBytes, width, height, channels) {
    const totalBits = width * height * channels;
    if (!Number.isSafeInteger(totalBits) || rowBytes.length !== Math.ceil(totalBits / 8))
      throw new Error('CyberChef 图像位数据与尺寸不一致。');
    const output = [];
    const partial = totalBits % 8;
    const last = rowBytes.length - 1;
    let byte = 0,
      count = 0;
    for (let column = 0; column < width; column++) {
      for (let row = 0; row < height; row++) {
        for (let channel = 0; channel < channels; channel++) {
          const bitIndex = (row * width + column) * channels + channel;
          const byteIndex = Math.floor(bitIndex / 8);
          const bitsInByte = byteIndex === last && partial ? partial : 8;
          const shift = bitsInByte - 1 - (bitIndex % 8);
          byte = (byte << 1) | ((rowBytes[byteIndex] >>> shift) & 1);
          if (++count === 8) {
            output.push(byte);
            byte = 0;
            count = 0;
          }
        }
      }
    }
    if (count) output.push(byte);
    return output;
  }

  function patchLSB(imageModule) {
    const Operation = imageModule?.['Extract LSB'];
    if (!Operation || !imageModule['Convert Image Format'] || installed.has(Operation.prototype))
      return;
    const original = Operation.prototype.run;
    Operation.prototype.run = async function (input, args) {
      if (args[4] !== 'Column') return original.call(this, input, args);
      const rowArgs = args.slice();
      rowArgs[4] = 'Row';
      const channels = rowArgs.slice(0, 4).filter((value) => value !== '').length;
      const rowBytes = await original.call(this, input, rowArgs);
      const { width, height } = await dimensions(input, imageModule);
      return columnBits(rowBytes, width, height, channels);
    };
    installed.add(Operation.prototype);
  }

  function patchChecksum(cryptoModule) {
    const Operation = cryptoModule?.['TCP/IP Checksum'];
    if (!Operation || installed.has(Operation.prototype)) return;
    Operation.prototype.run = function (input) {
      const bytes = new Uint8Array(input);
      let sum = 0;
      for (let index = 0; index < bytes.length; index += 2) {
        sum += (bytes[index] << 8) | (bytes[index + 1] || 0);
        // Fold on each word, so the accumulator never reaches a signed
        // 32-bit boundary even for the client's maximum-size input.
        sum = (sum & 0xffff) + Math.floor(sum / 0x10000);
      }
      while (sum > 0xffff) sum = (sum & 0xffff) + Math.floor(sum / 0x10000);
      return (0xffff - sum).toString(16).padStart(2, '0');
    };
    installed.add(Operation.prototype);
  }

  function patchChiSquare(defaultModule) {
    const Operation = defaultModule?.['Chi Square'];
    if (!Operation || installed.has(Operation.prototype)) return;
    Operation.prototype.run = function (input) {
      const bytes = new Uint8Array(input);
      if (!bytes.length) return 0;
      const counts = new Uint32Array(256);
      for (const byte of bytes) counts[byte]++;
      let sumSquares = 0;
      for (const count of counts) sumSquares += count * count;
      return sumSquares / (bytes.length / 256) - bytes.length;
    };
    installed.add(Operation.prototype);
  }

  function adapt(module, name, run) {
    const prototype = module?.[name]?.prototype;
    if (!prototype || installed.has(prototype)) return;
    const original = prototype.run;
    prototype.run = function (input, args) {
      return run(input, args, original.bind(this));
    };
    installed.add(prototype);
  }

  function installTimeOperations(core, base) {
    const load = () => import(new URL('./chef-tools/date-time.js', base).href);
    const Translate = core?.['Translate DateTime Format'];
    if (Translate && !installed.has(Translate.prototype)) {
      const run = Translate.prototype.run;
      let formatter;
      const translate = (input, args) => run.call((formatter ||= new Translate()), input, args);
      for (const name of ['Parse DateTime', 'Translate DateTime Format', 'DateTime Delta'])
        adapt(core, name, async (...values) => (await load()).dateTime(name, translate, ...values));
    }
    adapt(core, 'To UNIX Timestamp', async (...values) => (await load()).toUnix(...values));
    // The original numeric Dish conversion uses parseFloat before run().
    typedInput(core, 'From UNIX Timestamp', 'string', async (...values) =>
      (await load()).fromUnix(...values),
    );
  }

  function installTextOperations(modules, base) {
    const core = modules?.Default;
    const load = () => import(new URL('./chef-tools/text-operations.js', base).href);
    const text =
      (name) =>
      async (...values) =>
        (await load())[name](...values);
    adapt(core, 'Parse colour code', text('colourCode'));
    adapt(core, 'From Charcode', text('fromCharcode'));
    adapt(modules?.Regex, 'Extract email addresses', text('emailAddresses'));
    typedInput(core, 'Unicode Text Format', utf8OrBytes, text('unicodeFormat'), 'ArrayBuffer');
    typedInput(core, 'Hamming Distance', utf8OrBytes, async (input, args) =>
      (await load()).hammingDistance(input, args, core['From Hex']),
    );
    for (const name of ['Head', 'Tail', 'Unique', 'Sort', 'Filter', 'Shuffle', 'File Tree']) {
      const index = name === 'File Tree' ? 1 : 0;
      adapt(name === 'Filter' ? modules?.Regex : core, name, (input, args, original) =>
        args[index] === 'Nothing (separate chars)'
          ? text('characterItems')(input, args, original)
          : original(input, args),
      );
    }
  }

  // Run the same checks for a single task and an intermediate recipe step.
  // Only load the parsers for operations that actually use them.
  function installDataOperations(modules, base) {
    const table =
      (fn) =>
      async (...args) => {
        const data = await import(new URL('./chef-tools/structured-data.js', base).href);
        return data[fn](...args);
      };
    const xml = (compact) => async (input, args) => {
      const { xmlLayout } = await import(new URL('./chef-tools/xml-layout.js', base).href);
      return xmlLayout(input, args, compact);
    };
    const core = modules?.Default;
    for (const [name, fn] of [
      ['JSON to CSV', 'jsonTable'],
      ['JSON to YAML', 'toYaml'],
    ]) {
      const Operation = core?.[name];
      if (!Operation || installed.has(Operation.prototype)) continue;
      // Reading as JSON here would lose the original digits before run().
      core[name] = class extends Operation {
        constructor() {
          super();
          Object.defineProperty(this, 'inputType', { value: 'string' });
        }
      };
      adapt(core, name, table(fn));
    }
    // csvRows owns the one optional file signature. Do not consume a second
    // U+FEFF (the first column's data) at the byte/string boundary.
    typedInput(core, 'CSV to JSON', literalText, table('csvToJson'));
    adapt(core, 'YAML to JSON', table('fromYaml'));
    adapt(modules?.Code, 'JSON Beautify', table('jsonLayout'));
    adapt(modules?.Code, 'JSON Minify', table('jsonLayout'));
    adapt(modules?.Code, 'XML Beautify', xml(false));
    adapt(modules?.Code, 'XML Minify', xml(true));
    // XPathExpression.mjs:53–61 ignores recoverable parser errors, which
    // otherwise result in an incomplete node set (or a false zero matches).
    adapt(modules?.Code, 'XPath expression', async (input, args, original) => {
      const { checkXmlDocument } = await import(new URL('./chef-tools/xml-layout.js', base).href);
      checkXmlDocument(input);
      return original(input, args);
    });
    // Unlike DishJSON consumers, these operations parse a string themselves.
    for (const [module, name] of [
      [modules?.Code, 'JPath expression'],
      [modules?.Code, 'Jsonata Query'],
      [modules?.Serialise, 'BSON serialise'],
    ]) {
      adapt(module, name, async (input, args, original) => {
        if (input) {
          const { parseJson } = await import(new URL('./chef-tools/structured-data.js', base).href);
          const document = parseJson(input, false);
          // BSONSerialise.mjs:40–45 forwards JSON.parse to serialize().
          // Its null root is treated as an empty document, unlike a null field.
          if (
            name === 'BSON serialise' &&
            (!document || typeof document !== 'object' || Array.isArray(document))
          )
            throw Error(
              'BSON 文档的最外层需要 JSON 对象。请把数组、空值或其他单值放在对象的字段中。',
            );
        }
        return original(input, args);
      });
    }
    // PHP strings carry byte lengths. Preserve UTF-8 for both directions,
    // even if all characters happen to fit in Latin-1.
    typedInput(core, 'PHP Serialize', 'JSON', table('phpSerialize'), 'ArrayBuffer');
    typedInput(core, 'PHP Deserialize', 'string', table('phpDeserialize'), 'ArrayBuffer');
  }

  // Recipe.mjs:207 asks Dish for the operation's declared input type before
  // run(). For these operations keep binary dishes intact and encode actual
  // strings as UTF-8, including U+0080–00FF (Utils.mjs:476–488 uses Latin-1).
  const utf8OrBytes = Symbol('utf8OrBytes'),
    literalText = Symbol('literalText');
  function installDishBoundary(base) {
    if (!self.chef?.dish) return;
    const dish = Object.getPrototypeOf(self.chef.dish);
    if (!installed.has(dish)) {
      const get = dish.get;
      // DishJSON.mjs:20 uses the same content-dependent binary string
      // conversion as plain text. JSON always crosses byte boundaries as UTF-8,
      // including a JSON result reused by another step of the same recipe.
      const toBuffer = dish._toArrayBuffer;
      dish._toArrayBuffer = function () {
        if (this.type !== 6) return toBuffer.call(this);
        this.value = new TextEncoder().encode(JSON.stringify(this.value, null, 4) ?? '').buffer;
        return Promise.resolve();
      };
      dish.get = function (type) {
        // DishJSON.mjs:28 parses the original bytes as Number. Validate the
        // source once before that narrowing, on every intermediate recipe
        // step as well as single operations. Do not reparse an existing dish.
        if ((type === 'JSON' || type === 6) && this.type !== 6) {
          return import(new URL('./chef-tools/structured-data.js', base).href).then(
            async ({ parseJson }) => {
              const parsed = parseJson(await get.call(this, 'string'), false);
              this.set(parsed, 6);
              return parsed;
            },
          );
        }
        // Utils.byteArrayToUtf8 consumes a leading EF BB BF. In operations
        // that enumerate/escape characters that scalar is itself a clue.
        // Parsers that request literal text own their signature handling.
        if (type === literalText) {
          const bytes =
            this.value instanceof ArrayBuffer
              ? new Uint8Array(this.value)
              : this.type === 0
                ? this.value
                : null;
          if (bytes?.[0] === 239 && bytes[1] === 187 && bytes[2] === 191) {
            try {
              return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
                Array.isArray(bytes) ? new Uint8Array(bytes) : bytes,
              );
            } catch {
              // A non-UTF-8 binary string must still use the original fallback.
            }
          }
          return get.call(this, 'string');
        }
        if (type !== utf8OrBytes) return get.call(this, type);
        if (this.type === 1) return new TextEncoder().encode(this.value).buffer;
        return get.call(this, 'ArrayBuffer');
      };
      installed.add(dish);
    }
  }
  function typedInput(module, name, inputType, run, outputType) {
    const Operation = module?.[name];
    if (!Operation || installed.has(Operation.prototype)) return;
    module[name] = class extends Operation {
      constructor() {
        super();
        Object.defineProperty(this, 'inputType', { value: inputType });
        if (outputType) {
          // Operation.mjs:120–142 retains the original presentation type
          // once initialized. Keep the final step in the same byte format.
          if (this.presentType === this.outputType) this.presentType = outputType;
          this.outputType = outputType;
        }
      }
    };
    if (run) adapt(module, name, run);
    else installed.add(module[name].prototype);
  }

  function unescapeString(input, args, original) {
    // EscapeString uses jsesc, but Utils.parseEscapedChars in 11.5.0
    // omits the backtick escape. Consume literal backslash pairs first.
    return original(
      input.replace(/\\(\\|`)/g, (match, ch) => (ch === '`' ? '\\x60' : match)),
      args,
    );
  }

  function encodeBase92(input, args, original) {
    // ToBase92.mjs:38 treats each charCodeAt as exactly one octet.
    const bytes = new Uint8Array(input);
    let text = '';
    for (let i = 0; i < bytes.length; i += 8192)
      text += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return original(text, args);
  }

  function encodeBase85(input, args, original) {
    const encoded = original(input, args);
    const tail = input.byteLength % 4;
    if (!tail || new Uint8Array(input, input.byteLength - tail).some(Boolean)) return encoded;
    // ToBase85.mjs:63–86 pads before choosing the "z" abbreviation. Ask
    // the engine to identify Standard even for a fully expanded alphabet.
    if (original(new ArrayBuffer(4), [args[0], false]) !== 'z') return encoded;
    const end = args[1] ? encoded.length - 3 : encoded.length - 1;
    return encoded[end] === 'z'
      ? encoded.slice(0, end) + '!'.repeat(tail + 1) + encoded.slice(end + 1)
      : encoded;
  }

  function swapBytes(input, args, original) {
    const [format, width, pad] = args;
    if (!Number.isSafeInteger(width) || width <= 0 || width > 32 * 1024 * 1024)
      throw Error('字长需要是 1 至 33554432 之间的整数。');
    if (format === 'Hex')
      return new TextEncoder().encode(original(new TextDecoder().decode(input), args)).buffer;
    // SwapEndianness.mjs:70–72,103–105 interprets Raw as a string twice.
    // Reverse each *byte* span, including padding, without a Unicode round trip.
    const size = pad ? Math.ceil(input.byteLength / width) * width : input.byteLength;
    if (size > 32 * 1024 * 1024) throw Error('补齐后结果超过 32 MB，请缩小输入或字长。');
    const output = new Uint8Array(size);
    output.set(new Uint8Array(input));
    if (width > 1) for (let i = 0; i < size; i += width) output.subarray(i, i + width).reverse();
    return output.buffer;
  }

  function installCompression(module, base) {
    const bytes = () => import(new URL('./chef-tools/lzma-bytes.js', base).href);
    adapt(module, 'LZMA Compress', async (input, args, original) => {
      const { withEndMarker } = await bytes();
      return withEndMarker(await original(input, args));
    });
    adapt(module, 'LZMA Decompress', async (input) => {
      // The original JS text heuristic has already collapsed C0 80 and
      // E0 80 80 into the same value before the operation gets its result.
      const { lzmaBytes } = await bytes();
      return lzmaBytes(input, (count) =>
        self.sendStatusMessage?.('已解压 ' + count / 1048576 + ' MiB'),
      );
    });
  }

  function railFence(input, args, original) {
    if (!args.every(Number.isSafeInteger)) throw new Error('栅栏栏数和偏移量必须为整数。');
    // Both pinned operations use only .length and [index]. Preserve scalar
    // boundaries without changing either transposition or offset conventions.
    return original(/[\uD800-\uDBFF]/.test(input) ? Array.from(input) : input, args);
  }

  function checksum(input, args, original) {
    if (args[0] === 'Custom') {
      const width = String(args[1]?.string ?? '').trim();
      if (!/^\d+$/.test(width) || !Number.isSafeInteger(Number(width)) || Number(width) < 1)
        throw new Error('自定义 CRC 的位宽必须是正整数。');
    }
    return original(input, args);
  }

  function transition(input, args, original) {
    const normalized = input
      .split(/\r?\n/)
      .map((line) => {
        if (!line.includes(':') || line.includes('/')) return line;
        const address = line.toLowerCase();
        if (!address.includes('.')) return address;
        const start = address.lastIndexOf(':') + 1;
        const octets = address.slice(start).split('.');
        if (octets.length !== 4 || octets.some((n) => !/^(0|[1-9]\d{0,2})$/.test(n) || +n > 255))
          throw new Error('IPv6 地址末尾需要四段 0–255 的 IPv4 十进制数。');
        const hex = octets.map((n) => (+n).toString(16).padStart(2, '0')).join('');
        return address.slice(0, start) + hex.slice(0, 4) + ':' + hex.slice(4);
      })
      .join('\n');
    return original(normalized, args);
  }

  function changeIpFormat(input, args, original) {
    // ChangeIPFormat.mjs:64–79 uses parseInt on each token and later
    // coerces the result to 32 bits. Check each entire field *before* that.
    const lines = input.split(/\r\n?|\n/).map((value, index) => {
      const line = value.trim();
      if (!line) return '';
      switch (args[0]) {
        case 'Dotted Decimal': {
          const parts = line.split('.');
          if (parts.length === 4 && parts.every((n) => /^\d{1,3}$/.test(n) && Number(n) <= 255))
            return line;
          break;
        }
        case 'Decimal':
          if (/^\d+$/.test(line) && Number(line) <= 0xffffffff) return line;
          break;
        case 'Octal': {
          const octal = line.replace(/^0o/i, '');
          if (/^[0-7]+$/.test(octal) && parseInt(octal, 8) <= 0xffffffff) return octal;
          break;
        }
        case 'Hex':
          if (/^(?:0x|\\x)?[\da-f]{2}(?:[\s,:-]*(?:0x|\\x)?[\da-f]{2}){3}$/i.test(line))
            return line.replace(/(?:0x|\\x)|[\s,:-]/gi, '');
          break;
      }
      throw Error(
        '第 ' +
          (index + 1) +
          ' 行不是有效 IPv4 地址。请使用四段 0–255 的十进制数或指定进制的无符号 32 位值。',
      );
    });
    return original(lines.join('\n'), args);
  }

  function parseUri(input, args, original) {
    // ParseURI.mjs:36 uses a legacy URL parser. An authority is introduced
    // by "//", independently of whether the reference includes a scheme.
    const text = input.trim();
    if (text.startsWith('//')) {
      const result = original('http:' + text, args).replace(/^Protocol:\thttp:\n/, '');
      return /^\/\/[^/?#]*(?:[?#]|$)/.test(text)
        ? result.replace(/^Path name:\t\/\n/m, '')
        : result;
    }
    const scheme = /^[a-z][a-z\d+.-]*:/i.exec(text)?.[0];
    if (!scheme || text.startsWith('//', scheme.length)) return original(text, args);
    const rest = text.slice(scheme.length);
    const boundary = rest.search(/[?#]/);
    const path = boundary < 0 ? rest : rest.slice(0, boundary);
    return (
      'Protocol:\t' +
      scheme.toLowerCase() +
      '\n' +
      (path ? 'Path name:\t' + path + '\n' : '') +
      (boundary < 0 ? '' : original(rest.slice(boundary), args))
    );
  }

  async function plist(input, args, original) {
    // DOMParser lives on the page. Ask the same parser as clue analysis to
    // prepare this exact step, even when previous recipe steps produced it.
    const { port1, port2 } = new MessageChannel();
    try {
      const prepared = await new Promise((resolve, reject) => {
        port1.onmessage = ({ data }) =>
          data.error ? reject(new Error(data.error)) : resolve(data);
        port1.onmessageerror = () => reject(new Error('属性列表解析结果无效。'));
        self.postMessage({ action: 'preparePlist', data: { input, port: port2 } }, [port2]);
      });
      if (prepared.binary) return prepared.binary;
      const text = original(prepared.text, args);
      const tokens = new RegExp(prepared.marker + '(\\d+)', 'g');
      return text.replace(tokens, (_, index) => prepared.values[Number(index)]);
    } finally {
      port1.close();
    }
  }

  self.CyberChefOperationCorrections = Object.freeze({
    importEncodings,
    apply(modules, base) {
      installDishBoundary(base);
      installCompression(modules?.Compression, base);
      installDataOperations(modules, base);
      installTextOperations(modules, base);
      typedInput(modules?.Default, 'To Base85', utf8OrBytes, encodeBase85);
      typedInput(modules?.Default, 'Swap endianness', utf8OrBytes, swapBytes, 'ArrayBuffer');
      typedInput(modules?.Default, 'To Base92', utf8OrBytes, encodeBase92);
      typedInput(modules?.Default, 'P-list Viewer', utf8OrBytes, plist);
      for (const name of ['To Charcode', 'Escape string', 'Escape Unicode Characters'])
        typedInput(modules?.Default, name, literalText);
      typedInput(modules?.Encodings, 'To HTML Entity', literalText);
      typedInput(modules?.Default, 'Unescape string', literalText, unescapeString);
      adapt(modules?.Default, 'CRC Checksum', checksum);
      adapt(modules?.Default, 'IPv6 Transition Addresses', transition);
      adapt(modules?.Default, 'Parse IPv6 address', (input, args, original) =>
        transition(input.trim(), args, original),
      );
      adapt(modules?.Default, 'Change IP format', changeIpFormat);
      adapt(modules?.URL, 'Parse URI', parseUri);
      installTimeOperations(modules?.Default, base);
      const coordinates = () => import(new URL('./chef-tools/coordinate-format.js', base).href);
      adapt(modules?.Default, 'Haversine distance', async (input) =>
        (await coordinates()).haversine(input),
      );
      adapt(modules?.Hashing, 'Convert co-ordinate format', async (...values) =>
        (await coordinates()).convertCoordinates(...values),
      );
      for (const direction of ['Encode', 'Decode'])
        adapt(modules?.Ciphers, 'Rail Fence Cipher ' + direction, railFence);
      self.ChefWorkerCrypto?.apply(modules, adapt, utf8OrBytes);
      patchLSB(modules?.Image);
      patchChecksum(modules?.Crypto);
      self.ChefWorkerMedia?.apply(modules, adapt, dimensions, pngDimensions);
      patchChiSquare(modules?.Default);
    },
  });
})();
