import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import worker from './worker.js';

const root = path.resolve(import.meta.dirname, '..');
const dataDir = process.env.TRIPMATE_DATA_DIR || path.join(root, '.local');
fs.mkdirSync(path.join(dataDir, 'files'), { recursive: true });
const sqlite = new DatabaseSync(path.join(dataDir, 'tripmate.sqlite'));
sqlite.exec('PRAGMA journal_mode=WAL');
if (!sqlite.prepare("SELECT name FROM sqlite_master WHERE name='tm_users'").get()) {
  sqlite.exec(fs.readFileSync(path.join(root, 'server/schema.sql'), 'utf8'));
}
function statement(sql, args = []) {
  return {
    bind(...next) { return statement(sql, next); },
    async first() { return sqlite.prepare(sql).get(...args) || null; },
    async all() { return { results: sqlite.prepare(sql).all(...args) }; },
    async run() { return { meta: sqlite.prepare(sql).run(...args) }; }
  };
}
export const DB = {
  prepare: statement,
  async batch(statements) {
    sqlite.exec('BEGIN IMMEDIATE');
    try {
      const results = [];
      for (const stmt of statements) results.push(await stmt.run());
      sqlite.exec('COMMIT');
      return results;
    } catch (error) { sqlite.exec('ROLLBACK'); throw error; }
  }
};
const filePath = key => {
  if (!/^[a-f0-9-]{36}$/.test(key)) throw Error('Invalid file id');
  return path.join(dataDir, 'files', key);
};
const BUCKET = {
  async put(key, data) { fs.writeFileSync(filePath(key), new Uint8Array(data)); },
  async get(key) { return fs.existsSync(filePath(key)) ? { body: fs.readFileSync(filePath(key)) } : null; },
  async delete(key) { fs.rmSync(filePath(key), { force: true }); }
};
const mimeTypes = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json' };
const assets = new Set(['index.html', 'styles.css', 'app.js', 'shared.js', 'store.js', 'config.js', 'sw.js', 'manifest.webmanifest']);
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) {
      const chunks = [];
      let total = 0;
      for await (const chunk of req) {
        total += chunk.length;
        if (total > 8_000_000) { res.writeHead(413).end(); return; }
        chunks.push(chunk);
      }
      const request = new Request('http://localhost:' + port + req.url, {
        method: req.method, headers: req.headers,
        ...(!['GET', 'HEAD'].includes(req.method) ? { body: Buffer.concat(chunks) } : {})
      });
      const response = await worker.fetch(request, { DB, BUCKET, ...process.env });
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
      return;
    }
    const name = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    if (!assets.has(name) || !fs.existsSync(path.join(root, name))) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': mimeTypes[path.extname(name)] || 'text/plain', 'Cache-Control': 'no-cache' });
    res.end(fs.readFileSync(path.join(root, name)));
  } catch (error) { console.error(error.message); res.writeHead(500).end('Local server error'); }
});
const port = Number(process.env.PORT || 4173);
server.listen(port, '127.0.0.1', () => console.log('Tripmate http://127.0.0.1:' + port));
