import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {plannedEventId} from '../planner.js';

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

test('candidate scheduling is idempotent, trash recovery checks role and version, and public routes exclude private votes',async()=>{
  const owner=(await api('/session','POST',{name:'主理人'})).body,friend=(await api('/session','POST',{name:'同行人'})).body,viewer=(await api('/session','POST',{name:'旁观者'})).body;
  const created=(await api('/trips','POST',{title:'候选到行程验收',place:'顺德',startDate:'2026-12-10',endDate:'2026-12-11'},owner.token)).body;
  const room='/trips/'+created.trip.id;
  await api('/join','POST',{code:created.trip.code},friend.token);
  const joined=(await api(room,'GET',null,friend.token)).body;
  const placeId=crypto.randomUUID(),place={name:'清晖园',category:'景点',sourceURL:'https://example.com/private-note',votes:{[created.self.id]:'want'}};
  await api(room+'/records','POST',{id:placeId,kind:'place',data:place},owner.token);
  await api(room+'/records/'+placeId,'PATCH',{version:1,patch:{votes:{[joined.self.id]:'maybe'}}},friend.token);
  const saved=(await api(room,'GET',null,owner.token)).body.records.find(r=>r.id===placeId);
  assert.equal(saved.data.votes[created.self.id],'want');assert.equal(saved.data.votes[joined.self.id],'maybe');
  const id=plannedEventId(placeId),event={title:'清晖园',date:'2026-12-10',time:'09:00',durationMins:90,bufferMins:20,sourcePlaceId:placeId,done:false};
  await Promise.all([owner,friend].map(user=>api(room+'/records','POST',{id,kind:'event',data:event},user.token)));
  assert.equal((await api(room,'GET',null,owner.token)).body.records.filter(r=>r.id===id).length,1);
  await api(room+'/records/'+id,'DELETE',{version:1},owner.token);
  const trash=(await api(room+'/trash','GET',null,friend.token)).body.records;
  assert.equal(trash.find(r=>r.id===id).data.title,'清晖园');
  assert.equal((await api(room+'/trash','GET',null,viewer.token)).status,403);
  await api('/join','POST',{code:created.trip.view_code},viewer.token);
  assert.equal((await api(room+'/records/'+id+'/restore','POST',{version:2},viewer.token)).status,403);
  assert.equal((await api(room+'/records/'+id+'/restore','POST',{version:1},friend.token)).status,409);
  assert.equal((await api(room+'/records/'+id+'/restore','POST',{version:2},friend.token)).status,200);
  assert.equal((await api(room+'/records/'+id+'/restore','POST',{version:2},friend.token)).status,409);
  await api(room+'/records/'+id,'DELETE',{version:3},owner.token);
  const rescheduled={...event,time:'11:00'};
  assert.equal((await api(room+'/records','POST',{id,kind:'event',intent:'schedule',data:rescheduled},friend.token)).status,200);
  const concurrent=await api(room+'/records','POST',{id,kind:'event',intent:'schedule',data:{...rescheduled,time:'12:00'}},owner.token);
  assert.equal(concurrent.status,409);assert.equal(concurrent.body.record.data.time,'11:00');
  assert.equal((await api(room+'/records','POST',{id,kind:'event',intent:'schedule',data:rescheduled},friend.token)).status,200);
  const post=(await api('/posts','POST',{title:'公开路线',text:'一起去清晖园',tripId:created.trip.id},owner.token)).body;
  const feed=(await api('/posts','GET',null,friend.token)).body.posts.find(p=>p.id===post.id);
  assert.equal(feed.data.route[0].name,'清晖园');assert.equal(feed.data.route[0].votes,undefined);assert.equal(feed.data.route[0].sourceURL,undefined);
});
test('planning mode and confirmed transport survive an invitation, reload and mode changes', async () => {
  const owner=(await api('/session','POST',{name:'规划测试'})).body;
  const friend=(await api('/session','POST',{name:'同行测试'})).body;
  const draft={title:'双模式验证',planningMode:'flexible'};
  assert.equal((await api('/trips','POST',{...draft,startDate:'2026-12-10'},owner.token)).status,400);
  const state=(await api('/trips','POST',draft,owner.token)).body;
  assert.equal(state.trip.data.planningMode,'flexible');
  const room='/trips/'+state.trip.id;
  await api('/join','POST',{code:state.trip.code},friend.token);
  const patch={startDate:'2026-12-10',endDate:'2026-12-11',planningMode:'detailed'};
  assert.equal((await api(room,'PATCH',{version:state.trip.version,patch},owner.token)).status,200);
  const id=crypto.randomUUID(), ticket={journeyLeg:'return',date:'2026-12-11',time:'08:00',train:'G123',type:'交通',title:'返程 · G123'};
  assert.equal((await api(room+'/records','POST',{kind:'event',id,data:{...ticket,time:'25:30'}},friend.token)).status,400);
  assert.equal((await api(room+'/records','POST',{kind:'event',id,data:ticket},friend.token)).status,200);
  const reopened=(await api(room,'GET',null,owner.token)).body;
  assert.equal(reopened.trip.data.planningMode,'detailed');
  assert.equal(reopened.records.find(row=>row.id===id).data.time,'08:00');
  await api(room,'PATCH',{version:reopened.trip.version,patch:{planningMode:'flexible'}},owner.token);
  const sameTrip=(await api(room,'GET',null,friend.token)).body;
  assert.equal(sameTrip.trip.data.planningMode,'flexible');
  assert.equal(sameTrip.trip.code,state.trip.code);
  assert.equal(sameTrip.records.filter(row=>row.id===id).length,1);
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

test('optional trip dates accept a single endpoint and viewers receive no edit invite in their trip list',async()=>{
  const owner=(await api('/session','POST',{name:'发起人'})).body;
  for(const [startDate,endDate] of [['',''],['2026-12-05',''],['','2026-12-06'],['2026-12-05','2026-12-05']]){
    const result=await api('/trips','POST',{title:'待定的旅行',startDate,endDate,records:[]},owner.token);
    assert.equal(result.status,200);assert.deepEqual([result.body.trip.data.place,result.body.trip.data.startDate,result.body.trip.data.endDate],['',startDate,endDate]);
  }
  assert.equal((await api('/trips','POST',{title:'逆序',startDate:'2026-12-07',endDate:'2026-12-05'},owner.token)).status,400);
  const {trip}=(await api('/trips','POST',{title:'只读列表',records:[]},owner.token)).body;
  const reader=(await api('/session','POST',{name:'读者'})).body;
  assert.equal((await api('/join','POST',{code:trip.view_code},reader.token)).status,200);
  const listed=(await api('/trips','GET',null,reader.token)).body.trips[0];
  assert.equal(listed.id,trip.id);assert.equal(listed.code,undefined);assert.equal(listed.view_code,undefined);
});
