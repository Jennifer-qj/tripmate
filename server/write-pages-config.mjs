import { writeFile } from 'node:fs/promises';
import { pagesConfig } from './cloud-origin.mjs';

const target = process.argv[2];
if (!target) throw Error('缺少网页配置输出路径');
await writeFile(target, pagesConfig(process.env.VITE_TRIPMATE_API));
