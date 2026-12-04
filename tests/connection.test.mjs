import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createGateway } from '../server/gateway.mjs';
import { cloudOrigin, pagesConfig, defaultOrigin } from '../server/cloud-origin.mjs';
import worker from '../server/worker.js';

test('published Pages uses its configured HTTPS service and the default remains compatible', () => {
  assert.equal(cloudOrigin('  '),defaultOrigin);
  assert.equal(cloudOrigin('https://api.trip.example/tripmate/'), 'https://api.trip.example/tripmate');
  assert.match(pagesConfig('https://api.trip.example/'),/https:\/\/api\.trip\.example/);
  for (const invalid of ['http://trip.example','https://name:password@trip.example','https://trip.example/a','https://trip.example/?token=abc']) assert.throws(()=>cloudOrigin(invalid));
});

test('the phone connection check reads storage and handles permitted and denied origins',async()=>{
  const host='https://service.example', origin='https://jennifer-qj.github.io';
  const url=host+'/api/health?check=storage';
  const call=(method,headers,DB)=>worker.fetch(new Request(url,{method,headers}),{DB});
  const pre=await call('OPTIONS',{Origin:origin,'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'authorization,x-requested-with,content-type'});
  assert.equal(pre.status,204);
  assert.equal(pre.headers.get('Access-Control-Allow-Origin'),origin);
  assert.match(pre.headers.get('Access-Control-Allow-Headers'),/X-Requested-With/i);
  assert.equal((await call('OPTIONS',{Origin:'https://unrelated.example'})).status,403);
  const db={prepare(sql){assert.match(sql,/SELECT id FROM tm_trips LIMIT 0/i);return {async all(){return {results:[]};}};}};
  for (const method of ['GET','POST']) assert.equal((await (await call(method,{Origin:origin},db)).json()).ready,true);
  assert.equal((await call('GET',{},{})).status,503);
});

test('a separately hosted gateway serves a same-origin app and preserves authenticated data and attachments',async t=>{
  const seen=[];
  const upstream=http.createServer(async(req,res)=>{
    const chunks=[];for await(const c of req)chunks.push(c);
    seen.push([req.url,req.method,req.headers,Buffer.concat(chunks)]);
    if(req.url==='/api/redirect') {res.writeHead(302,{Location:'https://unrelated.example'}).end();return;}
    res.writeHead(req.url==='/api/denied'?403:200,{'Content-Type':'application/octet-stream'});
    res.end(Buffer.from([0,9,255]));
  });
  const listen=async server=>{
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));
    return 'http://127.0.0.1:'+server.address().port;
  };
  const backend=await listen(upstream), entry=await listen(createGateway(backend));
  for (const prefix of ['', '/tripmate']) {
    const configURL=entry+prefix+'/config.js';
    const source=await (await fetch(configURL)).text();
    const config=await import('data:text/javascript,'+encodeURIComponent(source.replace('import.meta.url',JSON.stringify(configURL))));
    assert.equal(config.API_BASE,entry+prefix);
  }
  const canonical=await fetch(entry+'/tripmate?x=1',{redirect:'manual'});
  assert.equal(canonical.headers.get('location'),'/tripmate/?x=1');
  assert.ok((await (await fetch(entry+'/')).text()).includes('Tripmate'));
  assert.ok((await (await fetch(entry+'/connection.html')).text()).includes('提交请求'));
  assert.equal((await fetch(entry+'/server/worker.js')).status,404);
  const origin='https://jennifer-qj.github.io';
  const denied=await fetch(entry+'/api/join',{method:'POST',headers:{Origin:'https://unrelated.example'},body:'{}'});
  assert.equal(denied.status,403);assert.equal(seen.length,0);
  const pre=await fetch(entry+'/api/join',{method:'OPTIONS',headers:{Origin:origin}});
  assert.equal(pre.status,204);assert.equal(pre.headers.get('Access-Control-Allow-Origin'),origin);assert.equal(seen.length,0);
  const data=Buffer.from([255,0,1,54]);
  const upload=await fetch(entry+'/tripmate/api/trips/test/files',{method:'POST',body:data,headers:{Origin:origin,'Content-Type':'application/octet-stream','X-File-Name':'pic.png',Authorization:'Bearer synthetic-test-value',Cookie:'ignore-me'}});
  assert.equal(seen[0][0],'/api/trips/test/files');
  assert.deepEqual(Buffer.from(await upload.arrayBuffer()),Buffer.from([0,9,255]));
  assert.equal(seen[0][2].authorization,'Bearer synthetic-test-value');assert.equal(seen[0][2].cookie,undefined);
  assert.deepEqual(seen[0][3],data);
  assert.equal((await fetch(entry+'/api/denied')).status,403);assert.equal((await fetch(entry+'/api/redirect')).status,502);
});
