import { copyFile, mkdir, mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { publicFiles } from './public-assets.mjs';

const root = path.resolve(import.meta.dirname, '..');
const local = path.join(root, '.local');
await mkdir(local, { recursive: true });
const stage = await mkdtemp(path.join(local, 'gateway-'));
const sources = [...publicFiles, 'package.json', 'Dockerfile', '.dockerignore',
  'server/gateway.mjs', 'server/cloud-origin.mjs', 'server/public-assets.mjs'];
for (const file of sources) {
  const target = path.join(stage, file);
  await mkdir(path.dirname(target), { recursive: true });
  await copyFile(path.join(root, file), target);
}
console.log(stage);
