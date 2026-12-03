import { test } from "node:test";
import assert from "node:assert/strict";

function environment(t) {
  const memory = new Map();
  const replace = (key, value) => {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, {
      value,
      writable: true,
      configurable: true,
    });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  };
  replace("location", { hostname: "localhost" });
  replace("navigator", { onLine: false });
  replace("localStorage", {
    getItem: (key) => memory.get(key) || null,
    setItem: (key, value) => memory.set(key, value),
    removeItem: (key) => memory.delete(key),
  });
  return memory;
}
const snapshot = (id) => ({
  trip: { id, data: { title: id }, version: 1 },
  self: { id: "member", role: "owner" },
  members: [{ id: "member", name: "我", role: "owner" }],
  records: [
    {
      id: "record",
      kind: "item",
      version: 1,
      data: {
        name: "相机",
        type: "shared",
        status: "todo",
        assignee: "member",
        note: "",
      },
    },
  ],
});

test('a concurrent candidate schedule requires a choice and can be kept using the acknowledged version',async t=>{
  const memory=environment(t),placeId=crypto.randomUUID();
  const {plannedEventId}=await import('../planner.js');
  const base=snapshot('A');base.records=[{id:placeId,kind:'place',version:1,data:{name:'清晖园',category:'景点'}}];
  memory.set('tripmate.v3.cache.A',JSON.stringify(base));
  const store=await import('../store.js?candidate-conflict');await store.loadTrip('A');
  await store.planPlace(placeId,{date:'2026-12-10',time:'11:00'});
  const record={id:plannedEventId(placeId),kind:'event',version:2,data:{title:'清晖园',date:'2026-12-10',time:'09:00',sourcePlaceId:placeId}};
  const remote={...base,records:[...base.records,record]};
  t.mock.method(globalThis,'fetch',async(_url,options)=>{
    if(options.method==='POST')return Response.json({error:'同行人已安排这个地点',record},{status:409});
    if(options.method==='PATCH'){
      const op=JSON.parse(options.body);assert.equal(op.version,2);Object.assign(record.data,op.patch);record.version++;
      return Response.json({record});
    }
    return Response.json(remote);
  });
  navigator.onLine=true;await store.sync();assert.ok(store.conflict);
  await store.resolveConflict(true);assert.equal(store.conflict,null);assert.equal(store.pending().length,0);assert.equal(store.list('event')[0].time,'11:00');
});

test('web upload prevents concurrent edits and releases the local trip after a connection failure', async t => {
  environment(t);
  const store = await import('../store.js?upload-lock');
  await store.createTrip({ title:'本机旅行', nickname:'自己', budgetCents:0 }, true, []);
  const originalId = store.state.trip.id;
  let fail;
  t.mock.method(globalThis,'fetch',()=>new Promise((_resolve,reject)=>{fail=reject;}));
  const upload=store.publishLocal();
  assert.equal(store.writable(),false);
  await assert.rejects(store.settings({title:'不可并发修改'}),/正在上传/);
  await assert.rejects(store.createTrip({title:'另一趟'},true),/正在上传/);
  fail(Error('test connection failure'));
  await assert.rejects(upload,/云端/);
  assert.equal(store.state.trip.id,originalId);
  assert.equal(store.writable(),true);
});

test("sequential offline writes rebase their versions instead of creating a false conflict", async (t) => {
  const memory = environment(t),
    remote = snapshot("A");
  memory.set("tripmate.v3.cache.A", JSON.stringify(remote));
  const store = await import("../store.js?offline-sequence");
  await store.loadTrip("A");
  await store.edit("record", { status: "done" });
  await store.edit("record", { note: "我带电池" });
  const versions = [];
  t.mock.method(globalThis, "fetch", async (_url, request) => {
    if (request.method === "PATCH") {
      const op = JSON.parse(request.body);
      versions.push(op.version);
      assert.equal(op.version, remote.records[0].version);
      Object.assign(remote.records[0].data, op.patch);
      remote.records[0].version++;
      return Response.json({ record: structuredClone(remote.records[0]) });
    }
    return Response.json(structuredClone(remote));
  });
  navigator.onLine = true;
  await store.sync();
  assert.deepEqual(versions, [1, 2]);
  assert.equal(store.conflict, null);
  assert.equal(store.pending().length, 0);
  assert.equal(store.list("item")[0].status, "done");
  assert.equal(store.list("item")[0].note, "我带电池");
});
test("a late request from a previous trip cannot replace the newly opened trip", async (t) => {
  const memory = environment(t);
  for (const id of ["A", "B"])
    memory.set("tripmate.v3.cache." + id, JSON.stringify(snapshot(id)));
  const store = await import("../store.js?switch-inflight");
  await store.loadTrip("A");
  navigator.onLine = true;
  let finish;
  t.mock.method(
    globalThis,
    "fetch",
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const pending = store.sync();
  await store.loadTrip("B");
  finish(Response.json(snapshot("A")));
  await pending;
  assert.equal(store.state.trip.id, "B");
});

test('an attachment can be downloaded without a request body on a second client',async t=>{
  environment(t);
  const store=await import('../store.js?binary-download');
  t.mock.method(globalThis,'fetch',async(_url,options)=>{
    assert.equal(options.method,'GET');assert.equal(options.body,undefined);
    return new Response(new Uint8Array([12,34,56]),{headers:{'Content-Type':'application/octet-stream'}});
  });
  const blob=await store.request('/trips/test/files/file-id','GET',undefined,true);
  assert.deepEqual([...new Uint8Array(await blob.arrayBuffer())],[12,34,56]);
});

test('restore activates only after all attachments have been saved and preserves the original trip on storage failure', async t => {
  const memory = environment(t);
  const store = await import('../store.js?backup-activation');
  await store.createTrip({ title: '原有旅行', nickname: '自己', budgetCents: 0 }, true, []);
  const originalId = store.state.trip.id;
  const value = snapshot('backup');
  value.records = [{ id: 'vault', kind: 'vault', data: { title: '票据', file: { id: crypto.randomUUID(), size: 2, encrypted: true, name: '票据.pdf', mime: 'application/pdf' } } }];
  const { createBackup } = await import('../backup.js');
  const bundle = JSON.parse(await createBackup(value, { readFile: async () => new Uint8Array([4, 8]), encodeBase64: b => Buffer.from(b).toString('base64') }));
  const decodeBase64 = b => new Uint8Array(Buffer.from(b, 'base64'));
  await assert.rejects(store.restoreBackup(bundle, { decodeBase64, cacheFile: async () => { throw Error('存储空间不足'); } }), /空间不足/);
  assert.equal(store.state.trip.id, originalId);
  const staged = [];
  await store.restoreBackup(bundle, { decodeBase64, cacheFile: async (id, bytes) => { assert.equal(store.state.trip.id, originalId); staged.push({ id, bytes }); } });
  assert.equal(staged.length, 1);
  assert.equal(store.state.records[0].data.file.id, staged[0].id);
  assert.equal(store.state.self.role, 'owner');
  assert.equal(store.trips().length, 2);
  assert.ok(memory.has('tripmate.v3.cache.' + originalId));
});

test('embedded browsers can join without AbortSignal.timeout and an HTML gateway never becomes a session', async t => {
  const memory = environment(t);
  t.mock.method(AbortSignal, 'timeout', () => { throw Error('unsupported'); });
  const store = await import('../store.js?embedded-join');
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('<html>gateway</html>'));
  await assert.rejects(store.joinTrip('SYNTHETIC','同行人'), /未返回行程数据/);
  assert.equal(store.identity(), undefined);
  assert.equal(memory.has('tripmate.v3.session'), false);
  fetch.mock.mockImplementation(async url => url.endsWith('/session')
    ? Response.json({token:'session', user:{id:'friend',name:'同行人'}}) : Response.json(snapshot('joined')));
  await store.joinTrip('SYNTHETIC','同行人');
  assert.equal(store.state.trip.id, 'joined');
  assert.equal(memory.get('tripmate.v3.last'), 'joined');
  const calls = [];
  fetch.mock.mockImplementation(async (url, options) => {
    calls.push([new URL(url, 'https://example.org').pathname, options.method]);
    if (url.endsWith('/profile')) return Response.json({id:'friend',name:'新昵称'});
    assert.equal(options.headers.Authorization, 'Bearer session');
    return Response.json(snapshot('joined'));
  });
  await store.joinTrip('SYNTHETIC','同行人');
  assert.deepEqual(calls.splice(0), [['/api/join','POST']]);
  await store.joinTrip('SYNTHETIC','新昵称');
  assert.deepEqual(calls, [['/api/profile','PATCH'],['/api/join','POST']]);
});
