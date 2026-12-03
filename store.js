import { uid, initialRecords, mergePatch, replacementPatch } from './shared.js';
import { API_BASE } from './config.js';
import { remapMemory } from './memories.js';
import { createBackup, prepareRestore, remapMemberReferences } from './backup.js';
import { rememberDeleted, localRestore, plannedEventId, placeEventData } from './planner.js';

const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const write = (key, value) => localStorage.setItem(key, JSON.stringify(value));
const savedSession = read('tripmate.v3.session', null);
export const session = savedSession?.token && savedSession?.user?.id ? savedSession : null;
const copyState = value => JSON.parse(JSON.stringify(value));
let auth = session;
export let state = null;
let changed = () => {};
let saving = false;
let publishing = false;
let uploadFile;
export const onFileUpload = callback => { uploadFile = callback; };
export let conflict = null;
export let syncIssue = null;
export let cloudAvailable = null;
export const onChange = handler => { changed = handler; };
export const identity = () => auth?.user;
export const isLocal = () => Boolean(state?.local);
export const pending = () => read('tripmate.v3.queue', []).filter(op => op.tripId === state?.trip.id);
export const writable = () => Boolean(state && state.self.role !== 'viewer' && !publishing);
const checkIdle = () => { if (publishing) throw Error('行程正在上传，请完成后再切换或编辑'); };
export const list = kind => (state?.records || []).filter(r => r.kind === kind).map(r => ({ ...r.data, id: r.id, version: r.version, author: r.author }));
export const trips = () => read('tripmate.v3.trips', []);

export async function request(path, method = 'GET', data, raw = false) {
  const headers = { ...(auth ? { Authorization: 'Bearer ' + auth.token } : {}) };
  if (data && !raw) headers['Content-Type'] = 'application/json';
  if (raw && data?.headers) Object.assign(headers, data.headers);
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      cloudAvailable = false;
      reject(Object.assign(Error('连接云端超时，可以重试。'), { offline: true }));
      controller?.abort();
    }, 55000);
  });
  async function send() {
    let response;
    try { response = await fetch(API_BASE + '/api' + path, {
      method, headers, body: raw ? data?.body : data ? JSON.stringify(data) : undefined,
      ...(controller ? { signal: controller.signal } : {})
    }); } catch {
      cloudAvailable = false;
      throw Object.assign(Error('未能连接到云端行程服务，请检查网络后重试。'), { offline: true });
    }
    if (raw && method === 'GET' && response.ok) {
      if ((response.headers.get('Content-Type') || '').includes('text/html')) throw Error('云端返回了网页，请稍后重试。');
      return response.blob();
    }
    let result;
    try { result = await response.json(); }
    catch { cloudAvailable = false; throw Object.assign(Error('云端未返回行程数据，请稍后重试。'), { status: response.status, unexpectedResponse: true }); }
    cloudAvailable = true;
    if (!response.ok) throw Object.assign(Error(result?.error || '云端请求失败，请重试。'), { status: response.status, record: result?.record });
    return result;
  }
  try { return await Promise.race([send(), timeout]); }
  finally { clearTimeout(timer); }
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
  checkIdle();
  conflict = null;
  syncIssue = null;
  state = read('tripmate.v3.cache.' + id, null);
  if (!state) state = await request('/trips/' + id);
  cache();
  changed();
  if (!state.local) await sync();
}
export async function createTrip(data, local = false, records) {
  checkIdle();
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
  checkIdle();
  if (!auth?.token || auth.user?.name !== String(name ?? '').trim()) await signIn(name);
  state = await request('/join', 'POST', { code });
  conflict = null;
  syncIssue = null;
  cache(); changed();
}
function apply(op, target = state) {
  const existing = target.records.find(r => r.id === op.id);
  if (op.method === 'POST' && !existing) {
    const previous=target.local && target.trash?.find(r=>r.id===op.id);
    const data=previous && op.intent==='schedule'?{...previous.data,...op.data,note:op.data.note || previous.data.note || ''}:op.data;
    target.records.push({ id: op.id, kind: op.kind, data, version: previous ? previous.version+1 : 1, author: target.self.user_id });
    if(target.local && target.trash)target.trash=target.trash.filter(r=>r.id!==op.id);
  }
  if (op.method === 'PATCH' && existing) existing.data = mergePatch(existing.data, op.patch);
  if (op.method === 'DELETE') {
    if (target.local && existing) rememberDeleted(target,existing,target.self.name);
    target.records = target.records.filter(r => r.id !== op.id);
  }
}
async function mutate(op) {
  checkIdle();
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
export const add = (kind, data, id = uid(), intent) => mutate({ method: 'POST', id, kind, data, ...(intent?{intent}:{}) });
export async function planPlace(placeId, timing) {
  const place = list('place').find(p=>p.id===placeId);
  if (!place) throw Error('地点已被移除，请刷新后重试');
  const existing = list('event').find(e=>e.sourcePlaceId===placeId), data = placeEventData(place,{...existing,...timing});
  if (existing) await edit(existing.id,{...data,done:existing.done});
  else await add('event',data,plannedEventId(placeId),'schedule');
}
export const getTrash = async () => state.local ? state.trash || [] : (await request('/trips/'+state.trip.id+'/trash')).records;
export async function restoreRecord(id,version) {
  checkIdle();
  if (!writable()) throw Error('当前邀请为只读权限');
  if (state.local) localRestore(state,id,version);
  else {
    const tripId=state.trip.id;
    const {record}=await request('/trips/'+tripId+'/records/'+id+'/restore','POST',{version});
    if (state?.trip.id!==tripId) return;
    state.records=state.records.filter(r=>r.id!==id);state.records.push(record);
  }
  cache();changed();
}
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
    if (keepMine && error.record) {
      queue[index].version = error.record.version;
      if(queue[index].intent==='schedule' && !error.record.deleted){queue[index].method='PATCH';queue[index].patch=replacementPatch(error.record.data,{...queue[index].data,note:queue[index].data.note || error.record.data.note || ''});delete queue[index].intent;}
    }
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
  checkIdle();
  if (state.self.role !== 'owner') throw Error('仅发起人可修改行程');
  if (state.local) state.trip.data = { ...state.trip.data, ...patch };
  else state = await request('/trips/' + state.trip.id, 'PATCH', { patch, version: state.trip.version });
  cache(); changed();
}
export async function memberAction(method, data, id = '') {
  checkIdle();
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
  checkIdle();
  if (!state.local) return;
  publishing = true; changed();
  try {
    const previous = copyState(state);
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
    for (const row of previous.records.filter(r=>r.kind==='place')) progress.records[row.id] ||= {id:uid()};
    for (const row of previous.records) progress.records[row.id] ||= {id:row.kind==='event' && progress.records[row.data.sourcePlaceId] ? plannedEventId(progress.records[row.data.sourcePlaceId].id) : uid()};
    write(progressKey,progress);
    for (const row of previous.records) {
      const data = remapMemberReferences(row.data, mapping);
      remapMemory(row.kind, row.id, data, progress.records);
      if (data.sourcePlaceId) data.sourcePlaceId = progress.records[data.sourcePlaceId]?.id || '';
      let entry = progress.records[row.id];
      const source = JSON.stringify(row.data);
      const isStory = row.kind === 'note' || row.kind === 'diary';
      if (entry?.done && entry.source === source && (!isStory || entry.memoryVersion === 1)) continue;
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
      const result = await request('/trips/' + progress.tripId + '/records', 'POST', { id: entry.id, kind: row.kind, data });
      if (JSON.stringify(result.record.data) !== JSON.stringify(data)) {
        await request('/trips/' + progress.tripId + '/records/' + entry.id, 'PATCH', { version: result.record.version, patch: replacementPatch(result.record.data, data) });
      }
      if (isStory) entry.memoryVersion = 1;
      entry.done = true; entry.source = source;
      write(progressKey, progress);
    }
    let remote = await request('/trips/' + progress.tripId);
    for (const [id, entry] of Object.entries(progress.records)) {
      if (previous.records.some(r => r.id === id)) continue;
      const record = remote.records.find(r => r.id === entry.id);
      if (record) await request('/trips/' + progress.tripId + '/records/' + entry.id, 'DELETE', { version: record.version });
      delete progress.records[id]; write(progressKey, progress);
    }
    for (const [id, cloudId] of Object.entries(mapping)) {
      if (previous.members.some(m => m.id === id)) continue;
      await request('/trips/' + progress.tripId + '/members/' + cloudId, 'DELETE', {});
      delete mapping[id]; write(progressKey, progress);
    }
    remote = await request('/trips/' + progress.tripId);
    await request('/trips/' + progress.tripId, 'PATCH', { patch: previous.trip.data, version: remote.trip.version });
    for (const member of previous.members.filter(m => m.id !== oldSelf && m.role === 'viewer')) {
      await request('/trips/' + progress.tripId + '/members/' + mapping[member.id], 'PATCH', { role: 'viewer' });
    }
    state = await request('/trips/' + progress.tripId);
    conflict = null; syncIssue = null; cache();
    localStorage.removeItem(progressKey);
  } finally { publishing = false; changed(); }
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
export const exportBackup = options => createBackup(copyState(state), options);
export async function restoreBackup(data, options) {
  checkIdle();
  const result = await prepareRestore(data, { newId: uid, ...options });
  if (result.files.length && !options?.cacheFile) throw Error('附件恢复未就绪，请刷新页面后重试');
  for (const file of result.files) await options.cacheFile(file.id, file.bytes);
  checkIdle();
  state = result.state;
  conflict = null; syncIssue = null;
  cache(); changed();
  return result.warning;
}
