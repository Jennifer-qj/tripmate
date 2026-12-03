import { spawnSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
const root = path.resolve(import.meta.dirname, '..');
const result = spawnSync(process.execPath, [path.join(root, 'node_modules/@dcloudio/vite-plugin-uni/bin/uni.js'), 'build', '-p', 'mp-weixin'], {
  cwd:root, stdio:'inherit', env:{...process.env, UNI_OUTPUT_DIR:path.join(root,'dist/build/mp-weixin-local'), VITE_TRIPMATE_API:'http://127.0.0.1:4173'}
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
if (process.exitCode === 0) {
  const file = path.join(root,'dist/build/mp-weixin-local/project.config.json');
  const project = JSON.parse(fs.readFileSync(file,'utf8'));
  project.setting.urlCheck = false;
  fs.writeFileSync(file, JSON.stringify(project,null,2));
}
