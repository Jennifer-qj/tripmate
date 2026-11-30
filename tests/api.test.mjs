import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

let service, directory;
const base = 'http://127.0.0.1:4181/api';
async function api(path, method='GET', data, token) {
  const response = await fetch(base+path, { method, headers: { 'Content-Type':'application/json', ...(token ? {Authorization:'Bearer '+token} : {}) }, body: data ? JSON.stringify(data) : undefined });
  return { status:response.status, body:await response.json() };
}
before(async () => {
  directory = await mkdtemp(path.join(tmpdir(),'tripmate-test-'));
  service = spawn(process.execPath, ['server/local.mjs'], { cwd:path.resolve(import.meta.dirname,'..'), env:{...process.env,PORT:'4181',TRIPMATE_DATA_DIR:directory}, stdio:['ignore','pipe','pipe'], windowsHide:true });
  await new Promise((resolve,reject) => { service.stdout.once('data',resolve); service.once('exit', code=>reject(Error('Test server exited '+code))); });
});
after(async () => {
  const exit = new Promise(resolve=>service.once('exit',resolve));
  service.kill(); await exit;
  if (directory && path.basename(directory).startsWith('tripmate-test-')) await rm(directory,{recursive:true,force:true});
});

test('two identities share data, reject stale writes, enforce room access and preserve uploads', async () => {
  const alice = (await api('/session','POST',{name:'阿禾'})).body;
  const bob = (await api('/session','POST',{name:'小雨'})).body;
  const stranger = (await api('/session','POST',{name:'路人'})).body;
  const created = await api('/trips','POST',{title:'顺德周末',place:'顺德'},alice.token);
  assert.equal(created.status,200);
  const trip=created.body.trip, room='/trips/'+trip.id;
  assert.equal(created.body.records.filter(r=>r.kind==='category').length,7);
  const joined=await api('/join','POST',{code:trip.code},bob.token);
  assert.equal(joined.body.members.length,2);
  const item=created.body.records.find(r=>r.kind==='item');
  const first=await api(room+'/records/'+item.id,'PATCH',{version:item.version,patch:{note:'阿禾先带'}},alice.token);
  assert.equal(first.status,200);
  const stale=await api(room+'/records/'+item.id,'PATCH',{version:item.version,patch:{note:'过期版本'}},bob.token);
  assert.equal(stale.status,409);
  assert.equal((await api(room,'GET',null,bob.token)).body.records.find(r=>r.id===item.id).data.note,'阿禾先带');
  assert.equal((await api(room,'GET',null,stranger.token)).status,403);
  await api('/join','POST',{code:trip.view_code},stranger.token);
  assert.equal((await api(room+'/records/'+item.id,'PATCH',{version:2,patch:{note:'只读写入'}},stranger.token)).status,403);
  const id=crypto.randomUUID(), expense={title:'午饭',amountCents:101,payBy:created.body.self.id,participants:joined.body.members.map(m=>m.id)};
  await api(room+'/records','POST',{id,kind:'expense',data:expense},bob.token);
  await api(room+'/records','POST',{id,kind:'expense',data:expense},bob.token);
  assert.equal((await api(room,'GET',null,alice.token)).body.records.filter(r=>r.id===id).length,1);
  const upload=await fetch(base+room+'/files',{method:'POST',headers:{Authorization:'Bearer '+alice.token,'Content-Type':'application/octet-stream','X-File-Name':'ticket.enc'},body:new Uint8Array([1,2,3,4])});
  assert.equal(upload.status,200);
  const attachment=await upload.json();
  const file=await fetch(base+room+'/files/'+attachment.id,{headers:{Authorization:'Bearer '+bob.token}});
  assert.deepEqual([...new Uint8Array(await file.arrayBuffer())],[1,2,3,4]);
  const post=await api('/posts','POST',{title:'顺德一日',text:'吃了双皮奶',place:'顺德',tripId:trip.id},alice.token);
  assert.equal(post.status,200);
  const feed=(await api('/posts','GET',null,bob.token)).body.posts;
  assert.equal(feed[0].data.title,'顺德一日');
  await api('/posts/'+post.body.id+'/like','POST',{},bob.token);
  assert.equal((await api('/posts','GET',null,alice.token)).body.posts[0].likes,1);
  assert.equal((await api(room+'/ai','POST',{question:'帮我查漏'},alice.token)).status,503);
});
