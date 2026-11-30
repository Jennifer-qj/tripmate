import { test } from 'node:test';
import assert from 'node:assert/strict';
import { settlement, mergePatch, initialRecords } from '../shared.js';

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
