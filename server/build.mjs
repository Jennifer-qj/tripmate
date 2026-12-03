import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
const target = path.resolve(process.argv[2] || path.join(root, 'cloud'));
const hosting = JSON.parse(fs.readFileSync(path.join(target, '.openai/hosting.json'), 'utf8'));
const shared = fs.readFileSync(path.join(root, 'shared.js'), 'utf8');
const planner = fs.readFileSync(path.join(root, 'planner.js'), 'utf8');
const integrations = fs.readFileSync(path.join(root,'server/integrations.js'),'utf8');
const worker = fs.readFileSync(path.join(root,'server/worker.js'),'utf8')
  .replace(/^import .*?;\s*/gm, '')
  .replace('export default {', 'const service = {');
const assets = {};
const mime = {html:'text/html; charset=utf-8', css:'text/css; charset=utf-8', js:'application/javascript; charset=utf-8', webmanifest:'application/manifest+json', png:'image/png'};
for (const name of ['index.html','styles.css','app.js','store.js','shared.js','backup.js','planner.js','memories.js','config.js','sw.js','manifest.webmanifest','icons/app-192.png','icons/app-512.png','icons/touch-180.png']) {
  const extension = path.extname(name).slice(1);
  const body = fs.readFileSync(path.join(root,name),extension === 'png' ? 'base64' : 'utf8');
  assets['/'+name] = [mime[extension],body];
}
const shell = `const assets = new Map(Object.entries(${JSON.stringify(assets)}));
export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path.startsWith('/api/')) return service.fetch(request,env);
    const asset = assets.get(path === '/' ? '/index.html' : path);
    if (!asset || !['GET','HEAD'].includes(request.method)) return new Response('Not found',{status:404});
    const [type,source] = asset;
    const body = request.method === 'HEAD' ? null : type === 'image/png' ? Uint8Array.from(atob(source),c=>c.charCodeAt(0)) : source;
    return new Response(body,{headers:{'Content-Type':type,'Cache-Control':'no-cache','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}});
  }
};`;
const bundle = [shared, planner, integrations, worker, shell].join('\n');
for (const dir of ['dist/server', 'dist/.openai', 'drizzle/meta', 'worker']) fs.mkdirSync(path.join(target, dir), { recursive: true });
fs.writeFileSync(path.join(target, 'worker/index.js'), bundle);
fs.writeFileSync(path.join(target, 'dist/server/index.js'), bundle);
fs.writeFileSync(path.join(target, 'dist/.openai/hosting.json'), JSON.stringify(hosting, null, 2));
const sql = fs.readFileSync(path.join(root, 'server/schema.sql'), 'utf8').trim().replace(/;\n/g, ';\n--> statement-breakpoint\n');
fs.writeFileSync(path.join(target, 'drizzle/0000_tripmate.sql'), sql);
const entries = [{ idx: 0, version: '6', when: 1796000000000, tag: '0000_tripmate', breakpoints: true }];
for (const [index,name] of fs.readdirSync(path.join(root,'server/migrations')).filter(name=>name.endsWith('.sql')).sort().entries()) {
  fs.writeFileSync(path.join(target,'drizzle',name),fs.readFileSync(path.join(root,'server/migrations',name),'utf8').trim().replace(/;\n/g,';\n--> statement-breakpoint\n'));
  entries.push({idx:index+1,version:'6',when:1796000000000+(index+1)*1000,tag:name.replace(/\.sql$/,''),breakpoints:true});
}
fs.writeFileSync(path.join(target, 'drizzle/meta/_journal.json'), JSON.stringify({ version: '7', dialect: 'sqlite', entries }, null, 2));
fs.writeFileSync(path.join(target, 'package.json'), JSON.stringify({ name: 'tripmate-cloud', type: 'module', private: true }));
fs.writeFileSync(path.join(target, '.gitignore'), 'dist/\nnode_modules/\n.env\n*.tar.gz\n');
console.log('Cloud Worker built at ' + target);
