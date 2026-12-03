import fs from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const source = path.join(root, 'dist/build/h5');
const target = path.join(root, 'dist/app-shell');
const index = await fs.readFile(path.join(source, 'index.html'), 'utf8');
if (!index.includes('/tripmate/mobile/')) throw Error('请先构建使用 /tripmate/mobile/ 基路径的 H5 工程');
await fs.mkdir(path.join(target, 'tripmate'), { recursive:true });
// Replace only this script's generated WebView assets, leaving the native projects intact.
const mobile = path.join(target, 'tripmate/mobile');
await fs.rm(mobile, {recursive:true,force:true});
await fs.cp(source, mobile, {recursive:true});
await fs.writeFile(path.join(target,'index.html'), '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>Tripmate</title></head><body><script>location.replace("./tripmate/mobile/index.html" + location.search + location.hash);</script></body></html>');
console.log('原生容器的界面已备好', target);
