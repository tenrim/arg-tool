import { readFile, writeFile } from 'node:fs/promises';
import {
  generateStartupEntry,
  uiStyleSource,
  startupStylePath,
  startupStyleSource,
} from './ui-style-source.mjs';
const path = new URL('../public/index.html', import.meta.url);
const entry = await readFile(path, 'utf8');
const nextEntry = generateStartupEntry(entry);
if (nextEntry !== entry) await writeFile(path, nextEntry);
await writeFile(new URL('../public/ui/components.css', import.meta.url), await uiStyleSource());
await writeFile(new URL('../' + startupStylePath, import.meta.url), await startupStyleSource());
console.log('Shared UI styles and startup component generated.');
