// Real cancellation acceptance: no remaining isolated job after stopping startup or execution.
import fs from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { checkCancellation } from './test-sandbox-cancel.mjs';
import { runContainer, containerCommand } from '../services/forensics/process.mjs';
const { fixtures } = JSON.parse(await fs.readFile('outputs/forensics-build/fixtures.json', 'utf8'));
for (const mode of ['startup', 'running']) {
  // A stop can take several SSH connections, including the independent check.
  if (process.env.FORENSICS_TRANSPORT === 'ssh') await delay(35000);
  await checkCancellation(
    runContainer,
    { engine: 'zsteg', password: '', ...fixtures.zsteg, options: { mode: 'all' } },
    containerCommand,
    mode,
  );
}
