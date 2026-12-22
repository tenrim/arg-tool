import { convertPuzzle } from './engine.js';

async function execute(data) {
  if (data.kind === 'example') {
    const { text, bytes } = await convertPuzzle(data);
    return { text, bytes };
  }
  if (data.kind === 'extract')
    return (await import('./radix.js')).extractAlphabet(data.text, data.options);
  if (data.kind === 'scan')
    return (await import('./eye-image.js')).readEyeImage(data.file, data.options);
  if (data.kind === 'audio')
    return (await import('./playback.js')).melodyBytes(data.midi, data.tempo);
  if (data.kind === 'clue')
    return (await import('./clue.js')).readCodecClue(data.id, data.text, data.params);
  return convertPuzzle(data);
}
self.onmessage = async ({ data }) => {
  try {
    self.postMessage({ result: await execute(data) });
  } catch (e) {
    const message = e?.message || String(e);
    self.postMessage({
      error:
        data.kind === 'clue'
          ? { message, code: e?.code === 'INPUT_INVALID' ? e.code : 'EXECUTION_FAILED' }
          : message,
    });
  }
};
