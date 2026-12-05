import { reactive } from "vue";
import {
  mergePatch,
  initialRecords,
  categoryTemplates,
  replacementPatch,
} from "../../shared.js";
import { remapMemory } from "../../memories.js";
import { remapMemberReferences } from "../../backup.js";
import {
  rememberDeleted,
  localRestore,
  plannedEventId,
  placeEventData,
} from "../../planner.js";

let apiOrigin = "https://cloudrise-quest-d3fkj7urcb60d66a-1353186896.ap-shanghai.app.tcloudbase.com/tripmate";
// #ifdef H5
if (["localhost", "127.0.0.1"].includes(location.hostname) && !globalThis.Capacitor?.isNativePlatform?.()) apiOrigin = "";
// #endif
// Vite only inlines the public API origin. Tests import this module directly in Node.
if (import.meta.env?.VITE_TRIPMATE_API) apiOrigin = import.meta.env.VITE_TRIPMATE_API.replace(/\/$/,'');
export const API = apiOrigin;
const get = (key, fallback) => {
  try {
    return uni.getStorageSync(key) || fallback;
  } catch {
    return fallback;
  }
};
const set = (key, value) => uni.setStorageSync(key, value);
export const model = reactive({
  auth: get("tm.mini.auth", null),
  state: get("tm.mini.state", null),
  queue: get("tm.mini.queue", []),
  conflict: null,
  status: "正在连接",
  capabilities: {},
  publishing: false,
});
let syncing = false;
export const rows = (kind) =>
  (model.state?.records || [])
    .filter((r) => r.kind === kind)
    .map((r) => ({ ...r.data, id: r.id, version: r.version }));
export const person = (id) =>
  model.state?.members.find((m) => m.id === id)?.name || "未指定";
export const writable = () =>
  Boolean(
    model.state && model.state.self.role !== "viewer" && !model.publishing,
  );
export const notify = (message) =>
  uni.showToast({
    title: String(message).slice(0, 60),
    icon: "none",
    duration: 3000,
  });
function save() {
  set("tm.mini.state", model.state);
  set("tm.mini.queue", model.queue);
  set("tm.mini.auth", model.auth);
  if (model.state) {
    set("tm.mini.cache." + model.state.trip.id, model.state);
    const known = get("tm.mini.trips", []).filter(
      (t) => t.id !== model.state.trip.id,
    );
    known.unshift({
      id: model.state.trip.id,
      title: model.state.trip.data.title,
      local: Boolean(model.state.local),
    });
    set("tm.mini.trips", known);
  }
}
export const knownTrips = () => get("tm.mini.trips", []);
export function request(path, method = "GET", data, options = {}) {
  return new Promise((resolve, reject) =>
    uni.request({
      url: API + "/api" + path,
      method,
      data,
      timeout: 55000,
      responseType: options.binary ? "arraybuffer" : "text",
      header: {
        ...(model.auth ? { Authorization: "Bearer " + model.auth.token } : {}),
        "Content-Type": "application/json",
        ...options.headers,
      },
      success(response) {
        const value = response.data;
        const contentType = String(response.header?.['content-type'] || response.header?.['Content-Type'] || '');
        if (response.statusCode >= 200 && response.statusCode < 300) {
          if ((!options.binary && (!value || typeof value !== 'object')) || /text\/html/i.test(contentType))
            return reject(Error('云端未返回行程数据，请稍后重试。'));
          resolve(value);
        }
        else
          reject(
            Object.assign(Error(value?.error || "云端暂时无法连接"), {
              status: response.statusCode,
              record: value?.record,
            }),
          );
      },
      fail(error) {
        const message = /timeout/i.test(error?.errMsg || '') ? '连接云端超时，请重试。' : '当前离线或无法连接云端，请检查网络后重试。';
        reject(Object.assign(Error(message), { offline: true }));
      },
    }),
  );
}
export async function login(name, wechat = false) {
  if (wechat) {
    const result = await uni.login({ provider: "weixin" });
    model.auth = await request("/session/wechat", "POST", {
      code: result.code,
      name,
    });
  } else if (model.auth) {
    model.auth.user = await request("/profile", "PATCH", { name });
  } else model.auth = await request("/session", "POST", { name });
  save();
}
export async function create(info) {
  checkIdle();
  await login(info.name);
  model.state = await request("/trips", "POST", {
    ...info,
    title: info.title,
    records: undefined,
  });
  model.conflict = null;
  model.status = "云端已连接";
  save();
}
function checkIdle() {
  if (model.publishing) throw Error("行程正在上传，请完成后再切换或编辑");
}
export async function createLocal(info) {
  checkIdle();
  const member = {
    id: await newId(),
    name: info.name || "我",
    role: "owner",
    user_id: null,
  };
  const count = Object.values(categoryTemplates).reduce(
    (n, items) => n + items.length + 1,
    0,
  );
  const ids = await Promise.all(Array.from({ length: count }, () => newId()));
  const state = {
    local: true,
    trip: {
      id: await newId(),
      data: { ...info, budgetCents: 0, style: info.style || "relaxed" },
      version: 1,
    },
    self: member,
    members: [member],
    records: initialRecords(member.id, () => ids.shift()).map((r) => ({
      ...r,
      version: 1,
    })),
  };
  acceptLocal(state);
}
export function acceptLocal(state) {
  checkIdle();
  model.state = state;
  model.conflict = null;
  model.status = "已保存在本机";
  save();
}
export async function join(code, name) {
  checkIdle();
  try {
    if (!model.auth?.token || model.auth.user?.name !== String(name ?? '').trim()) await login(name);
    model.state = await request("/join", "POST", { code });
  } catch (error) {
    if (error.offline) throw Error(error.message + ' 尚未加入，可用原邀请码重试。');
    throw error;
  }
  model.conflict = null;
  model.status = "云端已连接";
  save();
}
export async function openTrip(id) {
  checkIdle();
  model.conflict = null;
  const cached = get("tm.mini.cache." + id, null);
  if (cached) {
    model.state = cached;
    model.status = cached.local ? "已保存在本机" : "已打开本机缓存，正在同步";
  } else model.state = await request("/trips/" + id);
  save();
  if (!model.state.local) await sync();
}
export async function health() {
  try {
    model.capabilities = await request("/health");
  } catch {
    model.status = model.state?.local ? "已保存在本机" : "暂时离线";
  }
}
export async function randomBytes(length) {
  // #ifdef MP-WEIXIN
  if (typeof wx !== "undefined" && wx.getRandomValues)
    return new Promise((resolve, reject) =>
      wx.getRandomValues({
        length,
        success: (r) => resolve(new Uint8Array(r.randomValues)),
        fail: reject,
      }),
    );
  // #endif
  // #ifdef H5
  return crypto.getRandomValues(new Uint8Array(length));
  // #endif
}
export async function newId() {
  const bytes = await randomBytes(16);
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
  return (
    hex.slice(0, 8) +
    "-" +
    hex.slice(8, 12) +
    "-" +
    hex.slice(12, 16) +
    "-" +
    hex.slice(16, 20) +
    "-" +
    hex.slice(20)
  );
}
function apply(op, state = model.state) {
  const existing = state.records.find((r) => r.id === op.id);
  if (op.method === "POST" && !existing) {
    const previous = state.local && state.trash?.find((r) => r.id === op.id);
    state.records.push({
      id: op.id,
      kind: op.kind,
      data:
        previous && op.intent === "schedule"
          ? {
              ...previous.data,
              ...op.data,
              note: op.data.note || previous.data.note || "",
            }
          : op.data,
      version: previous ? previous.version + 1 : 1,
    });
    if (state.local && state.trash)
      state.trash = state.trash.filter((r) => r.id !== op.id);
  }
  if (op.method === "PATCH" && existing)
    existing.data = mergePatch(existing.data, op.patch);
  if (op.method === "DELETE") {
    if (state.local && existing)
      rememberDeleted(state, existing, state.self.name);
    state.records = state.records.filter((r) => r.id !== op.id);
  }
}
async function mutate(op) {
  if (!writable()) throw Error("当前为只读权限");
  op.opId = await newId();
  op.tripId = model.state.trip.id;
  apply(op);
  if (!model.state.local) model.queue.push(op);
  else model.status = "已保存在本机";
  save();
  await sync();
}
export const add = async (kind, data, id, intent) =>
  mutate({
    method: "POST",
    id: id || (await newId()),
    kind,
    data,
    ...(intent ? { intent } : {}),
  });
export async function planPlace(placeId, timing) {
  const place = rows("place").find((p) => p.id === placeId);
  if (!place) throw Error("地点已被移除，请刷新后重试");
  const existing = rows("event").find((e) => e.sourcePlaceId === placeId),
    data = placeEventData(place, { ...existing, ...timing });
  if (existing) await edit(existing.id, { ...data, done: existing.done });
  else await add("event", data, plannedEventId(placeId), "schedule");
}
export const getTrash = async () =>
  model.state.local
    ? model.state.trash || []
    : (await request("/trips/" + model.state.trip.id + "/trash")).records;
export async function restoreRecord(id, version) {
  checkIdle();
  if (!writable()) throw Error("当前为只读权限");
  if (model.state.local) localRestore(model.state, id, version);
  else {
    const tripId = model.state.trip.id;
    const { record } = await request(
      "/trips/" + tripId + "/records/" + id + "/restore",
      "POST",
      { version },
    );
    if (model.state?.trip.id !== tripId) return;
    model.state.records = model.state.records.filter((r) => r.id !== id);
    model.state.records.push(record);
  }
  save();
}
export const edit = (recordId, patch) =>
  mutate({
    method: "PATCH",
    id: recordId,
    version: model.state.records.find((r) => r.id === recordId).version,
    patch,
  });
export const remove = (recordId) =>
  mutate({
    method: "DELETE",
    id: recordId,
    version: model.state.records.find((r) => r.id === recordId).version,
  });
export async function sync() {
  if (
    !model.state ||
    model.state.local ||
    syncing ||
    model.conflict ||
    model.publishing
  )
    return;
  const tripId = model.state.trip.id;
  syncing = true;
  try {
    while (model.state.trip.id === tripId) {
      const op = model.queue.find((q) => q.tripId === tripId);
      if (!op) break;
      const result = await request(
        "/trips/" +
          tripId +
          "/records" +
          (op.method === "POST" ? "" : "/" + op.id),
        op.method,
        op,
      );
      model.queue = model.queue.filter((q) => q.opId !== op.opId);
      const next = model.queue.find(
        (q) => q.id === op.id && q.tripId === tripId,
      );
      if (next) next.version = result.record.version;
      save();
    }
    if (model.state.trip.id !== tripId) return;
    const remote = await request("/trips/" + tripId);
    if (model.state.trip.id !== tripId) return;
    model.queue
      .filter((q) => q.tripId === tripId)
      .forEach((q) => apply(q, remote));
    model.state = remote;
    model.status = "云端已连接";
    save();
  } catch (error) {
    if (model.state?.trip.id !== tripId) return;
    model.status = error.offline ? "离线保存，等待同步" : "有改动需要确认";
    if (error.status >= 400 && error.status < 500)
      model.conflict = {
        error,
        op: model.queue.find((q) => q.tripId === tripId),
      };
    if (!error.offline) notify(error.message);
  } finally {
    syncing = false;
  }
}
export async function resolveConflict(keep) {
  const problem = model.conflict;
  if (!problem) return;
  const op = model.queue.find((q) => q.opId === problem.op?.opId);
  if (keep && op && problem.error.record) {
    op.version = problem.error.record.version;
    if (op.intent === "schedule" && !problem.error.record.deleted) {
      op.method = "PATCH";
      op.patch = replacementPatch(problem.error.record.data, {
        ...op.data,
        note: op.data.note || problem.error.record.data.note || "",
      });
      delete op.intent;
    }
  } else
    model.queue = model.queue.filter(
      (q) => q.id !== problem.op?.id || q.tripId !== problem.op?.tripId,
    );
  model.conflict = null;
  save();
  await sync();
}
export async function settings(patch) {
  checkIdle();
  if (model.state.self.role !== "owner") throw Error("仅发起人可修改行程");
  if (model.state.local) {
    model.state.trip.data = { ...model.state.trip.data, ...patch };
    save();
    return;
  }
  model.state = await request("/trips/" + model.state.trip.id, "PATCH", {
    patch,
    version: model.state.trip.version,
  });
  save();
}
export async function members(method, data, memberId = "") {
  checkIdle();
  if (!writable()) throw Error("当前为只读权限");
  if (model.state.local) {
    const target = model.state.members.find((m) => m.id === memberId);
    if (method === "POST") {
      if (!data.name?.trim()) throw Error("请填写同行人姓名");
      model.state.members.push({
        id: await newId(),
        name: data.name.trim(),
        role: "editor",
        user_id: null,
      });
    } else {
      if (
        model.state.self.role !== "owner" ||
        !target ||
        target.role === "owner"
      )
        throw Error("无法修改该成员");
      if (method === "DELETE") {
        if (
          rows("expense").some(
            (e) => e.payBy === memberId || e.participants.includes(memberId),
          )
        )
          throw Error("请先调整关联账目再移除成员");
        model.state.members = model.state.members.filter(
          (m) => m.id !== memberId,
        );
      } else if (method === "PATCH") {
        if (["editor", "viewer"].includes(data.role)) target.role = data.role;
        if (data.name?.trim()) target.name = data.name.trim();
      }
    }
    save();
    return;
  }
  model.state = await request(
    "/trips/" +
      model.state.trip.id +
      "/members" +
      (memberId ? "/" + memberId : ""),
    method,
    data,
  );
  save();
}
export async function publishLocal(uploadCachedFile) {
  checkIdle();
  if (!model.state?.local) return;
  const previous = JSON.parse(JSON.stringify(model.state));
  const progressKey = "tm.mini.upload." + previous.trip.id;
  model.publishing = true;
  model.status = "正在上传行程，请保持页面打开";
  try {
    await login(previous.self.name);
    let progress = get(progressKey, null);
    if (progress && progress.userId !== model.auth.user.id)
      throw Error("请使用首次上传时的身份继续上传");
    if (!progress) {
      const created = await request("/trips", "POST", {
        ...previous.trip.data,
        records: [],
      });
      progress = {
        tripId: created.trip.id,
        userId: model.auth.user.id,
        mapping: { [previous.self.id]: created.self.id },
        records: {},
        files: {},
      };
      set(progressKey, progress);
    }
    let remote = await request("/trips/" + progress.tripId);
    for (const member of previous.members.filter(
      (m) => m.id !== previous.self.id,
    )) {
      if (progress.mapping[member.id]) continue;
      let target = remote.members.find(
        (m) =>
          m.name === member.name &&
          !Object.values(progress.mapping).includes(m.id),
      );
      if (!target) {
        remote = await request(
          "/trips/" + progress.tripId + "/members",
          "POST",
          { name: member.name },
        );
        target = remote.members.find(
          (m) =>
            m.name === member.name &&
            !Object.values(progress.mapping).includes(m.id),
        );
      }
      progress.mapping[member.id] = target.id;
      set(progressKey, progress);
    }
    for (const row of previous.records.filter((r) => r.kind === "place"))
      if (!progress.records[row.id])
        progress.records[row.id] = { id: await newId() };
    for (const row of previous.records)
      if (!progress.records[row.id])
        progress.records[row.id] = {
          id:
            row.kind === "event" && progress.records[row.data.sourcePlaceId]
              ? plannedEventId(progress.records[row.data.sourcePlaceId].id)
              : await newId(),
        };
    set(progressKey, progress);
    for (const row of previous.records) {
      const data = remapMemberReferences(row.data, progress.mapping);
      remapMemory(row.kind, row.id, data, progress.records);
      if (data.sourcePlaceId)
        data.sourcePlaceId = progress.records[data.sourcePlaceId]?.id || "";
      let entry = progress.records[row.id];
      const source = JSON.stringify(row.data);
      const isStory = row.kind === 'note' || row.kind === 'diary';
      if (entry?.done && entry.source === source && (!isStory || entry.memoryVersion === 1)) continue;
      if (!entry) {
        entry = progress.records[row.id] = { id: await newId() };
        set(progressKey, progress);
      }
      if (data.file) {
        if (!progress.files[data.file.id]) {
          progress.files[data.file.id] = await uploadCachedFile(
            data.file,
            progress.tripId,
            previous.trip.id,
          );
          set(progressKey, progress);
        }
        data.file = progress.files[data.file.id];
      }
      const result = await request(
        "/trips/" + progress.tripId + "/records",
        "POST",
        {
          id: entry.id,
          kind: row.kind,
          data,
        },
      );
      if (JSON.stringify(result.record.data) !== JSON.stringify(data)) {
        await request(
          "/trips/" + progress.tripId + "/records/" + entry.id,
          "PATCH",
          {
            version: result.record.version,
            patch: replacementPatch(result.record.data, data),
          },
        );
      }
      if (isStory) entry.memoryVersion = 1;
      entry.done = true;
      entry.source = source;
      set(progressKey, progress);
    }
    remote = await request("/trips/" + progress.tripId);
    for (const [id, entry] of Object.entries(progress.records)) {
      if (previous.records.some((r) => r.id === id)) continue;
      const record = remote.records.find((r) => r.id === entry.id);
      if (record)
        await request(
          "/trips/" + progress.tripId + "/records/" + entry.id,
          "DELETE",
          { version: record.version },
        );
      delete progress.records[id];
      set(progressKey, progress);
    }
    for (const [id, cloudId] of Object.entries(progress.mapping)) {
      if (previous.members.some((m) => m.id === id)) continue;
      await request(
        "/trips/" + progress.tripId + "/members/" + cloudId,
        "DELETE",
        {},
      );
      delete progress.mapping[id];
      set(progressKey, progress);
    }
    remote = await request("/trips/" + progress.tripId);
    remote = await request("/trips/" + progress.tripId, "PATCH", {
      patch: previous.trip.data,
      version: remote.trip.version,
    });
    for (const member of previous.members.filter(
      (m) => m.id !== previous.self.id && m.role === "viewer",
    )) {
      remote = await request(
        "/trips/" + progress.tripId + "/members/" + progress.mapping[member.id],
        "PATCH",
        { role: "viewer" },
      );
    }
    model.state = remote;
    model.conflict = null;
    model.status = "云端已连接";
    save();
    uni.removeStorageSync(progressKey);
  } catch (error) {
    model.status = "本机行程已保留，联网后可继续上传";
    throw error;
  } finally {
    model.publishing = false;
  }
}
export function rememberInvite(code) {
  set("tm.mini.invite", code);
}
export function pendingInvite() {
  return get("tm.mini.invite", "");
}
export function clearInvite() {
  uni.removeStorageSync("tm.mini.invite");
}
if (model.state) {
  model.status = model.state.local
    ? "已保存在本机"
    : "已打开本机缓存，等待同步";
  save();
}
