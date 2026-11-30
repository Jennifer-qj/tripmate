import { test } from "node:test";
import assert from "node:assert/strict";

function environment(t) {
  const memory = new Map();
  const replace = (key, value) => {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, {
      value,
      writable: true,
      configurable: true,
    });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  };
  replace("location", { hostname: "localhost" });
  replace("navigator", { onLine: false });
  replace("localStorage", {
    getItem: (key) => memory.get(key) || null,
    setItem: (key, value) => memory.set(key, value),
    removeItem: (key) => memory.delete(key),
  });
  return memory;
}
const snapshot = (id) => ({
  trip: { id, data: { title: id }, version: 1 },
  self: { id: "member", role: "owner" },
  members: [{ id: "member", name: "我", role: "owner" }],
  records: [
    {
      id: "record",
      kind: "item",
      version: 1,
      data: {
        name: "相机",
        type: "shared",
        status: "todo",
        assignee: "member",
        note: "",
      },
    },
  ],
});

test("sequential offline writes rebase their versions instead of creating a false conflict", async (t) => {
  const memory = environment(t),
    remote = snapshot("A");
  memory.set("tripmate.v3.cache.A", JSON.stringify(remote));
  const store = await import("../store.js?offline-sequence");
  await store.loadTrip("A");
  await store.edit("record", { status: "done" });
  await store.edit("record", { note: "我带电池" });
  const versions = [];
  t.mock.method(globalThis, "fetch", async (_url, request) => {
    if (request.method === "PATCH") {
      const op = JSON.parse(request.body);
      versions.push(op.version);
      assert.equal(op.version, remote.records[0].version);
      Object.assign(remote.records[0].data, op.patch);
      remote.records[0].version++;
      return Response.json({ record: structuredClone(remote.records[0]) });
    }
    return Response.json(structuredClone(remote));
  });
  navigator.onLine = true;
  await store.sync();
  assert.deepEqual(versions, [1, 2]);
  assert.equal(store.conflict, null);
  assert.equal(store.pending().length, 0);
  assert.equal(store.list("item")[0].status, "done");
  assert.equal(store.list("item")[0].note, "我带电池");
});
test("a late request from a previous trip cannot replace the newly opened trip", async (t) => {
  const memory = environment(t);
  for (const id of ["A", "B"])
    memory.set("tripmate.v3.cache." + id, JSON.stringify(snapshot(id)));
  const store = await import("../store.js?switch-inflight");
  await store.loadTrip("A");
  navigator.onLine = true;
  let finish;
  t.mock.method(
    globalThis,
    "fetch",
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const pending = store.sync();
  await store.loadTrip("B");
  finish(Response.json(snapshot("A")));
  await pending;
  assert.equal(store.state.trip.id, "B");
});

test('an attachment can be downloaded without a request body on a second client',async t=>{
  environment(t);
  const store=await import('../store.js?binary-download');
  t.mock.method(globalThis,'fetch',async(_url,options)=>{
    assert.equal(options.method,'GET');assert.equal(options.body,undefined);
    return new Response(new Uint8Array([12,34,56]),{headers:{'Content-Type':'application/octet-stream'}});
  });
  const blob=await store.request('/trips/test/files/file-id','GET',undefined,true);
  assert.deepEqual([...new Uint8Array(await blob.arrayBuffer())],[12,34,56]);
});
