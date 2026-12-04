import { copyFile, mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { publicFiles } from './public-assets.mjs';

const root = path.resolve(import.meta.dirname, '..');
const local = path.join(root, '.local');
await mkdir(local, { recursive: true });
const stage = await mkdtemp(path.join(local, 'gateway-'));
const sources = [...publicFiles, 'Dockerfile', '.dockerignore',
  'server/gateway.mjs', 'server/cloud-origin.mjs', 'server/public-assets.mjs',
  'server/worker.js', 'server/integrations.js', 'server/tencent-storage.mjs'];
for (const file of sources) {
  const target = path.join(stage, file);
  await mkdir(path.dirname(target), { recursive: true });
  await copyFile(path.join(root, file), target);
}
await writeFile(path.join(stage, 'package.json'), JSON.stringify({
  name: 'tripmate-gateway', private: true, type: 'module', engines: {node: '>=24'}
}, null, 2) + '\n');
// Some CloudBase images expose Node on PATH instead of the legacy SCF path.
const bootstrap = [
  '#!/bin/sh',
  'set -eu',
  'cd "$(dirname "$0")"',
  'export PORT=9000',
  'export TRIPMATE_STORAGE=tencent',
  'node_bin=$(command -v node) || node_bin=/var/lang/node24/bin/node',
  'exec "$node_bin" ./server/gateway.mjs',
  ''
].join('\n');
await writeFile(path.join(stage, 'scf_bootstrap'), bootstrap, { mode: 0o755 });
console.log(stage);
