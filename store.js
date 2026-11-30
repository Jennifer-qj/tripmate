import { uid, initialRecords, mergePatch } from './shared.js';
import { API_BASE } from './config.js';

const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const write = (key, value) => localStorage.setItem(key, JSON.stringify(value));
export const session = read('tripmate.v3.session', null);
let auth = session;
export let state = null;
let changed = () => {};
let saving = false;
let uploadFile;
export const onFileUpload = callback => { uploadFile = callback; };
export let conflict = null;
export let syncIssue = null;
export const onChange = handler => { changed = handler; };
export const identity = () => auth?.user;
export const isLocal = () => Boolean(state?.local);
export const pending = () => read('tripmate.v3.queue', []).filter(op => op.tripId === state?.trip.id);
export const writable = () => Boolean(state && state.self.role !== 'viewer');
export const list = kind => (state?.records || []).filter(r => r.kind === kind).map(r => ({ ...r.data, id: r.id, version: r.version, author: r.author }));
export const trips = () => read('tripmate.v3.trips', []);

export async function request(path, method = 'GET', data, raw = false) {
  const headers = { ...(auth ? { Authorization: 'Bearer ' + auth.token } : {}) };
  if (data && !raw) headers['Content-Type'] = 'application/json';
  if (raw && data?.headers) Object.assign(headers, data.headers);
  let response;
  try {
    response = await fetch(API_BASE + '/api' + path, { method, headers, body: raw ? data?.body : data ? JSON.stringify(data) : undefined, signal: AbortSignal.timeout(55_000) });
  } catch { throw Object.assign(Error('云端暂时无法连接，改动会保存在本机等待重试'), { offline: true }); }
  const result = raw && method === 'GET' && response.ok ? await response.blob() : await response.json().catch(() => ({ error: '云端服务等待访问授权，暂时无法连接' }));
  if (!response.ok) throw Object.assign(Error(result.error), { status: response.status, record: result.record });
  return result;
}
export async function signIn(name) {
  if (auth) {
    auth.user = await request('/profile', 'PATCH', { name });
  } else auth = await request('/session', 'POST', { name });
  write('tripmate.v3.session', auth);
  return auth;
}
function cache() {
  write('tripmate.v3.cache.' + state.trip.id, state);
  const known = trips().filter(t => t.id !== state.trip.id);
  known.unshift({ id: state.trip.id, title: state.trip.data.title, local: state.local });
  write('tripmate.v3.trips', known);
  localStorage.setItem('tripmate.v3.last', state.trip.id);
}
export async function loadTrip(id) {
  conflict = null;
  syncIssue = null;
  state = read('tripmate.v3.cache.' + id, null);
  if (!state) state = await request('/trips/' + id);
  cache();
  changed();
  if (!state.local) await sync();
}
export async function createTrip(data, local = false, records) {
  if (local) {
    const member = { id: uid(), name: data.nickname || '我', role: 'owner', user_id: 'local' };
    state = { local: true, trip: { id: uid(), data, version: 1 }, members: [member], self: member, records: (records || initialRecords(member.id)).map(r => ({ ...r, version: 1 })) };
  } else {
    await signIn(data.nickname);
    state = await request('/trips', 'POST', { ...data, records });
  }
  conflict = null;
  syncIssue = null;
  cache();
  changed();
  return state;
}
export async function joinTrip(code, name) {
  await signIn(name);
  state = await request('/join', 'POST', { code });
  conflict = null;
  syncIssue = null;
  cache(); changed();
}
function apply(op, target = state) {
  const existing = target.records.find(r => r.id === op.id);
  if (op.method === 'POST' && !existing) target.records.push({ id: op.id, kind: op.kind, data: op.data, version: 1, author: target.self.user_id });
  if (op.method === 'PATCH' && existing) existing.data = mergePatch(existing.data, op.patch);
  if (op.method === 'DELETE') target.records = target.records.filter(r => r.id !== op.id);
}
async function mutate(op) {
  if (!writable()) throw Error('当前邀请为只读权限');
  op.tripId = state.trip.id;
  op.opId = uid();
  apply(op);
  if (!state.local) {
    const queue = read('tripmate.v3.queue', []);
    queue.push(op); write('tripmate.v3.queue', queue);
  }
  cache(); changed();
  if (!state.local) await sync();
}
export const add = (kind, data) => mutate({ method: 'POST', id: uid(), kind, data });
export const edit = (id, patch) => {
  const r = state.records.find(r => r.id === id);
  return mutate({ method: 'PATCH', id, version: r.version, patch });
};
export const remove = id => {
  const r = state.records.find(r => r.id === id);
  return mutate({ method: 'DELETE', id, version: r.version });
};
export async function sync() {
  if (!state || state.local || saving || conflict || syncIssue || !navigator.onLine) return;
  const tripId = state.trip.id;
  saving = true;
  try {
    let completed = 0;
    while (state?.trip.id === tripId && pending().length && completed < 100) {
      const op = pending()[0];
      const result = await request('/trips/' + op.tripId + '/records' + (op.method === 'POST' ? '' : '/' + op.id), op.method, op);
      const queue = read('tripmate.v3.queue', []);
      const index = queue.findIndex(q => op.opId ? q.opId === op.opId : q.tripId === op.tripId && q.id === op.id && q.method === op.method);
      if (index >= 0) queue.splice(index, 1);
      // Later changes to the same record depend on this acknowledged version.
      const next = queue.find(q => q.id === op.id && q.tripId === op.tripId);
      if (next) next.version = result.record.version;
      write('tripmate.v3.queue', queue);
      completed++;
    }
    if (state?.trip.id !== tripId) return;
    const remote = await request('/trips/' + tripId);
    if (state?.trip.id !== tripId) return;
    pending().forEach(op => apply(op, remote));
    state = remote;
    cache();
    localStorage.setItem('tripmate.v3.synced', new Date().toISOString());
  } catch (error) {
    if (state?.trip.id !== tripId) return;
    if (error.status === 409) conflict = { error, op: pending()[0] };
    else if (error.status >= 400 && error.status < 500 && pending().length) syncIssue = { error, op: pending()[0] };
    else if (!error.offline) throw error;
  } finally { saving = false; changed(); }
}
export async function resolveConflict(keepMine) {
  if (!conflict) return;
  const { op, error } = conflict;
  const queue = read('tripmate.v3.queue', []);
  const index = queue.findIndex(q => q.tripId === op.tripId && q.id === op.id);
  if (index >= 0) {
    if (keepMine && error.record) queue[index].version = error.record.version;
    else queue.splice(index, 1);
  }
  write('tripmate.v3.queue', queue); conflict = null;
  await sync();
}
export async function resolveSyncIssue(discard) {
  if (!syncIssue) return;
  if (discard) {
    const op = syncIssue.op;
    write('tripmate.v3.queue', read('tripmate.v3.queue', []).filter(q => !(q.tripId === op.tripId && q.id === op.id)));
  }
  syncIssue = null;
  await sync();
}
export async function settings(patch) {
  if (state.self.role !== 'owner') throw Error('仅发起人可修改行程');
  if (state.local) state.trip.data = { ...state.trip.data, ...patch };
  else state = await request('/trips/' + state.trip.id, 'PATCH', { patch, version: state.trip.version });
  cache(); changed();
}
export async function memberAction(method, data, id = '') {
  if (!state.local) state = await request('/trips/' + state.trip.id + '/members' + (id ? '/' + id : ''), method, data);
  else {
    if (method === 'POST') state.members.push({ id: uid(), name: data.name, role: 'editor', user_id: null });
    if (method === 'DELETE') {
      const used = list('expense').some(e => e.payBy === id || e.participants.includes(id));
      if (used) throw Error('请先调整关联账目再移除成员');
      state.members = state.members.filter(m => m.id !== id);
    }
  }
  cache(); changed();
}
export async function refreshInvites() {
  state = await request('/trips/' + state.trip.id + '/invites', 'POST', {});
  cache(); changed();
}
export async function publishLocal() {
  if (!state.local) return;
  const previous = structuredClone(state);
  const oldSelf = previous.self.id;
  await signIn(previous.self.name);
  const progressKey = 'tripmate.v3.upload.' + previous.trip.id;
  let progress = read(progressKey, null);
  if (!progress) {
    const created = await request('/trips', 'POST', { ...previous.trip.data, records: [] });
    progress = { tripId: created.trip.id, mapping: { [oldSelf]: created.self.id }, records: {} };
    write(progressKey, progress);
  }
  const mapping = progress.mapping;
  for (const member of previous.members.filter(m => m.id !== oldSelf)) {
    if (mapping[member.id]) continue;
    const updated = await request('/trips/' + progress.tripId + '/members', 'POST', { name: member.name });
    mapping[member.id] = updated.members.find(m => m.name === member.name && !Object.values(mapping).includes(m.id)).id;
    write(progressKey, progress);
  }
  for (const row of previous.records) {
    const data = structuredClone(row.data);
    if (data.per) data.per = Object.fromEntries(Object.entries(data.per).map(([key, val]) => [mapping[key] || key, val]));
    if (data.assignee) data.assignee = mapping[data.assignee] || '';
    if (data.payBy) data.payBy = mapping[data.payBy];
    if (data.participants) data.participants = data.participants.map(id => mapping[id]);
    if (data.memberId) data.memberId = mapping[data.memberId];
    let entry = progress.records[row.id];
    if (entry?.done) continue;
    if (!entry) {
      entry = { id: uid() };
      progress.records[row.id] = entry;
      write(progressKey, progress);
    }
    if (data.file?.local) {
      if (!uploadFile) throw Error('附件迁移未就绪，请重新打开页面');
      if (!entry.file) {
        entry.file = await uploadFile(data.file, progress.tripId);
        write(progressKey, progress);
      }
      data.file = entry.file;
    }
    await request('/trips/' + progress.tripId + '/records', 'POST', { id: entry.id, kind: row.kind, data });
    entry.done = true;
    write(progressKey, progress);
  }
  await loadTrip(progress.tripId);
  localStorage.removeItem(progressKey);
}
export function legacyTrips() {
  return Object.keys(localStorage).filter(k => k.startsWith('tripmate-space-')).map(key => ({ key, ...read(key, {}) })).filter(r => Array.isArray(r.items));
}
export async function importLegacy(key) {
  const old = read(key, null);
  if (!old) return;
  await createTrip({ title: old.trip?.tripTitle || '以前的旅行', place: old.trip?.tripPlace || '', nickname: old.members?.[0] || '我', budgetCents: 0 }, true, []);
  const mapping = { [old.members[0]]: state.self.id };
  for (const name of old.members.slice(1)) {
    await memberAction('POST', { name }); mapping[name] = state.members.at(-1).id;
  }
  for (const category of new Set(old.items.map(i => i.category))) await add('category', { name: category });
  for (const item of old.items) await add('item', {
    name: item.name, category: item.category, type: 'everyone', note: item.note || '', status: 'todo',
    per: Object.fromEntries(old.members.map(name => [mapping[name], ({ '我带': 'done', '不用带': 'skip' })[item.statuses?.[name]] || 'todo']))
  });
}
export function exportBackup() { return JSON.stringify({ format: 'tripmate-v3', exportedAt: new Date().toISOString(), state }, null, 2); }
export async function restoreBackup(data) {
  if (data.format !== 'tripmate-v3' || !Array.isArray(data.state?.records) || !Array.isArray(data.state?.members) || !data.state.trip?.data) throw Error('备份文件不正确');
  const restored = structuredClone(data.state);
  restored.local = true; restored.trip.id = uid(); restored.self.role = 'owner';
  state = restored; cache(); changed();
}
