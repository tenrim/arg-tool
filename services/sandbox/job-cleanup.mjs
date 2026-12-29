import { setTimeout as delay } from 'node:timers/promises';

// Docker can still be creating the container when its client is disconnected.
// Wait for removal before admitting another task. A successful but silent
// "rm -f" can mean the name was not found yet, especially over SSH.
function removeOnce(name, spawnRemoval) {
  return new Promise((resolve) => {
    const child = spawnRemoval(['rm', '-f', name], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    let removed = '';
    const timer = setTimeout(() => {
      child.kill();
      resolve(false);
    }, 4000);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      if (removed.length <= name.length) removed += chunk;
    });
    child.once('error', () => {
      clearTimeout(timer);
      resolve(false);
    });
    child.once('close', (code) => {
      clearTimeout(timer);
      resolve(code === 0 && removed.trim() === name);
    });
  });
}

export async function stopContainer(child, name, spawnRemoval) {
  child.kill();
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await delay(500);
    if (await removeOnce(name, spawnRemoval).catch(() => false)) return;
  }
}
