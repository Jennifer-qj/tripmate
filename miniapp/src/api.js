import { reactive } from "vue";
import { mergePatch } from "../../shared.js";

let apiOrigin = "https://tripmate-jennifer-live.eupqzrnctdgj.chatgpt.site";
// #ifdef H5
if (["localhost", "127.0.0.1"].includes(location.hostname)) apiOrigin = "";
// #endif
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
});
let syncing = false;
export const rows = (kind) =>
  (model.state?.records || [])
    .filter((r) => r.kind === kind)
    .map((r) => ({ ...r.data, id: r.id, version: r.version }));
export const person = (id) =>
  model.state?.members.find((m) => m.id === id)?.name || "未指定";
export const writable = () =>
  Boolean(model.state && model.state.self.role !== "viewer");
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
    const known = get("tm.mini.trips", []).filter(
      (t) => t.id !== model.state.trip.id,
    );
    known.unshift({
      id: model.state.trip.id,
      title: model.state.trip.data.title,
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
        if (response.statusCode >= 200 && response.statusCode < 300)
          resolve(value);
        else
          reject(
            Object.assign(Error(value?.error || "云端暂时无法连接"), {
              status: response.statusCode,
              record: value?.record,
            }),
          );
      },
      fail() {
        reject(
          Object.assign(Error("暂时离线，改动已保存在本机"), { offline: true }),
        );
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
  await login(info.name);
  model.state = await request("/trips", "POST", {
    ...info,
    title: info.title,
    records: undefined,
  });
  save();
}
export async function join(code, name) {
  await login(name);
  model.state = await request("/join", "POST", { code });
  save();
}
export async function openTrip(id) {
  model.conflict = null;
  model.state = await request("/trips/" + id);
  save();
}
export async function health() {
  try {
    model.capabilities = await request("/health");
  } catch {
    model.status = "暂时离线";
  }
}
export async function randomBytes(length) {
  // #ifdef MP-WEIXIN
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
async function id() {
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
  if (op.method === "POST" && !existing)
    state.records.push({ id: op.id, kind: op.kind, data: op.data, version: 1 });
  if (op.method === "PATCH" && existing)
    existing.data = mergePatch(existing.data, op.patch);
  if (op.method === "DELETE")
    state.records = state.records.filter((r) => r.id !== op.id);
}
async function mutate(op) {
  if (!writable()) throw Error("当前为只读权限");
  op.opId = await id();
  op.tripId = model.state.trip.id;
  apply(op);
  model.queue.push(op);
  save();
  await sync();
}
export const add = async (kind, data) =>
  mutate({ method: "POST", id: await id(), kind, data });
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
  if (!model.state || syncing || model.conflict) return;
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
  if (keep && op && problem.error.record)
    op.version = problem.error.record.version;
  else
    model.queue = model.queue.filter(
      (q) => q.id !== problem.op?.id || q.tripId !== problem.op?.tripId,
    );
  model.conflict = null;
  save();
  await sync();
}
export async function settings(patch) {
  model.state = await request("/trips/" + model.state.trip.id, "PATCH", {
    patch,
    version: model.state.trip.version,
  });
  save();
}
export async function members(method, data, memberId = "") {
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
export function rememberInvite(code) {
  set("tm.mini.invite", code);
}
export function pendingInvite() {
  return get("tm.mini.invite", "");
}
export function clearInvite() {
  uni.removeStorageSync("tm.mini.invite");
}
