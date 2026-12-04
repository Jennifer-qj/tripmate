import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createTencentStorage, fileQueries, statementId } from '../server/tencent-storage.mjs';
import { registeredQueries } from '../server/tencent-schema.mjs';
import { forwardTripmate } from '../server/sites-bridge.mjs';

test('Tencent sends separate bound values and preserves attachment bytes across chunks', async () => {
  const pieces = new Map(), calls = [], bytes = randomBytes(800000);
  const send = async (url, options) => {
    assert.equal(new URL(url).hostname,'unit-test.api.tcloudbasegateway.com');
    assert.equal(options.headers.Authorization,'Bearer publishable');
    const {ops,service_proof}=JSON.parse(options.body);
    assert.equal(service_proof,'service-only');
    calls.push(ops);
    return Response.json(ops.map(({id,args})=>{
      let results=[];
      if(id===statementId(fileQueries.put)) pieces.set(args[1],args[2]);
      if(id===statementId(fileQueries.length)) results=[{parts:pieces.size}];
      if(id===statementId(fileQueries.get)) results=[{content:pieces.get(args[1])}];
      if(id===statementId(fileQueries.remove)) pieces.clear();
      return {results,meta:{changes:0}};
    }));
  };
  const {DB,BUCKET}=createTencentStorage('unit-test','publishable','service-only',send);
  const select='SELECT * FROM tm_members WHERE trip_id=? AND user_id=?';
  await DB.batch([DB.prepare(select).bind("游客 'A'","B"),DB.prepare(select).bind(null,'')]);
  assert.deepEqual(calls[0],[{id:statementId(select),args:["游客 'A'","B"]},{id:statementId(select),args:[null,'']}]);
  await BUCKET.put('photo',bytes);assert.ok(pieces.size>3);
  assert.deepEqual((await BUCKET.get('photo')).body,bytes);
  await BUCKET.delete('photo');assert.equal(await BUCKET.get('photo'),null);
  const catalog=registeredQueries();
  assert.ok(catalog.every(x=>/^(SELECT |INSERT INTO |UPDATE tm_|DELETE FROM )/.test(x.query)));
  assert.ok(catalog.find(x=>x.id===statementId(select)));
  assert.ok(catalog.some(x=>x.admission&&x.count===7));
  assert.ok(catalog.some(x=>x.query.includes("data::jsonb #>> '{moderation,status}'")));
});

test('the old website only forwards Tripmate API calls and never serves a migration export', async () => {
  const target='https://new.example/tripmate',old='https://old.example',received=[];
  const send=async(url,init)=>{
    received.push({url,init});
    return Response.json({ok:true});
  };
  const call=(path,init)=>forwardTripmate(new Request(old+path,init),target,send);
  assert.equal(await call('/internal/tripmate-transfer?table=tm_users'),null);
  assert.equal((await call('/api/trips',{headers:{Origin:'https://other.example'}})).status,403);
  assert.equal(received.length,0);
  const res=await call('/api/join',{method:'POST',headers:{Origin:old,Authorization:'Bearer example',Cookie:'private'},body:'{}'});
  assert.equal(res.headers.get('Access-Control-Allow-Origin'),old);
  assert.equal(received[0].url,target+'/api/join');
  assert.equal(received[0].init.headers.get('Authorization'),'Bearer example');
  assert.equal(received[0].init.headers.get('Cookie'),null);
  assert.equal(received[0].init.redirect,'manual');
  const redirected=await forwardTripmate(new Request(old+'/api/trips'),target,async()=>Response.redirect('https://other.example'));
  assert.equal(redirected.status,502);assert.equal(redirected.headers.get('Location'),null);
});
