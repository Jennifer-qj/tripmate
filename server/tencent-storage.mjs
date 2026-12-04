import { createHash } from 'node:crypto';

// The database accepts only the statement IDs installed from the server source.
export const statementId = sql => createHash('sha256').update(sql).digest('hex');
export const fileQueries = {
  put: 'INSERT INTO tm_file_parts(file_id,part,bytes) VALUES(?,?,decode(?,\'base64\'))',
  length: 'SELECT count(*) AS parts FROM tm_file_parts WHERE file_id=?',
  get: "SELECT encode(bytes,'base64') AS content FROM tm_file_parts WHERE file_id=? AND part=?",
  remove: 'DELETE FROM tm_file_parts WHERE file_id=?'
};
const chunkSize = 192 * 1024;

export function createTencentStorage(envId, publishableKey, serviceKey, send = fetch) {
  if (!/^[a-z0-9-]+$/.test(envId || '') || !publishableKey || !serviceKey) throw Error('Tripmate database configuration missing');
  const url = 'https://' + envId + '.api.tcloudbasegateway.com/v1/rdb/rest/rpc/tripmate_batch';
  async function batch(statements) {
    const ops = statements.map(({ sql, args }) => ({ id: statementId(sql), args }));
    const res = await send(url, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(22000),
      headers: { Authorization: 'Bearer ' + publishableKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ops, service_proof: serviceKey })
    });
    if (!res.ok) throw Error('Tripmate database HTTP ' + res.status);
    const result = await res.json();
    if (!Array.isArray(result) || result.length !== ops.length) throw Error('Incomplete database response');
    return result;
  }
  function prepare(sql, args = []) {
    return {
      sql, args, bind(...values) { return prepare(sql, values); },
      async all() { return (await batch([this]))[0]; },
      async first() { return (await this.all()).results[0] ?? null; },
      async run() { return this.all(); }
    };
  }
  const DB = { prepare, batch };
  const BUCKET = {
    async put(id, data) {
      const bytes = Buffer.from(data);
      const parts = [];
      for (let start = 0; start < bytes.length; start += chunkSize) {
        parts.push(prepare(fileQueries.put).bind(id, parts.length, bytes.subarray(start, start + chunkSize).toString('base64')));
      }
      // Files are immutable and only become reachable after the metadata is committed.
      try {
        for (let i = 0; i < parts.length; i += 3) await batch(parts.slice(i, i + 3));
      } catch (error) {
        await this.delete(id).catch(() => {});
        throw error;
      }
    },
    async get(id) {
      const { parts } = await prepare(fileQueries.length).bind(id).first();
      if (!parts) return null;
      const chunks = [];
      for (let i = 0; i < parts; i += 3) {
        const queries = Array.from({length: Math.min(3, parts - i)}, (_, n) => prepare(fileQueries.get).bind(id, i + n));
        for (const {results} of await batch(queries)) {
          if (!results[0]) throw Error('Incomplete attachment');
          chunks.push(Buffer.from(results[0].content, 'base64'));
        }
      }
      return { body: Buffer.concat(chunks) };
    },
    async delete(id) { await prepare(fileQueries.remove).bind(id).run(); }
  };
  return { DB, BUCKET };
}
