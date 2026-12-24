import { decodeSstv } from '../decoder.js';
self.onmessage = ({ data }) => {
  try {
    const result = decodeSstv(data, (progress) => self.postMessage({ progress }));
    self.postMessage(result, [result.imageData]);
  } catch (error) {
    self.postMessage({ error: error?.message || String(error) });
  }
};
