import test from 'node:test';
import assert from 'node:assert/strict';
import { planningMode, planningDateError, amapLink, amapPin, bothWant, agendaIssues } from '../planner.js';
import { parseRailNotice, ticketEvent, movedEventDate, sameTicket } from '../tickets.js';

const trip = { planningMode:'flexible', startDate:'2026-12-31', endDate:'2027-01-02' };
const notice = '【铁路12306】2026年12月31日 G1001 广州南 → 上海虹桥 22:40—次日07:20。订单号 E123AA；乘车人 张某，座位 05车06F。';

test('undated plans, same-day trips and legacy partial dates survive mode changes', () => {
  assert.equal(planningMode({}),'flexible');
  assert.equal(planningMode({startDate:'2026-12-31'}),'detailed');
  assert.equal(planningDateError({planningMode:'detailed'}),'');
  assert.equal(planningDateError({...trip,endDate:trip.startDate}),'');
  assert.match(planningDateError({...trip,endDate:''}),/同时/);
  assert.match(planningDateError({...trip,endDate:'2026-02-31'}),/有效/);
  assert.match(planningDateError({...trip,endDate:'2026-12-01'}),/早于/);
  assert.equal(planningDateError({...trip,endDate:''},{startDate:trip.startDate}),'');
});

test('name-only map, exact shared pins and mutual votes use real trip members', () => {
  const point={name:'清晖园（东门）',address:'广东·顺德', votes:{a:'want',b:'want',removed:'want'}};
  const link=new URL(amapLink(point,'佛山市'));
  assert.equal(link.hostname,'uri.amap.com');
  assert.equal(link.searchParams.get('keyword'),'清晖园（东门） 广东·顺德');
  assert.equal(link.searchParams.get('city'),'佛山市');
  assert.deepEqual([bothWant(point,[{id:'a'}]),bothWant(point,[{id:'a'},{id:'b'}])],[false,true]);
  assert.equal(amapPin('清晖园 https://surl.amap.com/test，点击查看'),'https://surl.amap.com/test');
  assert.throws(()=>amapPin('https://not-a-map.example/place'),/高德/);
  assert.equal(new URL(amapLink({name:'车站',lat:20,lng:110,coordType:'gcj02'})).pathname,'/navigation');
});

test('ticket notices stay local and only confirmed train fields survive, including overnight travel', () => {
  const draft=parseRailNotice(notice,trip);
  assert.deepEqual(draft,{train:'G1001',date:'2026-12-31',time:'22:40',arrivalDate:'2027-01-01',arrivalTime:'07:20',fromStation:'广州南',toStation:'上海虹桥'});
  const event=ticketEvent({...draft,journeyLeg:'outbound',notice,seat:'05车06F',passenger:'张某'});
  assert.doesNotMatch(JSON.stringify(event),/张某|05车|E123AA|12306/);
  assert.equal(sameTicket(event,event),true);
  assert.equal(sameTicket({...event,train:'G200'},event),false);
  assert.deepEqual(movedEventDate(event,'2027-01-03'),{date:'2027-01-03',arrivalDate:'2027-01-04'});
  assert.ok(agendaIssues(trip,[{...event,id:'a'},{id:'b',title:'集合',date:'2027-01-01',time:'07:00'}]).some(i=>i.type==='overlap'));
  assert.throws(()=>ticketEvent({...event,arrivalDate:event.date}),/跨夜/);
});

test('yearless and partial notifications ask for missing fields instead of inventing them', () => {
  const msg='【铁路12306】您已购1月1日广州南站8:30开G1001次列车。';
  assert.equal(parseRailNotice(msg,trip).date,'2027-01-01');
  assert.equal(parseRailNotice(msg).date,'');
  assert.equal(parseRailNotice(msg).arrivalTime,'');
  assert.equal(parseRailNotice(msg).fromStation,'广州南');
  assert.throws(()=>parseRailNotice('G1001、G2002 两张票'),/多趟/);
  assert.throws(()=>parseRailNotice('订单已退票 G1001'),/已出票/);
  assert.throws(()=>ticketEvent({journeyLeg:'return',date:'2026-12-31',time:'24:00'}),/开车时间/);
  assert.throws(()=>ticketEvent({journeyLeg:'return',date:'2026-12-31',time:'09:00',arrivalTime:'12:20'}),/一起/);
});
