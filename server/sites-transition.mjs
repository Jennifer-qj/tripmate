// Compatibility service for bookmarks and clients installed before the Tencent cutover.
const tripmateDestination = 'https://cloudrise-quest-d3fkj7urcb60d66a-1353186896.ap-shanghai.app.tcloudbase.com/tripmate';
const transferTables = ['tm_users','tm_trips','tm_members','tm_records','tm_files','tm_posts','tm_likes','tm_reports','tm_sessions','tm_identities'];
const migrationPath = '/internal/tripmate-transfer';
const transferHeaders = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const transferReply = (value,status=200) => Response.json(value,{status,headers:transferHeaders});

async function forwardTripmate(request) {
  const url = new URL(request.url), origin = request.headers.get('origin');
  if (origin && origin !== url.origin && !['https://jennifer-qj.github.io','capacitor://localhost','https://localhost'].includes(origin)) return new Response(null,{status:403});
  const headers = new Headers();
  for (const name of ['Authorization','Content-Type','X-File-Name']) if(request.headers.has(name)) headers.set(name,request.headers.get(name));
  const reply = await fetch(tripmateDestination+url.pathname+url.search,{
    method:request.method,headers,redirect:'manual',body:['GET','HEAD','OPTIONS'].includes(request.method)?undefined:request.body
  });
  if(reply.status>=300 && reply.status<400)return transferReply({error:'行程服务地址暂时不可用'},502);
  const outgoing = new Headers(reply.headers);
  if(origin) outgoing.set('Access-Control-Allow-Origin',origin);
  outgoing.set('Vary','Origin'); outgoing.set('Cache-Control','no-store');
  return new Response(reply.body,{status:reply.status,headers:outgoing});
}

async function transferRequest(request, env) {
  const url=new URL(request.url), bearer=request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  const expires=Date.parse(env.TRIPMATE_TRANSFER_UNTIL||'');
  if (!bearer || !env.TRIPMATE_TRANSFER_DIGEST || !(expires>Date.now())) return new Response(null,{status:404,headers:transferHeaders});
  const verification=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(bearer))),n=>n.toString(16).padStart(2,'0')).join('');
  if(verification!==env.TRIPMATE_TRANSFER_DIGEST)return new Response(null,{status:404,headers:transferHeaders});
  const db=env.DB, phase=async()=>(await db.prepare('SELECT phase FROM tm_transfer_state WHERE id=1').first()).phase;
  if(request.method==='GET') {
    if(url.searchParams.has('table')) {
      const table=url.searchParams.get('table'), offset=Number(url.searchParams.get('offset')||0);
      if(!transferTables.includes(table)||!Number.isSafeInteger(offset)||offset<0)return transferReply({error:'invalid page'},400);
      const page=await db.prepare('SELECT * FROM '+table+' ORDER BY rowid LIMIT 64 OFFSET ?').bind(offset).all();
      return transferReply({rows:page.results});
    }
    if(url.searchParams.has('file')) {
      const id=url.searchParams.get('file');
      if(!/^[a-f0-9-]{36}$/.test(id)||!await db.prepare('SELECT id FROM tm_files WHERE id=?').bind(id).first())return new Response(null,{status:404});
      const obj=await env.BUCKET.get(id);
      return new Response(obj?.body||null,{status:obj?200:404,headers:transferHeaders});
    }
    if(url.searchParams.has('probe')) {
      const backend=await fetch(tripmateDestination+'/api/health?check=storage',{redirect:'manual'});
      return transferReply({tencent:backend.ok && (await backend.json()).ready===true});
    }
    return transferReply({phase:await phase()});
  }
  if(request.method!=='POST')return new Response(null,{status:405});
  const next=(await request.json()).phase, current=await phase();
  if(next===current)return transferReply({phase:current});
  const valid=(current==='live'&&next==='paused')||(current==='paused'&&['live','tencent'].includes(next));
  if(!valid)return transferReply({error:'invalid transition'},409);
  const statements=[];
  if(next==='paused') {
    for(const table of transferTables)for(const event of ['INSERT','UPDATE','DELETE']) {
      statements.push(db.prepare('CREATE TRIGGER IF NOT EXISTS fence_'+table+'_'+event+' BEFORE '+event+' ON '+table+
        " WHEN (SELECT phase FROM tm_transfer_state WHERE id=1)<>'live' BEGIN SELECT RAISE(ABORT,'Tripmate migration in progress'); END"));
    }
  }
  statements.push(db.prepare('UPDATE tm_transfer_state SET phase=? WHERE id=1 AND phase=?').bind(next,current));
  await db.batch(statements);
  return transferReply({phase:await phase()});
}

export async function handleTransition(request, env) {
  const url=new URL(request.url);
  if(url.pathname===migrationPath)return transferRequest(request,env);
  if(!url.pathname.startsWith('/api/'))return null;
  if(env.TRIPMATE_FORWARD==='tencent')return forwardTripmate(request);
  if(!env.TRIPMATE_TRANSFER_DIGEST)return null;
  const {phase}=await env.DB.prepare('SELECT phase FROM tm_transfer_state WHERE id=1').first();
  if(phase==='tencent')return forwardTripmate(request);
  if(phase==='paused' && !['GET','OPTIONS','HEAD'].includes(request.method)) {
    const res=transferReply({error:'行程正在迁移，请稍后用原邀请码重试。'},503);
    const origin=request.headers.get('origin');
    if(origin==='https://jennifer-qj.github.io'||origin===url.origin)res.headers.set('Access-Control-Allow-Origin',origin);
    res.headers.set('Retry-After','30');
    return res;
  }
  return null;
}
