import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import pkg from '../package.json' with { type: 'json' };

await mkdir('dist', { recursive: true });
await copyFile('site/style.css', 'dist/style.css');
await copyFile('site/preview.js', 'dist/preview.js');
await copyFile('site/sheep.svg', 'dist/sheep.svg');
const preview = await readFile('docs/preview.png');
await writeFile('dist/preview.png', preview);
const previewHash = createHash('sha256').update(preview).digest('hex').slice(0, 8);
const template = await readFile('site/index.html', 'utf8');
await writeFile(
  'dist/index.html',
  template
    .replaceAll('{{previewVersion}}', `${pkg.version}-${previewHash}`)
    .replaceAll('{{version}}', pkg.version),
);
