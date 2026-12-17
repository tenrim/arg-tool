import { writeFile } from 'node:fs/promises';
import { uiStyleSource, startupStylePath, startupStyleSource } from './ui-style-source.mjs';
await writeFile(new URL('../public/ui/components.css', import.meta.url), await uiStyleSource());
await writeFile(new URL('../' + startupStylePath, import.meta.url), await startupStyleSource());
console.log('Shared UI stylesheet generated.');
