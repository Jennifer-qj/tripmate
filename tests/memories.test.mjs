import test from 'node:test';
import assert from 'node:assert/strict';
import { datedMoments, momentContext, momentNote, remapMemory, credit, memoryDocument, momentDraftKey } from '../memories.js';
import { shareInvitation } from '../miniapp/src/invites.js';
import { remapMemberReferences } from '../backup.js';

const member = {id:'me',name:'甲'}, friend = {id:'other',name:'乙'};
const event = {id:'stop1',date:'2026-12-02',title:'清晖园',place:'顺德'};
const first = momentContext({moments:[],event});
const voice = (ctx,id,person,text) => ({id,...momentNote(ctx,{member:person,text,date:ctx.memoryDate,location:ctx.location,at:'2026-12-02T21:00:00Z'})});

test('only an explicit WeChat edit share includes the edit code, with viewer and local fallbacks',()=>{
  const state={trip:{data:{title:'顺德'},code:'EDIT',view_code:'VIEW'}, self:{role:'owner'}};
  assert.match(shareInvitation(state,{from:'button',target:{dataset:{access:'edit'}}}).path,/trip=EDIT$/);
  assert.match(shareInvitation(state,{from:'button',target:{dataset:{access:'view'}}}).path,/trip=VIEW$/);
  assert.match(shareInvitation(state,{from:'menu'}).path,/trip=VIEW$/);
  assert.doesNotMatch(shareInvitation({...state,self:{role:'viewer'}},{from:'menu'}).path,/trip=/);
  assert.doesNotMatch(shareInvitation({...state,local:true},{from:'menu'}).path,/trip=/);
});
test('two independently composed voices at the same stop stay together after deleting a voice or rescheduling the event',()=>{
  const a=voice(first,'a',member,'我们避雨了'), b=voice(momentContext({moments:[],event}),'b',friend,'我听见了雨声');
  const other={...a,id:'c',momentKey:'other-stop',memoryDate:'2026-12-03'};
  const groups=datedMoments([other,b,a]);
  assert.equal(groups.length,2); assert.deepEqual(groups[0].voices.map(v=>v.text),['我们避雨了','我听见了雨声']);
  const context=momentContext({moments:groups,event:{...event,title:'修改后的计划',date:'2026-12-18'}});
  assert.deepEqual(context,first); assert.equal(datedMoments([b])[0].title,'清晖园');
  assert.equal(credit(b,[]),'乙'); assert.equal(credit(b,[{...friend,name:'新昵称'}]),'新昵称');
});

test('legacy diaries remain independent, undated entries stay undated and original local days survive UTC midnight',()=>{
  const stories=[{id:'a',title:'一天',at:'2026-12-01T18:10:00Z',memoryDate:'2026-12-02'},{id:'b',title:'一天',at:'2026-12-01T18:10:00Z'},{id:'c',text:'以前',at:'bad'}];
  assert.deepEqual(datedMoments(stories).map(m=>[m.key,m.date]),[['b','2026-12-01'],['a','2026-12-02'],['c','']]);
  assert.throws(()=>momentNote(first,{member,text:'   '}));assert.throws(()=>momentNote(first,{member,text:'有内容',date:'2026-02-30'}));
  assert.equal(momentNote(first,{member,file:{id:'photo'},date:event.date}).text,'');
  assert.notEqual(momentDraftKey('t','a',{event}),momentDraftKey('t','b',{event}));
  assert.notEqual(momentDraftKey('t','a',{event}),momentDraftKey('u','a',{event}));
});

test('backup publication keeps old and new scene references and remaps authors and appointments',()=>{
  const old={id:'old',title:'下雨',at:'2026-12-01T00:00:00Z',memberId:'me'};
  const ctx=momentContext({moments:[],moment:datedMoments([old])[0]});
  const reply=voice(ctx,'second',friend,'记得伞'); const map={old:{id:'cloud1'},second:{id:'cloud2'},stop1:{id:'newStop'}};
  const rows=[old,reply].map(({id,...d})=>{const data=remapMemberReferences(d,{me:'one',other:'two'});remapMemory('note',id,data,map);return {...data,id:map[id].id};});
  assert.equal(datedMoments(rows).length,1);assert.deepEqual(rows.map(v=>v.memberId),['one','two']);
  const linked=voice(first,'z',member,'另一站');remapMemory('note','z',linked,map);
  assert.equal(linked.memoryEventId,'newStop');
  assert.equal(momentContext({moments:datedMoments([linked]),event:{...event,id:'newStop'}}).momentKey,'stop1');
});

test('the selected book embeds only requested scenes and safe photos inline, reports missing images and excludes trip credentials and spending',async()=>{
  const selected=voice(first,'1',member,'<一起>');selected.file={id:'ok',mime:'image/png'};
  const missing={...selected,id:'2',file:{id:'absent',mime:'image/jpeg'}};
  const other={...selected,id:'3',momentKey:'off',text:'不选的私密经历',file:{id:'private',encrypted:true}};
  const groups=datedMoments([other,missing,selected]);let reads=[];
  const result=await memoryDocument({title:'旅行<合册>',moments:groups.filter(g=>g.key===first.momentKey),members:[member],imageBase64:async f=>{reads.push(f.id);if(f.id==='absent')throw Error();return 'AQID';}});
  assert.equal(result.missing,1);assert.deepEqual(reads,['ok','absent']);assert.match(result.html,/data:image\/png;base64,AQID/);
  assert.match(result.html,/&lt;一起&gt;/);assert.match(result.html,/清晖园/);assert.doesNotMatch(result.html,/不选的私密经历|共同花费|<一起>|momentKey|stop1/);
  const full=await memoryDocument({title:'标题',moments:[],members:[],overview:{details:'顺德',totals:'共同花费 ¥28',visited:[event]}});
  assert.match(full.html,/¥28/); assert.match(full.html,/清晖园/);
});
