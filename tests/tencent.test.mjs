import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createTencentStorage, fileQueries, statementId } from '../server/tencent-storage.mjs';
import { registeredQueries } from '../server/tencent-schema.mjs';
import { handleTransition } from '../server/sites-transition.mjs';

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

test('original store stays writable until freeze and rejects even in-flight writes after it',async t=>{
  const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());
  for(const f of ['schema.sql','migrations/0001_sessions.sql','migrations/0002_transfer_state.sql']) sql.exec(readFileSync(new URL('../server/'+f,import.meta.url),'utf8'));
  const token=randomBytes(32).toString('hex');
  const prepare=(text,args=[])=>({
    bind(...next){return prepare(text,next)}, async first(){return sql.prepare(text).get(...args)},
    async all(){return {results:sql.prepare(text).all(...args)}},run(){return sql.prepare(text).run(...args)}
  });
  const DB={prepare,async batch(stmts){sql.exec('BEGIN');try{for(const s of stmts)s.run();sql.exec('COMMIT')}catch(e){sql.exec('ROLLBACK');throw e}}};
  const env={DB,TRIPMATE_TRANSFER_DIGEST:createHash('sha256').update(token).digest('hex'),TRIPMATE_TRANSFER_UNTIL:new Date(Date.now()+60000).toISOString()};
  const call=(path,options={})=>handleTransition(new Request('https://old.example'+path,options),env);
  const admin='/internal/tripmate-transfer', headers={Authorization:'Bearer '+token,'Content-Type':'application/json'};
  assert.equal((await call(admin)).status,404);
  assert.equal((await call(admin+'?table=sqlite_schema',{headers})).status,400);
  assert.equal(await call('/api/join',{method:'POST'}),null);
  const change=phase=>call(admin,{method:'POST',headers,body:JSON.stringify({phase})});
  assert.equal((await change('tencent')).status,409);
  await change('paused');
  assert.equal((await call('/api/join',{method:'POST'})).status,503);
  assert.throws(()=>sql.exec("INSERT INTO tm_likes VALUES ('post','user')"),/migration in progress/);
  assert.deepEqual((await (await call(admin+'?table=tm_likes',{headers})).json()).rows,[]);
  await change('live');
  sql.exec("INSERT INTO tm_likes VALUES ('post','user')");
  await change('paused');await change('tencent');
  assert.equal((await change('live')).status,409);
  assert.throws(()=>sql.exec('DELETE FROM tm_likes'),/migration in progress/);
});
