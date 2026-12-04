// Older clients still call this origin. Forward the authenticated API to the same live store.
export async function forwardTripmate(request, destination, send = fetch) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/api/')) return null;
  const origin = request.headers.get('Origin');
  if (origin && origin !== url.origin && !['https://jennifer-qj.github.io','capacitor://localhost','https://localhost'].includes(origin)) {
    return new Response(null, {status:403});
  }
  const headers = new Headers();
  for (const name of ['Authorization','Content-Type','X-File-Name']) {
    if (request.headers.has(name)) headers.set(name,request.headers.get(name));
  }
  const init = {method:request.method,headers,redirect:'manual'};
  if (!['GET','HEAD','OPTIONS'].includes(request.method)) init.body = request.body;
  const reply = await send(destination + url.pathname + url.search, init);
  const outgoing = new Headers(reply.headers);
  if (origin) outgoing.set('Access-Control-Allow-Origin', origin);
  outgoing.set('Vary','Origin');
  outgoing.set('Cache-Control','no-store');
  if (reply.status >= 300 && reply.status < 400) {
    outgoing.delete('Location');
    outgoing.delete('Content-Length');
    outgoing.set('Content-Type','application/json; charset=utf-8');
    return new Response(JSON.stringify({error:'行程服务地址暂时不可用'}),{status:502,headers:outgoing});
  }
  return new Response(reply.body,{status:reply.status,headers:outgoing});
}
