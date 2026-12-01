import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = fileURLToPath(new URL('../', import.meta.url));
const output = path.join(root, 'dist');
await mkdir(output, { recursive: true });
await cp(path.join(root, 'src'), path.join(output, 'src'), { recursive: true });
await cp(path.join(root, 'index.cjs'), path.join(output, 'index.cjs'));
await cp(path.resolve(root, '../../game/playable-v0.1/save-vault.js'), path.join(output, 'save-vault.cjs'));
const manifest = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
await writeFile(path.join(output, 'package.json'), JSON.stringify({ name: manifest.name, version: manifest.version,
  private: true, main: 'index.cjs', engines: manifest.engines, dependencies: manifest.dependencies }, null, 2) + '\n');
await cp(path.join(root, 'package-lock.json'), path.join(output, 'package-lock.json'));
console.log(`Cloud function bundle prepared at ${output}; not deployed.`);
