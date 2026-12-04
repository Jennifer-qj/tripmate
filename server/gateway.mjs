// Both transports run the same application API. The Tencent deployment uses its own durable store.
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { defaultOrigin, gatewayPath, sameOriginConfig } from './cloud-origin.mjs';
import { publicFiles, contentTypes } from './public-assets.mjs';
import worker from './worker.js';
import { createTencentStorage } from './tencent-storage.mjs';

const assets = new Map(publicFiles.map(name => [name, {
  type: contentTypes[extname(name).slice(1)],
  body: name === 'config.js' ? sameOriginConfig : readFileSync(new URL('../'+name, import.meta.url))
}]));
const allowedOrigins = new Set(['https://jennifer-qj.github.io', 'https://localhost', 'capacitor://localhost']);
const methods = ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'];
const forwardedHeaders = ['authorization', 'content-type', 'x-file-name'];
const maxBytes = 8000000;

export function createGateway(upstream = defaultOrigin, nativeBindings = null) {
  const base = new URL(upstream);
  return http.createServer(async (req, res) => {
    function error(status, message) {
      res.writeHead(status, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
      res.end(JSON.stringify({error:message}));
    }
    if (!req.url.startsWith('/') || req.url.startsWith('//') || req.url.includes('\\')) return error(400,'地址无效');
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === gatewayPath) {
      res.writeHead(308, {Location: gatewayPath + '/' + url.search, 'Cache-Control':'no-store'});
      return res.end();
    }
    if (url.pathname.startsWith(gatewayPath + '/')) url.pathname = url.pathname.slice(gatewayPath.length);
    if (!url.pathname.startsWith('/api/')) {
      const asset = assets.get(url.pathname === '/' ? 'index.html' : url.pathname.slice(1));
      if (!asset || !['GET','HEAD'].includes(req.method)) return error(404,'页面不存在');
      res.writeHead(200, {'Content-Type':asset.type,'Cache-Control':'no-cache','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'});
      return res.end(req.method === 'HEAD' ? undefined : asset.body);
    }
    const origin = req.headers.origin;
    if (origin && !allowedOrigins.has(origin) && origin !== 'https://'+req.headers.host &&
        !(origin === 'http://'+req.headers.host && /^127\.0\.0\.1:\d+$/.test(req.headers.host))) return error(403,'访问来源无效');
    if (!methods.includes(req.method)) return error(405,'此操作不可用');
    res.setHeader('Vary','Origin');
    if (origin) res.setHeader('Access-Control-Allow-Origin',origin);
    res.setHeader('Cache-Control','no-store');
    if (req.method === 'OPTIONS') {
      res.writeHead(204,{'Access-Control-Allow-Methods':methods.join(','),'Access-Control-Allow-Headers':'Authorization,Content-Type,X-File-Name,X-Requested-With','Access-Control-Max-Age':'300'});
      return res.end();
    }
    const headers = new Headers();
    for (const key of forwardedHeaders) if (req.headers[key]) headers.set(key,req.headers[key]);
    const controller = new AbortController();
    const stop = () => controller.abort();
    const timeout = setTimeout(stop,50000);
    res.once('close',stop);
    try {
      let body;
      if (req.method !== 'GET') {
        const chunks = []; let size = 0;
        for await (const part of req) {
          size += part.length;
          if (size > maxBytes) return error(413,'单次上传最大 8 MB');
          chunks.push(part);
        }
        body = Buffer.concat(chunks);
      }
      const target = new URL(base);
      target.pathname = nativeBindings ? url.pathname : base.pathname.replace(/\/$/,'') + url.pathname;
      target.search = url.search;
      const request = new Request(target, {method:req.method, headers, body, redirect:'manual', signal:controller.signal});
      const reply = nativeBindings ? await worker.fetch(request, nativeBindings) : await fetch(request);
      if (reply.status >= 300 && reply.status < 400) return error(502,'原行程服务返回跳转，请检查服务入口');
      for (const key of ['content-type','content-disposition','x-content-type-options']) {
        if (reply.headers.has(key)) res.setHeader(key, reply.headers.get(key));
      }
      res.writeHead(reply.status);
      if (reply.body) await pipeline(Readable.fromWeb(reply.body),res);
      else res.end();
    } catch {
      if (!res.headersSent && !res.destroyed) error(controller.signal.aborted ? 504 : 502,'行程服务暂时无法完成请求');
      else if (!res.destroyed) res.destroy();
    } finally { clearTimeout(timeout); res.off('close',stop); }
  });
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const port = Number(process.env.PORT || 8080);
  const env = process.env;
  const bindings = env.TRIPMATE_STORAGE === 'tencent' ? {
    ...env, ...createTencentStorage(env.TRIPMATE_ENV_ID, env.TRIPMATE_PUBLISHABLE_KEY, env.TRIPMATE_SERVICE_KEY)
  } : null;
  createGateway(defaultOrigin, bindings).listen(port,'0.0.0.0',()=>console.log('Tripmate gateway listening on '+port));
}
