import { mountClassical } from './classical-view.js';
import { mountElements } from './element-view.js';
import { mountStrokes } from './stroke-view.js';
import { mountScore } from './score-view.js';
import { mountConstraints } from './constraints-view.js';
import { mountAlpertron } from './alpertron-view.js';
import { mountMorse } from './morse-view.js';
import { mountKeyboard } from './keyboard-view.js';
import { mountCompletion } from '../completion/views.js';
export async function mountExpansion(host, options, mountStep) {
  const results = [
    await mountStep(mountClassical, host),
    await mountStep(mountElements, host),
    await mountStep(mountStrokes, host),
    await mountStep(mountScore, host),
    await mountStep(mountConstraints, host),
    await mountStep(mountAlpertron, host),
    await mountStep(mountMorse, { host, ...options }),
    await mountStep(mountKeyboard, host),
    await mountStep(mountCompletion, host),
  ];
  const sessions = new Map(
    results.flatMap((result) =>
      result.sessions instanceof Map ? [...result.sessions] : Object.entries(result.sessions),
    ),
  );
  return {
    panels: results.flatMap((result) => result.panels),
    getSession: (id) => sessions.get(id),
  };
}
