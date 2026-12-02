import { test } from "node:test";
import assert from "node:assert/strict";

function environment(t, handler) {
  const storage = new Map();
  for (const [key, value] of Object.entries({
    location: { hostname: "localhost" },
    uni: {
      getStorageSync: (key) => structuredClone(storage.get(key)),
      setStorageSync: (key, value) =>
        storage.set(key, JSON.parse(JSON.stringify(value))),
      removeStorageSync: (key) => storage.delete(key),
      showToast() {},
      request:
        handler ||
        (() => {
          throw Error("本机行程不应访问云端");
        }),
    },
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, {
      value,
      configurable: true,
      writable: true,
    });
    t.after(() =>
      original
        ? Object.defineProperty(globalThis, key, original)
        : delete globalThis[key],
    );
  }
  return storage;
}

test("native local trips create all categories, retain edits and can be switched without a network", async (t) => {
  const storage = environment(t);
  const api = await import("../miniapp/src/api.js?local-trip");
  await api.createLocal({
    name: "自己的昵称",
    title: "顺德周末",
    place: "顺德",
  });
  const first = api.model.state.trip.id;
  assert.equal(api.rows("category").length, 7);
  assert.equal(api.model.state.members.length, 1);
  await api.members("POST", { name: "新同行人" });
  const memberId = api.model.state.members.at(-1).id;
  const item = api.rows("item")[0];
  await api.edit(item.id, { per: { [memberId]: "用朋友的" } });
  await api.settings({ budgetCents: 12000 });
  await api.createLocal({ name: "我", title: "下一趟旅行" });
  await api.openTrip(first);
  await api.sync();
  assert.equal(api.model.state.trip.data.budgetCents, 12000);
  assert.equal(api.rows("item")[0].per[memberId], "用朋友的");
  assert.equal(api.model.queue.length, 0);
  assert.equal(api.knownTrips().length, 2);
  assert.equal(storage.get("tm.mini.state").members.length, 2);
  await api.add("place", {
    name: "清晖园",
    category: "景点",
    sourceURL: "https://example.com/note",
  });
  const place = api.rows("place")[0];
  await api.planPlace(place.id, {
    date: "2026-12-10",
    time: "09:00",
    durationMins: 90,
  });
  await api.planPlace(place.id, {
    date: "2026-12-11",
    time: "10:00",
    durationMins: 60,
  });
  assert.equal(api.rows("event").length, 1);
  assert.equal(api.rows("event")[0].date, "2026-12-11");
  await api.edit(api.rows("event")[0].id, { note: "保留我补充的预约提醒" });
  await api.planPlace(place.id, { date: "2026-12-12", time: "11:00" });
  assert.equal(api.rows("event")[0].note, "保留我补充的预约提醒");
  const event = api.rows("event")[0];
  await api.remove(event.id);
  const trash = await api.getTrash();
  assert.equal(trash[0].data.sourcePlaceId, place.id);
  await api.restoreRecord(trash[0].id, trash[0].version);
  assert.equal(api.rows("event")[0].sourceURL, "https://example.com/note");
  await api.remove(api.rows("event")[0].id);
  await api.planPlace(place.id, { date: "2026-12-13", time: "09:00" });
  assert.equal(api.rows("event").length, 1);
  assert.equal(api.rows("event")[0].note, "保留我补充的预约提醒");
  assert.equal(
    (await api.getTrash()).some((row) => row.id === api.rows("event")[0].id),
    false,
  );
});

test("interrupted native upload retries the latest edits and deletions without duplication", async (t) => {
  const remote = {
    trip: { id: "cloud", data: { title: "顺德", budgetCents: 0 }, version: 1 },
    self: { id: "cloud-self", name: "我", role: "owner" },
    members: [{ id: "cloud-self", name: "我", role: "owner" }],
    records: [],
  };
  let posts = 0,
    creates = 0,
    uploadId;
  const storage = environment(t, (options) => {
    const path = options.url.replace(/^.*\/api/, ""),
      data = options.data;
    let result;
    if (path === "/session")
      result = { token: "test-token", user: { id: "user", name: "我" } };
    else if (path === "/profile") result = { id: "user", name: "我" };
    else if (path === "/trips" && options.method === "POST") {
      creates++;
      result = remote;
    } else if (path.endsWith("/members")) {
      remote.members.push({
        id: "cloud-friend",
        name: data.name,
        role: "editor",
      });
      result = remote;
    } else if (path.endsWith("/records")) {
      if (!remote.records.some((r) => r.id === data.id))
        remote.records.push({ ...data, version: 1 });
      if (++posts === 3) {
        uploadId = data.id;
        options.fail();
        return;
      }
      result = { record: remote.records.find((r) => r.id === data.id) };
    } else if (path.includes("/records/")) {
      const id = path.split("/").at(-1),
        record = remote.records.find((r) => r.id === id);
      if (options.method === "DELETE")
        remote.records = remote.records.filter((r) => r.id !== id);
      else {
        Object.assign(record.data, data.patch);
        record.version++;
      }
      result = { record };
    } else if (options.method === "PATCH") {
      Object.assign(remote.trip.data, data.patch);
      remote.trip.version++;
      result = remote;
    } else result = remote;
    options.success({ statusCode: 200, data: structuredClone(result) });
  });
  const api = await import("../miniapp/src/api.js?resume-upload");
  await api.createLocal({ name: "我", title: "顺德" });
  await api.members("POST", { name: "朋友" });
  const friend = api.model.state.members.at(-1).id;
  const record = api.rows("item")[0];
  await api.edit(record.id, { assignee: friend, per: { [friend]: "done" } });
  await api.settings({ budgetCents: 90000 });
  await api.add("place", {
    name: "华盖路",
    category: "景点",
    votes: { [friend]: "want" },
  });
  const candidate = api.rows("place")[0];
  await api.planPlace(candidate.id, { date: "2026-12-10", time: "09:00" });
  await assert.rejects(api.publishLocal(), /离线/);
  assert.equal(api.model.state.local, true);
  await api.edit(api.rows("category")[0].id, { name: "中断后修改的分类" });
  await api.remove(api.model.state.records[2].id);
  await api.publishLocal();
  assert.equal(creates, 1);
  assert.equal(remote.records.filter((r) => r.id === uploadId).length, 0);
  assert.equal(
    new Set(remote.records.map((r) => r.id)).size,
    remote.records.length,
  );
  assert.equal(api.rows("category")[0].name, "中断后修改的分类");
  assert.equal(api.model.state.trip.data.budgetCents, 90000);
  assert.equal(api.rows("item")[0].assignee, "cloud-friend");
  assert.equal(api.rows("item")[0].per["cloud-friend"], "done");
  const cloudPlace = api.rows("place")[0],
    planned = api.rows("event")[0];
  assert.equal(planned.sourcePlaceId, cloudPlace.id);
  assert.equal(cloudPlace.votes["cloud-friend"], "want");
  await api.planPlace(cloudPlace.id, { date: "2026-12-11", time: "10:00" });
  assert.equal(api.rows("event").length, 1);
  assert.equal(
    [...storage.keys()].some((k) => k.startsWith("tm.mini.upload.")),
    false,
  );
});
