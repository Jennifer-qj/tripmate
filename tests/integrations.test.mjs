import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import worker from "../server/worker.js";
import { exchangeWechatCode, moderateText } from "../server/integrations.js";

function database() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(
    fs.readFileSync(new URL("../server/schema.sql", import.meta.url), "utf8"),
  );
  sqlite.exec(
    fs.readFileSync(
      new URL("../server/migrations/0001_sessions.sql", import.meta.url),
      "utf8",
    ),
  );
  const statement = (sql, args = []) => ({
    bind(...values) {
      return statement(sql, values);
    },
    async first() {
      return sqlite.prepare(sql).get(...args) || null;
    },
    async all() {
      return { results: sqlite.prepare(sql).all(...args) };
    },
    async run() {
      return { meta: sqlite.prepare(sql).run(...args) };
    },
  });
  return {
    sqlite,
    DB: {
      prepare: statement,
      async batch(list) {
        sqlite.exec("BEGIN");
        try {
          const result = [];
          for (const query of list) result.push(await query.run());
          sqlite.exec("COMMIT");
          return result;
        } catch (e) {
          sqlite.exec("ROLLBACK");
          throw e;
        }
      },
    },
  };
}
const config = {
  WECHAT_APP_ID: "wx0123456789abcdef",
  WECHAT_APP_SECRET: "test-only-secret",
};

test("WeChat login preserves identity across devices and logout affects one session", async (t) => {
  const { sqlite, DB } = database();
  t.after(() => sqlite.close());
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      openid: "test-openid",
      session_key: "must-stay-server-side",
    }),
  );
  const call = async (path, body, token) => {
    const response = await worker.fetch(
      new Request("https://test.local/api" + path, {
        method: body ? "POST" : "GET",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: "Bearer " + token } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      }),
      { DB, ...config },
    );
    return { status: response.status, data: await response.json() };
  };
  const a = await call("/session/wechat", { code: "one", name: "小禾" });
  const b = await call("/session/wechat", { code: "two", name: "其他昵称" });
  assert.equal(a.status, 200);
  assert.equal(a.data.user.id, b.data.user.id);
  assert.notEqual(a.data.token, b.data.token);
  assert.ok(!JSON.stringify(a.data).includes("session_key"));
  assert.ok(!JSON.stringify(a.data).includes("test-openid"));
  assert.equal((await call("/trips", null, a.data.token)).status, 200);
  assert.equal((await call("/trips", null, b.data.token)).status, 200);
  await call("/session/logout", {}, a.data.token);
  assert.equal((await call("/trips", null, a.data.token)).status, 401);
  assert.equal((await call("/trips", null, b.data.token)).status, 200);
});
test("WeChat credentials are required and failed exchange does not create a user", async () => {
  await assert.rejects(exchangeWechatCode({}, "code"), { status: 503 });
  await assert.rejects(
    exchangeWechatCode(config, "bad", async () =>
      Response.json({ errcode: 40029 }),
    ),
    { status: 401 },
  );
});

test('legacy browser identities remain valid after the session-table migration',async t=>{
  const {sqlite,DB}=database();t.after(()=>sqlite.close());
  const token='legacy-'+ 'x'.repeat(50);
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))),b=>b.toString(16).padStart(2,'0')).join('');
  sqlite.prepare('INSERT INTO tm_users VALUES(?,?,?,?)').run('old-user',digest,'原来的同行人',new Date().toISOString());
  const response=await worker.fetch(new Request('https://test.local/api/trips',{headers:{Authorization:'Bearer '+token}}),{DB});
  assert.equal(response.status,200);assert.deepEqual(await response.json(),{trips:[]});
});
test("text moderation distinguishes unconfigured, pass, review and reject", async () => {
  assert.deepEqual(await moderateText({}, "hello"), {
    provider: "manual",
    status: "unreviewed",
  });
  assert.deepEqual(
    await moderateText({ MODERATION_PROVIDER: "wechat" }, "hello"),
    { provider: "wechat", status: "review" },
  );
  const response = await moderateText(
    { MODERATION_PROVIDER: "openai", OPENAI_API_KEY: "test-key" },
    "hello",
    null,
    async (_url, request) => {
      assert.equal(request.headers.Authorization, "Bearer test-key");
      return Response.json({ results: [{ flagged: true }] });
    },
  );
  assert.equal(response.status, "reject");
  await assert.rejects(
    moderateText({ MODERATION_PROVIDER: "openai" }, "hello"),
    { status: 503 },
  );
  await assert.rejects(
    moderateText(
      { MODERATION_PROVIDER: "openai", OPENAI_API_KEY: "test-key" },
      "hello",
      null,
      async () => new Response("", { status: 503 }),
    ),
    { status: 502 },
  );
});
