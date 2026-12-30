import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import pkg from '../package.json' with { type: 'json' };

await mkdir('dist', { recursive: true });
await copyFile('site/style.css', 'dist/style.css');
await copyFile('site/preview.js', 'dist/preview.js');
await copyFile('site/sheep.svg', 'dist/sheep.svg');
await copyFile('docs/preview.png', 'dist/preview.png');
const template = await readFile('site/index.html', 'utf8');
await writeFile('dist/index.html', template.replaceAll('{{version}}', pkg.version));
