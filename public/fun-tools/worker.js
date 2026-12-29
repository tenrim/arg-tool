/* Classic worker keeps original UMD dependencies intact and isolated. */
self.onmessage = async ({ data }) => {
  try {
    if (data.prepare) {
      if (['buddha-codec', 'beast-codec', 'text-steganography'].includes(data.task)) {
        await import('./text-engine.js');
        if (data.task === 'buddha-codec' && !self.CryptoJS)
          importScripts('../vendor/fun-tools/crypto-js.js');
      } else if (data.task === 'screen-drop') await import('./screen-model.js');
      else if (data.task === 'spectral-images') await import('../media.js');
      else await import('./image-engine.js');
      return;
    }
    let result;
    if (data.kind === 'qr') {
      if (!self.QRCode) importScripts('../vendor/fun-tools/qrcode.js');
      const qr = self.QRCode.create(data.packet, { errorCorrectionLevel: 'L' });
      const scale = 6,
        width = (qr.modules.size + 8) * scale,
        pixels = new Uint8ClampedArray(width * width * 4).fill(255);
      for (let y = 0; y < qr.modules.size; y++)
        for (let x = 0; x < qr.modules.size; x++)
          if (qr.modules.get(y, x)) {
            for (let yy = 0; yy < scale; yy++)
              for (let xx = 0; xx < scale; xx++) {
                const i = (((y + 4) * scale + yy) * width + (x + 4) * scale + xx) * 4;
                pixels[i] = pixels[i + 1] = pixels[i + 2] = 0;
              }
          }
      result = { width, height: width, data: pixels };
    } else if (data.kind === 'scan') {
      if (!self.jsQR) importScripts('../vendor/jsqr.js');
      const code = self.jsQR(data.image.data, data.image.width, data.image.height, {
        inversionAttempts: 'attemptBoth',
      });
      result = code?.data || null;
    } else if (data.kind === 'transfer') {
      const { prepareTransfer } = await import('./screen-model.js');
      result = await prepareTransfer(data.bytes, data.name, data.capacity);
    } else if (data.kind === 'text') {
      if (data.task === 'buddha-codec' && !self.CryptoJS)
        importScripts('../vendor/fun-tools/crypto-js.js');
      const { textTransform } = await import('./text-engine.js');
      if (data.task === 'text-steganography' && data.options.engine === 'stegcloak') {
        // StegCloak's bundled LZUTF8 creates its own UTF-8 decoder. Treat a
        // leading FEFF as payload in this single-use worker only.
        const Decoder = self.TextDecoder;
        try {
          self.TextDecoder = class extends Decoder {
            constructor(label, options) {
              super(label, { ...options, ignoreBOM: true });
            }
          };
          importScripts('../vendor/fun-tools/stegcloak.min.js');
          result = textTransform(data.task, data.text, data.options);
        } finally {
          self.TextDecoder = Decoder;
        }
      } else result = textTransform(data.task, data.text, data.options);
    } else if (data.kind === 'views') {
      const { spectrogram } = await import('../media.js');
      result = [null, data.range].map((range) =>
        spectrogram(data.pcm, data.sr, {
          fftSize: 2048,
          width: 640,
          height: 180,
          ...(range ? { minHz: range[0], maxHz: range[1] } : {}),
        }),
      );
    } else if (data.kind === 'trace') {
      const { cropPixels } = await import('./image-engine.js');
      data.image = cropPixels(data.image, data.crop);
      const { generatePCM, toBasicModeConfig } =
        await import('../vendor/fun-tools/spectrotrace.js');
      const gray = Float32Array.from({ length: data.image.width * data.image.height }, (_, i) => {
        const p = i * 4;
        return (
          (0.299 * data.image.data[p] +
            0.587 * data.image.data[p + 1] +
            0.114 * data.image.data[p + 2]) /
          255
        );
      });
      const pcm = generatePCM(
        { data: gray, width: data.image.width, height: data.image.height },
        toBasicModeConfig(data.options),
        { onProgress: (p) => self.postMessage({ progress: Math.round(p) + '%' }) },
      );
      const { wavEncode } = await import('../media.js');
      result = {
        pcm,
        sr: data.options.sampleRate,
        range: [data.options.minFreq, data.options.maxFreq],
        wav: new Blob([wavEncode([pcm], data.options.sampleRate)], { type: 'audio/wav' }),
      };
    } else {
      const engine = await import('./image-engine.js');
      if (data.kind === 'scramble-read' && data.format === 'webp') {
        const { webpPixels } = await import('../image-bitmap.js');
        const { width, height, pixels } = await webpPixels(data.file, { maxPixels: 16_000_000 });
        result = { width, height, data: pixels };
      } else if (data.kind === 'scramble-read') {
        const { pngImageBytes } = await import('../image-png.js');
        const { pngSamples, expandPngSamples } = await import('../animation/core.js');
        const maxPixels = 16_000_000,
          maxFile = 50 * 1024 * 1024;
        const bytes = pngImageBytes(new Uint8Array(await data.file.arrayBuffer()), maxPixels);
        const samples = pngSamples(bytes, 1, 1, { maxFile, maxPixels });
        result = {
          width: samples.width,
          height: samples.height,
          data: expandPngSamples(samples, { preserveDepth: true }),
        };
      } else if (data.kind === 'scramble') {
        const { encodePNG } = await import('../animation/core.js');
        const image = engine.scramble(data.image, data.reverse);
        const blob = new Blob([encodePNG(image.data, image.width, image.height)], {
          type: 'image/png',
        });
        result = { ...image, blob };
      } else if (data.kind === 'shares')
        result = engine.visualShares(data.image, data.threshold, data.scale);
      else if (data.kind === 'pack') result = engine.fileToPixels(data.bytes);
      else if (data.kind === 'unpack') result = engine.pixelsToFile(data.image);
      else throw Error('未知任务。');
    }
    self.postMessage({ result });
  } catch (error) {
    if (data.prepare) return;
    self.postMessage({ error: error.message || String(error) });
  }
};
