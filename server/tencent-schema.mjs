import { readFileSync } from 'node:fs';
import { fileQueries, statementId } from './tencent-storage.mjs';

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
export function registeredQueries() {
  const literals = read('./worker.js').matchAll(/'((?:SELECT |INSERT (?:OR IGNORE )?INTO |UPDATE tm_|DELETE FROM )[^'\r\n]*)'|"((?:SELECT |INSERT (?:OR IGNORE )?INTO |UPDATE tm_|DELETE FROM )[^"\r\n]*)"/g);
  const queries = new Set([...Array.from(literals, match => match[1] ?? match[2]), ...Object.values(fileQueries)]);
  return [...queries].map(sql => {
    let pg = sql.replace("json_extract(data,'$.moderation.status')", "(data::jsonb #>> '{moderation,status}')");
    if (pg.startsWith('INSERT OR IGNORE')) pg = pg.replace('INSERT OR IGNORE', 'INSERT') + ' ON CONFLICT DO NOTHING';
    return { id: statementId(sql), query: pg.replaceAll('%','%%').replaceAll('?','%L'),
      count: (sql.match(/\?/g) || []).length, read: sql.startsWith('SELECT'),
      admission: sql.startsWith('INSERT OR IGNORE INTO tm_members SELECT') };
  });
}
const literal = value => "'" + value.replaceAll("'","''") + "'";
// Install in one transaction. No business tables are in the REST-exposed public schema.
export function installSql(keyDigest) {
  if (!/^[0-9a-f]{64}$/.test(keyDigest)) throw Error('Missing service key digest');
  const tables = [read('./schema.sql'), read('./migrations/0001_sessions.sql')].join('\n')
    .replaceAll('CREATE TABLE ', 'CREATE TABLE IF NOT EXISTS ')
    .replaceAll('CREATE INDEX ', 'CREATE INDEX IF NOT EXISTS ')
    .replaceAll('CREATE UNIQUE INDEX ', 'CREATE UNIQUE INDEX IF NOT EXISTS ');
  const entries = registeredQueries().map(q => '(' + [literal(q.id), literal(q.query), q.count, q.read, q.admission].join(',') + ')').join(',\n');
  return `DO $tripmate_install$ BEGIN
  CREATE SCHEMA IF NOT EXISTS tripmate_private;
  REVOKE ALL ON SCHEMA tripmate_private FROM PUBLIC, anon, authenticated;
  SET LOCAL search_path = tripmate_private, pg_catalog;
  ${tables}
  CREATE TABLE IF NOT EXISTS tm_file_parts(file_id text NOT NULL, part int NOT NULL, bytes bytea NOT NULL, PRIMARY KEY(file_id,part));
  CREATE TABLE IF NOT EXISTS tm_service_keys(digest bytea PRIMARY KEY);
  INSERT INTO tm_service_keys VALUES (decode('${keyDigest}','hex')) ON CONFLICT DO NOTHING;
  CREATE TABLE IF NOT EXISTS tm_queries(id text PRIMARY KEY, query text NOT NULL, nargs int NOT NULL, is_read boolean NOT NULL, admission boolean NOT NULL);
  DELETE FROM tm_queries WHERE query !~ '^(SELECT |INSERT INTO |UPDATE tm_|DELETE FROM )';
  INSERT INTO tm_queries VALUES ${entries} ON CONFLICT (id) DO NOTHING;
  CREATE OR REPLACE FUNCTION public.tripmate_batch(ops jsonb,service_proof text) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,tripmate_private,pg_temp AS $rpc$
  DECLARE op jsonb; spec tm_queries%ROWTYPE; vals text[]; stmt text; rows jsonb; changes int; answers jsonb := '[]';
  BEGIN
    IF service_proof IS NULL OR NOT EXISTS (SELECT 1 FROM tm_service_keys WHERE digest=sha256(convert_to(service_proof,'UTF8'))) THEN
      RAISE insufficient_privilege;
    END IF;
    IF jsonb_typeof(ops) IS DISTINCT FROM 'array' OR jsonb_array_length(ops)>305 THEN RAISE EXCEPTION 'Invalid batch'; END IF;
    FOR op IN SELECT value FROM jsonb_array_elements(ops) LOOP
      SELECT * INTO STRICT spec FROM tm_queries WHERE id=op->>'id';
      IF jsonb_typeof(op->'args') IS DISTINCT FROM 'array' OR jsonb_array_length(op->'args')<>spec.nargs THEN RAISE EXCEPTION 'Invalid parameters'; END IF;
      vals := ARRAY(SELECT jsonb_array_elements_text(op->'args'));
      IF spec.admission THEN PERFORM pg_advisory_xact_lock(hashtextextended(vals[7],0)); END IF;
      stmt := format(spec.query, VARIADIC vals);
      IF spec.is_read THEN
        EXECUTE 'SELECT coalesce(jsonb_agg(to_jsonb(r)), ''[]''::jsonb) FROM ('||stmt||') r' INTO rows;
        changes := 0;
      ELSE
        EXECUTE stmt;
        GET DIAGNOSTICS changes=ROW_COUNT;
        rows := '[]';
      END IF;
      answers := answers || jsonb_build_array(jsonb_build_object('results',rows,'meta',jsonb_build_object('changes',changes)));
    END LOOP;
    RETURN answers;
  END; $rpc$;
  REVOKE ALL ON FUNCTION public.tripmate_batch(jsonb,text) FROM PUBLIC, authenticated;
  GRANT EXECUTE ON FUNCTION public.tripmate_batch(jsonb,text) TO anon, service_role;
  NOTIFY pgrst, 'reload schema';
  END; $tripmate_install$;`;
}
