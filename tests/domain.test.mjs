import { test } from 'node:test';
import assert from 'node:assert/strict';
import { settlement, mergePatch, initialRecords, scheduleDraft, replacementPatch } from '../shared.js';

test('resumed uploads remove discarded fields and member statuses instead of preserving stale values', () => {
  const before = { name:'相机', lat:12, lng:23, per:{ a:'todo', removed:'done' }, file:{id:'old'} };
  const after = { name:'相机电池', per:{a:'done'} };
  assert.deepEqual(mergePatch(before,replacementPatch(before,after)),after);
});

test('AA settles every cent for an uneven split and excluded members', () => {
  const result = settlement([{ id:'a' },{ id:'b' },{ id:'c' }], [
    { amountCents:100, payBy:'a', participants:['a','b','c'] },
    { amountCents:101, payBy:'b', participants:['a','b'] }
  ]);
  assert.equal(Object.values(result.balances).reduce((sum,n)=>sum+n,0),0);
  const final = { ...result.balances };
  for (const t of result.transfers) { final[t.from] += t.amount; final[t.to] -= t.amount; }
  assert.deepEqual(Object.values(final),[0,0,0]);
});
test('editing a member status preserves other members', () => {
  assert.deepEqual(mergePatch({per:{a:'done',b:'todo'},note:'old'}, {per:{b:'skip'}}), {per:{a:'done',b:'skip'},note:'old'});
});
test('initial records have categories and each shared item has one assignee field', () => {
  const rows = initialRecords('member');
  assert.equal(rows.filter(r=>r.kind==='category').length,7);
  assert.equal(new Set(rows.map(r=>r.id)).size,rows.length);
  assert.ok(rows.some(r=>r.kind==='item' && r.data.name==='相机' && r.data.type==='shared' && r.data.assignee===''));
});
test('schedule drafts respect dates, pace and the user-provided order',()=>{
  const records=Array.from({length:5},(_,order)=>({kind:'place',data:{name:'地点'+order,order,category:'景点'}}));
  const draft=scheduleDraft({startDate:'2026-12-01',endDate:'2026-12-02',style:'relaxed'},records);
  assert.equal(draft.length,5);assert.equal(draft[3].date,'2026-12-02');assert.equal(draft[0].title,'地点0');
  assert.deepEqual(scheduleDraft({},records),[]);
});
