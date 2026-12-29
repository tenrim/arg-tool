import {
  decompose,
  remapColours,
  stegPlane,
  stegExtract,
  stegEmbed,
  stegEmbedImage,
} from './image-projects.js';
import { transformPixels } from './media.js';
self.onmessage = async ({ data }) => {
  try {
    const { action, pixels, width, height } = data;
    let result;
    if (action === 'png-read' || action === 'png-write') {
      const { encodePNG, pngSamples, expandPngSamples } = await import('./animation/core.js');
      result =
        action === 'png-write'
          ? encodePNG(pixels, width, height)
          : expandPngSamples(pngSamples(data.bytes), { preserveDepth: true });
      if (action === 'png-read' && data.associated) {
        const { unassociateTiffPixels } = await import('./image-tiff.js');
        const straight = unassociateTiffPixels(result.slice());
        self.postMessage({ result: { pixels: straight, storedPixels: result } }, [
          straight.buffer,
          result.buffer,
        ]);
        return;
      }
    } else if (action === 'adjust')
      result = transformPixels(pixels, data.mode, data.bit, data.contrast);
    else if (action === 'aperi-plane') result = decompose(pixels, data.channel, data.bit);
    else if (action === 'steg-plane')
      result = stegPlane(pixels, width, height, data.channel, data.bit);
    else if (action === 'remap') result = remapColours(pixels, data.map);
    else if (action === 'extract')
      result = await stegExtract(
        pixels,
        width,
        height,
        data.selectedBits,
        data.pixelOrder,
        data.bitOrder,
        data.channelOrder,
        data.trim,
        data.offset,
      );
    else if (action === 'embed')
      result = await stegEmbed(
        pixels,
        width,
        height,
        data.payload,
        data.selectedBits,
        data.pixelOrder,
        data.bitOrder,
        data.channelOrder,
        data.pad,
      );
    else if (action === 'embed-image')
      result = stegEmbedImage(pixels, width, height, data.hidden, data.channel, data.bit);
    else throw Error('未知图片操作');
    self.postMessage({ result }, [result.buffer]);
  } catch (error) {
    self.postMessage({ error: error?.message || String(error) });
  }
};
