import { copyFile, mkdir, mkdtemp, writeFile } from 'node:fs/promises';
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
// CloudBase HTTP functions use a fixed port and an absolute interpreter path.
await writeFile(path.join(stage, 'scf_bootstrap'),
  '#!/bin/sh\nexport PORT=9000\nexec /var/lang/node24/bin/node /var/user/server/gateway.mjs\n',
  { mode: 0o755 });
console.log(stage);
