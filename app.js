import * as store from './store.js';
import { CLOUD_ORIGIN } from './config.js';
import { tripPeriod, uid, categoryTemplates, settlement, packingSuggestions, scheduleDraft } from './shared.js';
import { parseBackup, MAX_BACKUP_BYTES } from './backup.js';
import { datedMoments, momentContext, momentNote, credit, memoryDocument, momentDraftKey } from './memories.js';
import { tripDays, agendaIssues, eventTiming, placeStage, parsePlaceLines, planningModes, planningMode, planningDateError, bothWant, amapPin, amapLink } from './planner.js';

const $ = selector => document.querySelector(selector);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]);
import { journeyLegs, ticketFields, parseRailNotice, ticketEvent, sameTicket, movedEventDate } from './tickets.js';
const money = cents => '¥' + (Number(cents || 0) / 100).toFixed(2);
const now = () => new Date().toISOString();
const today = () => new Date().toLocaleDateString('en-CA');
const fmt = value => value ? new Date(value).toLocaleString('zh-CN', { month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit' }) : '';
const name = id => store.state?.members.find(m => m.id === id)?.name || '未指定';
const safeURL = value => { try { const u = new URL(value); return ['https:', 'http:'].includes(u.protocol) ? u.href : ''; } catch { return ''; } };
const button = (action, label, id = '', style = 'button secondary small') => `<button type="button" class="${style}" data-act="${action}" data-id="${esc(id)}">${label}</button>`;
const heading = (title, subtitle, action = '') => `<div class="page-heading"><div><h1>${title}</h1>${subtitle ? `<p>${esc(subtitle)}</p>` : ''}</div>${action}</div>`;
const empty = (title, detail = '') => `<div class="empty"><strong>${title}</strong>${detail}</div>`;
const find = id => store.state?.records.find(r => r.id === id);
const data = id => find(id)?.data || {};
const controls = (kind, id) => `<div class="inline-actions write-action">${button('edit-' + kind, '编辑', id, '')}${button('remove', '删除', id, 'remove')}</div>`;
const nav = page => { closeDialogs(); location.hash = page; if (route() === page) render(); };
const route = () => location.hash.slice(1).split('?')[0] || 'home';
let filter = 'all', filterMember = '', posts = [], weather = null, parseResult = null;
let toastTimer, formSave, queueView = false;
let capabilities = null;
let memoryDay = '', chosenMoments = new Set();
const allMoments = () => datedMoments([...store.list('note'), ...store.list('diary')]);
let agendaDate = '', placeFilter = 'all', trashed = [], viewedTrip = '';
const aiHistory = [];
const features = [
  ['chat','群聊','☏'], ['ai','AI 助手','AI'], ['route','路线','⌁'], ['parse','拆攻略','↗'],
  ['note','随记','✎'], ['money','账本','¥'], ['vault','证件票据','▤'], ['remind','行程提醒','◴'],
  ['trash','回收站','↺'], ['diary','旅行日记','▥'], ['foot','足迹','⌖'], ['fav','收藏','♡'], ['memory','旅行回忆册','▧']
];

function toast(message) {
  $('#toast').textContent = message; $('#toast').classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('#toast').classList.remove('show'), 3500);
}
function closeDialogs() { document.querySelectorAll('dialog[open]').forEach(d => d.close()); }
function field(name, label, type = 'text', value = '', options = [], required = false) {
  const attributes = `name="${name}" ${required ? 'required' : ''}`;
  if (type === 'textarea') return `<label>${label}<textarea ${attributes} rows="4" maxlength="10000">${esc(value)}</textarea></label>`;
  if (type === 'select') return `<label>${label}<select ${attributes}>${options.map(o => {
    const [v, title] = Array.isArray(o) ? o : [o, o];
    return `<option value="${esc(v)}" ${v === value ? 'selected' : ''}>${esc(title)}</option>`;
  }).join('')}</select></label>`;
  if (type === 'checks') return `<label>${label}</label><div class="check-group">${options.map(o => `<label><input type="checkbox" name="${name}" value="${esc(o[0])}" ${value.includes(o[0]) ? 'checked' : ''}>${esc(o[1])}</label>`).join('')}</div>`;
  return `<label>${label}<input ${attributes} type="${type}" ${type === 'file' ? '' : `value="${esc(value)}"`} ${type === 'number' ? 'min="0" step="0.01"' : ''} ${type === 'file' ? 'accept="image/*,application/pdf"' : ''} ${['text', 'url'].includes(type) ? 'maxlength="500"' : ''}></label>`;
}
function showForm(title, fields, save, saveLabel = '保存') {
  closeDialogs();
  $('#editorFields').oninput = null;
  $('#editorTitle').textContent = title; $('#editorFields').innerHTML = fields;
  $('#formError').textContent = ''; $('#editorSave').textContent = saveLabel;
  $('#editorSave').hidden = !save; formSave = save;
  $('#modal').showModal();
  $('#editorFields input, #editorFields textarea')?.focus();
}
$('#editor').onsubmit = async event => {
  event.preventDefault();
  if (!formSave) return;
  const submit = $('#editorSave'); submit.disabled = true; $('#formError').textContent = '';
  const save = formSave;
  try { await save(new FormData(event.target)); if (formSave === save) { closeDialogs(); render(); } }
  catch (error) { $('#formError').textContent = error.message; }
  finally { submit.disabled = false; }
};
function setConnection() {
  $('#connection').textContent = !store.state ? '旅行空间' : store.isLocal() ? '本机保存' : store.conflict || store.syncIssue ? '有修改待确认' : store.pending().length ? `${store.pending().length} 项待同步` : !navigator.onLine || store.cloudAvailable === false ? '离线可查看' : store.cloudAvailable ? '云端已连接' : '正在连接';
}
function render() {
  if (store.state && viewedTrip!==store.state.trip.id) {viewedTrip=store.state.trip.id;agendaDate='';placeFilter='all';trashed=[];memoryDay='';chosenMoments.clear();}
  setConnection();
  document.querySelectorAll('.bottom-nav a').forEach(a => a.classList.toggle('active', a.dataset.page === route()));
  if (!store.state) { welcome(); return; }
  const pages = { home, list: packing, route: places, money: ledger, chat, note: () => writings('note'), diary: () => writings('diary'), remind: reminders, vault, memory, foot: footprints, fav: favorites, square, me, parse: parsePage, trash:trashPage };
  document.body.classList.toggle('read-only', !store.writable());
  const banner = store.conflict ? `<div class="notice conflict">同行人已修改或删除这条内容，当前改动已保留。${store.conflict.error.record ? button('keepMine', '保留我的修改') : ''}${button('useCloud', '采用云端内容')}</div>` : store.syncIssue ? `<div class="notice warning">${esc(store.syncIssue.error.message)}。这条改动仍保存在本机。${button('retrySync','重试同步')}${button('discardSync','撤销这条改动')}</div>` : '';
  $('#app').innerHTML = banner + (pages[route()] || home)();
}
function welcome() {
  $('#app').innerHTML = `<section class="welcome"><div class="eyebrow">一次旅行，一个共同空间</div><h1>下一站，和谁一起？</h1><p>把行程、行李、花费和路上的回忆放在一起。</p><div class="card"><h2>准备一次新的出发</h2><p class="form-hint">创建云端行程后，把邀请码发给同行的人。</p><div class="actions">${button('create', '新建云端行程', '', 'button')}${button('join', '输入邀请码')}${button('createLocal', '先在本机整理')}${button('restore', '从备份恢复')}</div></div>${tripChoices()}${legacyChoices()}</section>`;
}
function tripChoices() {
  return store.trips().length ? `<div class="card"><h2>最近的旅行</h2>${store.trips().map(t => `<div class="row-between"><span>${esc(t.title)} <small>${t.local ? '本机' : '云端'}</small></span>${button('openTrip', '打开', t.id)}</div>`).join('')}</div>` : '';
}
function legacyChoices() {
  return store.legacyTrips().map(t => `<div class="notice">发现旧版清单，含 ${t.items.length} 件物品。${button('legacy', '恢复这份清单', t.key)}</div>`).join('');
}
function planningFields(trip = {}) {
  const mode = planningMode(trip);
  const options = planningModes.map(m => '<label class="mode-choice"><input type="radio" name="planningMode" value="'+m.value+'" '+(mode===m.value?'checked':'')+'><span><strong>'+m.label+'</strong><small>'+m.hint+'</small></span></label>').join('');
  return '<fieldset class="plan-options"><legend>这趟想怎么安排</legend><div>'+options+'</div></fieldset>'+
    field('place','大概去哪儿（选填）','text',trip.place || '')+
    '<div class="split">'+field('startDate','出发日','date',trip.startDate || '')+field('endDate','返程日','date',trip.endDate || '')+'</div><p class="form-hint">日期待定时可留空。确定后填首尾两天，当天往返可选同一天。</p>';
}
function tripForm(local = false, copiedRecords) {
  showForm(local ? '新建本机行程' : '新建云端行程',
    field('nickname','你的昵称','text',store.identity()?.name || '',[],true) +
    field('title','行程名称（选填）') + planningFields() +
    '<details class="form-advanced"><summary>出行节奏</summary>'+field('style','安排行程时','select','relaxed',[['relaxed','慢慢逛'],['active','安排充实一点']])+'</details>' +
    (local ? '<p class="form-hint">保存在当前设备。之后可从“我的”上传为云端行程。</p>' : '<a href="connection.html" target="_blank" rel="noopener noreferrer" id="createCheck" hidden>检测此手机的连接</a>'),
    async f => {
      const values = Object.fromEntries(f);
      const error = planningDateError(values);
      if (error) throw Error(error);
      values.title = values.title.trim() || (values.place.trim() ? values.place.trim()+'之旅' : '我们的旅行');
      try { await store.createTrip(values, local, copiedRecords); }
      catch (error) {
        if (!local && (error.offline || error.unexpectedResponse || error.status >= 500)) $('#createCheck').hidden = false;
        throw error;
      }
      location.hash = 'home';
    }, '创建行程');
}
function joinForm(code = '') {
  showForm('加入同行人的旅行', field('name','你的昵称','text',store.identity()?.name || '',[],true) +
    field('code','邀请码','text',code,[],true) +
    '<a id="cloudJoin" class="quiet" rel="noreferrer" hidden>在服务域名打开</a> <a id="joinCheck" class="quiet" href="connection.html" target="_blank" rel="noopener noreferrer" hidden>检测此手机的连接</a>',
    async f => {
      const invite = f.get('code').trim();
      const alternate = $('#cloudJoin');
      alternate.hidden = true;
      $('#joinCheck').hidden = true;
      try { await store.joinTrip(invite, f.get('name')); }
      catch (error) {
        if (error.offline || error.status >= 500 || error.unexpectedResponse) {
          $('#joinCheck').hidden = false;
          if (location.origin !== new URL(CLOUD_ORIGIN).origin) {
            alternate.href = CLOUD_ORIGIN + '/#join?trip=' + encodeURIComponent(invite);
            alternate.hidden = false;
          }
          throw Error(error.message + ' 尚未加入，可用原邀请码重试。');
        }
        throw error;
      }
      history.replaceState(null,'',location.pathname + '#home');
    }, '加入行程');
}
function preparation() {
  const rows = store.list('item');
  let total = 0, ready = 0;
  rows.forEach(i => {
    const states = i.type === 'shared' ? [i.status] : store.state.members.filter(m => m.role !== 'viewer').map(m => i.per?.[m.id] || 'todo');
    total += states.length; ready += states.filter(s => ['done','skip'].includes(s)).length;
  });
  return { total, ready, percent: total ? Math.round(ready / total * 100) : 0 };
}
function home() {
  const trip = store.state.trip.data, progress = preparation();
  const difference = trip.startDate ? Math.ceil((new Date(trip.startDate + 'T00:00:00') - new Date().setHours(0,0,0,0)) / 86400000) : null;
  const timing = difference === null ? '日期待定' : difference > 0 ? `还有 ${difference} 天出发` : difference === 0 ? '今天出发' : '把路上的时刻记下来';
  const events = store.list('event').sort((a,b) => ((a.date||'') + (a.time||'')).localeCompare((b.date||'') + (b.time||''))).filter(e=>!agendaDate || e.date===agendaDate);
  const groups = events.reduce((days, event) => {
    const day = event.date || '待定日期';
    (days[day] ||= []).push(event);
    return days;
  }, Object.create(null));
  return `<section class="hero"><div class="hero-copy"><div class="eyebrow">${timing}</div><h1>${esc(trip.title)}</h1><div class="meta"><span>⌖ ${esc(trip.place || '目的地待定')}</span><span>${esc(tripPeriod(trip.startDate, trip.endDate))}</span><span>${store.state.members.length} 位同行人</span></div><div class="actions" style="margin-top:20px">${button('moment','记一刻','','button write-action')}${button('go-memory','旅行回忆册')}${store.state.self.role==='owner'?button('tripSettings','编辑行程 · '+planningModes.find(m=>m.value===planningMode(trip)).label):''}${button('go-chat','聊聊安排')}${button('go-route','看看路线')}</div></div><div class="hero-stamp"><strong>${progress.percent}%</strong><span>行李已确认</span><div class="progress"><i style="width:${progress.percent}%"></i></div><small>${progress.ready} / ${progress.total} 项</small></div></section>
  ${planningMode(trip)==='flexible'?wishPanel():''}${agendaPanel()}${ticketsPanel()}<div class="grid two"><section class="card"><div class="section-heading"><h2>这一路的安排</h2>${button('add-event','＋ 添加安排','','button small write-action')}</div>${events.length ? Object.entries(groups).map(([day, entries]) => `<div class="timeline-day">${esc(day)}</div>${entries.map(e => `<article class="timeline-item ${e.done ? 'done':''}"><span class="time">${esc(e.time)}</span><div class="event-copy"><h3>${esc(e.title)}</h3><p>${esc(e.place)} ${e.type ? ' · ' + esc(e.type) : ''}</p>${e.note ? `<p>${esc(e.note)}</p>` : ''}${e.place ? `<a target="_blank" rel="noopener" href="${esc(amapLink(store.list('place').find(p=>p.id===e.sourcePlaceId)||{name:e.place},trip.place,trip.travelMode))}">在高德查看地点</a>` : ''}</div><div class="inline-actions write-action">${button('checkin',e.done?'取消打卡':'打卡',e.id,'')}${button('eventMoment','记下这一站',e.id,'')}${button('edit-event','编辑',e.id,'')}${button('remove','删除',e.id,'remove')}</div></article>`).join('')}`).join('') : empty('先记下第一个安排','车次、集合时间、饭店和酒店都可以放进来。')}</section>
  <aside class="stack"><section class="card"><div class="section-heading"><h3>目的地天气</h3>${button('weather','查看未来四天','','quiet')}</div>${weatherHTML()}</section><section class="card"><div class="section-heading"><h3>这趟一起去的人</h3>${button('members','管理','','quiet')}</div>${store.state.members.map(m=>`<div class="member-row"><span>${esc(m.name)} ${m.id===store.state.self.id?'<small>我</small>':''}</span><small>${({owner:'发起人',editor:'可编辑',viewer:'只读'})[m.role]}</small></div>`).join('')}${button('add-member','＋ 添加成员','','quiet write-action')}</section><section class="card"><h3>随手记一笔</h3><p class="form-hint">把眼前的小事留下来。</p><div class="actions">${button('add-note','写随记','','button secondary small write-action')}${button('add-expense','记花费','','button secondary small write-action')}</div></section></aside></div>`;
}
function wishPanel() {
  const places=store.list('place'), common=places.filter(p=>bothWant(p,store.state.members));
  return '<section class="card wish-panel"><div><h2>我们想去哪儿</h2><p>'+ (places.length? '已收下 '+places.length+' 个地方'+(common.length?'，有 '+common.length+' 个至少两个人都想去。':'。同行人可以各自点「想去」。'):'先记一个店名、一条街，或一个想去的城市。')+'</p></div><div class="actions">'+button('add-place','记个地点','','button write-action')+button('go-route','全部地点')+(common.length?button('mutualPlaces','看看共同想去的地方'):'')+'</div></section>';
}
function ticketsPanel() {
  const tickets=store.list('event').filter(e=>e.journeyLeg).sort((a,b)=>(a.date+a.time).localeCompare(b.date+b.time));
  return '<section class="card travel-tickets"><div class="row-between"><h2>去程与返程</h2>'+button('ticketImport','粘贴车票通知','','button secondary small write-action')+'</div>'+
    (tickets.length?tickets.map(e=>'<div class="ticket-row"><div><strong>'+esc(e.title)+'</strong><p>'+esc(e.date+' '+e.time)+' 出发'+(e.arrivalTime?' · '+esc(e.arrivalDate+' '+e.arrivalTime)+' 到达':'')+'</p></div>'+button('ticketEdit','编辑',e.id,'quiet write-action')+'</div>').join(''):'<p class="form-hint">买好票后，在这里补开车时间和车站。</p>')+
    '<div class="actions write-action">'+button('ticketNew','＋ 填去程','outbound','quiet')+button('ticketNew','＋ 填返程','return','quiet')+'</div></section>';
}
function ticketForm(initial, id = '') {
  const fields=ticketFields.map(f=>field(f.key,f.label,f.type,initial[f.key]||'',(f.options||[]).map(o=>[o.value,o.label]),f.required)).join('');
  showForm('核对交通安排', fields, async form => {
    const value=ticketEvent(Object.fromEntries(form));
    if(store.list('event').some(e=>e.id!==id && sameTicket(e,value))) throw Error('这张票已在行程中，可从「去程与返程」编辑');
    if(id) await store.edit(id,value); else await store.add('event',{...value,done:false});
    toast('已存入每日安排');
  },'保存到行程');
}
function ticketImport() {
  showForm('导入车票通知',field('journeyLeg','这段交通','select','outbound',journeyLegs.map(o=>[o.value,o.label]))+
    field('notice','粘贴 12306 的单程购票通知或车票文字','textarea','',[],true)+
    '<p class="form-hint">在本机识别，只把核对后的乘车信息分享给同行人。</p>',form=>{
      const parsed=parseRailNotice(form.get('notice'),store.state.trip.data);
      ticketForm({...parsed,journeyLeg:form.get('journeyLeg')});
    },'识别并核对');
}
function agendaPanel() {
  const all=store.list('event'), issues=agendaIssues(store.state.trip.data,all);
  const days=[...new Set([...tripDays(store.state.trip.data),...all.map(e=>e.date).filter(Boolean)])].sort();
  return `<section class="card agenda-panel"><div class="row-between"><h2>按天安排</h2><div class="actions">${button('add-event',agendaDate?'添加当天安排':'添加安排','','button small write-action')}${button('go-route','从待规划地点中选')}${agendaDate&&all.some(e=>e.date===agendaDate)?button('moveAgendaDay','移动这一天的安排','','quiet write-action'):''}</div></div><div class="day-tabs">${button('agendaDay','全部日期','','chip '+(!agendaDate?'active':''))}${days.map(day=>button('agendaDay',esc(day.slice(5)),day,'chip '+(agendaDate===day?'active':''))).join('')}</div>${!days.length&&store.state.self.role==='owner'?button('tripSettings','定出发日和返程日','','quiet'):''}${issues.length?`<div class="notice warning" role="status"><strong>${issues.length} 项安排提醒</strong>${issues.slice(0,4).map(i=>`<p>${esc(i.message)}</p>`).join('')}${issues.length>4?button('agendaWarnings','查看全部提醒','','quiet'):''}</div>`:''}</section>`;
}
function planPlaceForm(id) {
  const place=store.list('place').find(p=>p.id===id), existing=store.list('event').find(e=>e.sourcePlaceId===id);
  if(!place)throw Error('地点已被移除');
  showForm('安排“'+place.name+'”',field('date','日期','date',existing?.date||agendaDate||store.state.trip.data.startDate||'',[],true)+field('time','开始时间','time',existing?.time||'')+field('durationMins','停留时长（分钟）','number',existing?.durationMins||60,[],true)+field('bufferMins','之后预留时间（分钟）','number',existing?.bufferMins||0),async f=>{
    const value=eventTiming(Object.fromEntries(f));await store.planPlace(id,value);agendaDate=value.date;nav('home');toast('已安排，可在时间线调整');
  });
}
async function loadTrash() {
  const tripId=store.state.trip.id, records=await store.getTrash();
  if(store.state?.trip.id!==tripId)return;
  trashed=records;render();
}
function trashPage() {
  return heading('回收站','最近 100 条已删除内容，可按原内容恢复。',button('refreshTrash','刷新'))+`<section class="card"><p class="form-hint">分类和分类内的物品需要分别恢复。当前内容备份不包含回收站，备份前请先恢复要保留的记录。</p>${trashed.length?trashed.map(r=>`<article class="list-row"><div class="row-between"><strong>${esc(r.data.name||r.data.title||r.data.text||'记录')}</strong><span class="pill">${esc(({category:'分类',item:'物品',event:'安排',place:'地点',expense:'账目',note:'随记',diary:'日记',vault:'票据',message:'聊天'})[r.kind]||r.kind)}</span></div><p class="form-hint">${fmt(r.deletedAt||r.updated_at)}${r.kind==='category'?' · 不会自动恢复分类内物品':''}</p>${button('restoreRecord','恢复',r.id,'quiet write-action')}</article>`).join(''):empty('这里没有已删除的内容')}</section>`;
}
function batchPlaces() {
  showForm('批量整理地点',field('sourceURL','来源链接（可选）','url')+field('lines','地点清单，每行一个；地址可用 ｜ 分隔','textarea','',[],true)+'<p class="form-hint">这里整理你填写的地点，不会自动抓取链接正文。提交后可预览并选择要加入的内容。</p>',async f=>{
    const rows=parsePlaceLines(f.get('lines'),f.get('sourceURL'));
    setTimeout(()=>showForm('确认待规划地点',field('selected','选择要加入的地点','checks',rows.map((_,i)=>String(i)),rows.map((p,i)=>[String(i),p.name+(p.address?' · '+p.address:'')])),async selected=>{
      let count=0;
      for(const index of selected.getAll('selected')){const value=rows[Number(index)];if(store.list('place').some(p=>p.name===value.name&&p.address===value.address))continue;await store.add('place',{...value,order:store.list('place').length});count++;}
      placeFilter='pending';nav('route');toast('已加入 '+count+' 个地点，重复内容已跳过');
    },'添加选中地点'),0);
  },'预览地点');
}
function places() {
  const all=store.list('place').sort((a,b)=>(a.order||0)-(b.order||0)), events=store.list('event');
  const entries=all.filter(p=>placeFilter==='all'||(placeFilter==='mutual'?bothWant(p,store.state.members):placeStage(p,events)===placeFilter)), stages=[['all','全部'],['mutual','共同想去'],['pending','待规划'],['planned','已安排'],['reserve','备选']];
  const routePlaces=all.filter(p=>!p.reserve);
  const routeURL=routePlaces.length?'https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent(routePlaces.at(-1).address||routePlaces.at(-1).name)+'&travelmode='+encodeURIComponent(store.state.trip.data.travelMode||'walking')+(routePlaces.length>1?'&origin='+encodeURIComponent(routePlaces[0].address||routePlaces[0].name):'')+(routePlaces.length>2?'&waypoints='+encodeURIComponent(routePlaces.slice(1,-1).map(p=>p.address||p.name).join('|')):''):'';
  return heading('一起想去的地方','先收集，再商量，确定后安排到某一天。',button('add-place','＋ 添加地点','','button write-action'))+`<div class="actions" style="margin-bottom:18px">${button('batchPlaces','批量整理地点')}${button('go-parse','AI 拆解攻略')}${button('go-home','查看每日安排')}${button('travelMode','出行方式')}</div>${routePlaces.length?`<details class="card map-stops"><summary>按顺序看地图</summary><ol>${routePlaces.map(p=>'<li><strong>'+esc(p.name)+'</strong><a href="'+esc(amapLink(p,store.state.trip.data.place,store.state.trip.data.travelMode))+'" rel="noopener" target="_blank">在高德打开</a></li>').join('')}</ol><a class="form-hint" href="${esc(routeURL)}" target="_blank" rel="noopener">在 Google 地图查看多站路线</a></details>`:''}<div class="filters">${stages.map(([key,label])=>button('placeFilter',label,key,'chip '+(placeFilter===key?'active':''))).join('')}</div><div class="grid two">${entries.map(p=>{
    const scheduled=events.find(e=>e.sourcePlaceId===p.id), vote=p.votes?.[store.state.self.id], source=safeURL(p.sourceURL);
    const choices=[['want','想去'],['maybe','都可以'],['skip','这次不去']];
    return `<article class="card candidate" data-place-id="${p.id}"><div class="row-between"><span class="pill">${esc(p.category||'景点')}</span><span class="pill">${scheduled?'已安排':p.reserve?'备选':'待规划'}</span></div><h2>${esc(p.name)}</h2><p>${esc(p.address||'地址待补充')}</p>${p.note?`<p>${esc(p.note)}</p>`:''}${source?`<a href="${esc(source)}" rel="noopener" target="_blank">查看来源</a>`:''}<div class="vote-list">${choices.map(([choice,label])=>{const people=store.state.members.filter(m=>p.votes?.[m.id]===choice);return people.length?`<small>${label}：${esc(people.map(m=>m.name).join('、'))}</small>`:''}).join('')||'<small>同行人还没有填写想法</small>'}</div><div class="actions write-action">${choices.map(([choice,label])=>button('vote-'+choice,label,p.id,'chip '+(vote===choice?'active':''))).join('')}</div>${scheduled?`<p class="schedule-label">${esc(scheduled.date)} ${esc(scheduled.time||'时间待定')} · ${scheduled.durationMins||60} 分钟</p>`:''}<div class="actions" style="margin-top:14px">${button('placeEvent',scheduled?'调整日期与时间':'安排进某一天',p.id,'quiet write-action')}${button('reservePlace',scheduled?'撤回到待规划':p.reserve?'放回待规划':'先放备选',p.id,'quiet write-action')}<a href="${esc(amapLink(p,store.state.trip.data.place,store.state.trip.data.travelMode))}" target="_blank" rel="noopener">在高德打开</a>${button('favoritePlace','收藏',p.id,'quiet')}${placeFilter==='all'?`<span class="inline-actions write-action">${all.indexOf(p)>0?button('placeUp','上移',p.id,'quiet'):''}${all.indexOf(p)<all.length-1?button('placeDown','下移',p.id,'quiet'):''}</span>`:''}${controls('place',p.id)}</div></article>`;
  }).join('')||'<section class="card">'+empty('这一组还没有地点','可以手动添加，或批量整理你收藏的地点。')+'</section>'}</div>`;
}
function weatherHTML() {
  if (!weather) return '<p class="form-hint">按当前目的地查询实际预报。预报日期以返回结果为准。</p>';
  const d = weather.daily;
  const rain = Math.max(...d.precipitation_probability_max) >= 50;
  return `<small>${esc(weather.name)} · Open-Meteo</small><div class="weather-days">${d.time.map((day,i)=>`<div class="weather-day">${day.slice(5)}<strong>${d.temperature_2m_min[i]}–${d.temperature_2m_max[i]}°</strong>降水 ${d.precipitation_probability_max[i]}%</div>`).join('')}</div>${rain?'<p class="form-hint" style="margin-top:14px">有降雨可能，可以准备雨伞并保留室内备选。</p>':''}`;
}
function statusSelect(item, member) {
  const value = member ? item.per?.[member.id] || 'todo' : item.status || 'todo';
  const options = [['todo','待准备'],['done','已准备'],['skip','不需要带']];
  if (!options.some(([key]) => key===value)) options.push([value,value]);
  options.push(['custom','其他，自由填写']);
  return `<select aria-label="${esc(item.name + ' ' + (member?.name || '共用物品') + ' 状态')}" class="status-${['done','skip'].includes(value)?value:'todo'}" data-status="${item.id}" data-member="${member?.id||''}" ${store.writable()?'':'disabled'}>${options.map(([key,label])=>`<option value="${esc(key)}" ${key===value?'selected':''}>${esc(label)}</option>`).join('')}</select>`;
}
function packing() {
  const members = store.state.members.filter(m=>m.role!=='viewer');
  let items = store.list('item').sort((a,b) => (a.order || 0) - (b.order || 0));
  if (filter !== 'all') items = items.filter(i => i.type === filter);
  if (filterMember) items = items.filter(i => i.type === 'shared' ? i.assignee === filterMember : (i.per?.[filterMember] || 'todo') !== 'skip');
  const categories = [...new Set([...store.list('category').map(c=>c.name), ...items.map(i=>i.category)])];
  const summary = members.map(m=>{
    const assigned = store.list('item').filter(i=>i.type==='shared'?i.assignee===m.id:i.per?.[m.id]!=='skip');
    return `<div class="list-row"><strong>${esc(m.name)}</strong><p>${assigned.length} 项 · 已准备 ${assigned.filter(i=>(i.type==='shared'?i.status:i.per?.[m.id])==='done').length} 项</p><small>${esc(assigned.map(i=>i.name).join('、')||'还没有物品')}</small></div>`;
  }).join('');
  return heading('共享清单','每人要带的，和一人带就够的。',button('add-item','＋ 添加物品','','button write-action')) +
    `<div class="actions" style="margin-bottom:20px">${button('templates','常用清单')}${button('checkMissing','检查遗漏')}${button('copyLast','复制上次清单')}${button('add-category','＋ 新建分类')}${button('copyAssignments','复制分工到群里')}</div>
    <div class="filters"><button class="chip ${filter==='all'?'active':''}" data-filter="all">全部</button><button class="chip ${filter==='everyone'?'active':''}" data-filter="everyone">每人必带</button><button class="chip ${filter==='shared'?'active':''}" data-filter="shared">一人带即可</button><select id="filterMember" aria-label="按成员筛选"><option value="">所有成员</option>${members.map(m=>`<option value="${m.id}" ${filterMember===m.id?'selected':''}>${esc(m.name)}</option>`).join('')}</select></div>
    <div class="table-scroll"><table class="packing-table"><thead><tr><th>物品</th>${members.map(m=>`<th>${esc(m.name)}</th>`).join('')}<th>操作</th></tr></thead><tbody>${categories.map(cat=>`<tr class="category"><td colspan="${members.length+2}"><div class="row-between"><strong>${esc(cat)}</strong><div class="inline-actions write-action">${button('categoryItem','＋ 物品',cat,'')}${button('deleteCategory','删除分类',cat,'remove')}</div></div></td></tr>${items.filter(i=>i.category===cat).map(i=>`<tr><td><span class="item-title">${esc(i.name)}</span><small class="pill">${i.type==='shared'?'一人带即可':'每人必带'}</small>${i.note?`<small class="item-note">${esc(i.note)}</small>`:''}</td>${i.type==='everyone'?members.map(m=>`<td>${statusSelect(i,m)}</td>`).join(''):`<td colspan="${Math.max(members.length,1)}"><div class="split"><select aria-label="${esc(i.name)} 负责人" data-owner="${i.id}" ${store.writable()?'':'disabled'}><option value="">谁来带？</option>${members.map(m=>`<option value="${m.id}" ${i.assignee===m.id?'selected':''}>${esc(m.name)}</option>`).join('')}</select>${statusSelect(i)}</div></td>`}<td>${controls('item',i.id)}</td></tr>`).join('')}`).join('')}</tbody></table></div>${!items.length?empty('这一页还没有物品','可以添加物品或从常用清单选择。'):''}<section class="card" style="margin-top:24px"><h2>按人看分工</h2>${summary}</section>`;
}
function ledger() {
  const expenses = store.list('expense'), total = expenses.reduce((sum,e)=>sum+e.amountCents,0);
  const budget = store.state.trip.data.budgetCents||0;
  const result = settlement(store.state.members,expenses);
  return heading('共同账本','记录谁垫付，按实际参与的人分摊。',button('add-expense','＋ 记一笔','','button write-action')) +
    `<div class="stats"><div class="stat"><span>共同花费</span><strong>${money(total)}</strong></div><div class="stat"><span>共同预算 ${button('budget','修改','','quiet')}</span><strong>${money(budget)}</strong></div><div class="stat"><span>${budget?'剩余预算':'账目数量'}</span><strong>${budget?money(budget-total):expenses.length+' 笔'}</strong></div></div>
    <div class="grid two"><section class="card"><h2>这趟的花费</h2>${expenses.length?expenses.map(e=>`<article class="list-row"><div class="row-between"><strong>${esc(e.title)}</strong><strong>${money(e.amountCents)}</strong></div><small>${esc(name(e.payBy))} 垫付 · ${esc(e.category)} · ${esc(e.date)}<br>分摊给 ${esc(e.participants.map(name).join('、'))}</small>${controls('expense',e.id)}</article>`).join(''):empty('还没有花费')}</section><aside class="card"><h2>AA 结算</h2><p class="form-hint" style="margin-top:12px">按分计入，零头依成员顺序分配。这里记录应转金额，实际转账请在线下完成。</p>${result.transfers.map(t=>`<div class="money-transfer"><span>${esc(name(t.from))} 给 ${esc(name(t.to))}</span><strong>${money(t.amount)}</strong></div>`).join('')||'<p class="form-hint">当前无需互相补款。</p>'}${button('exportMoney','导出账本 CSV','','quiet')}</aside></div>`;
}
function chat() {
  const messages = store.list('message').sort((a,b)=>(a.at||'').localeCompare(b.at||''));
  return heading('一起聊聊安排',store.isLocal()?'本机记录，上传云端行程后可共同聊天。':'同行人的消息会自动更新。') +
    `<section class="card"><div class="chat-list">${messages.length?messages.map(m=>`<article class="message ${m.memberId===store.state.self.id?'self':''}"><small>${esc(name(m.memberId))} · ${fmt(m.at)}</small><p>${esc(m.text)}</p>${m.decision?`<span class="pill peach">已敲定 · ${esc(m.decision)}</span>`:/住|吃|去|约|定|票|酒店|饭店/.test(m.text)?button('decide','敲定到行程',m.id,'quiet write-action'):''}</article>`).join(''):empty('从一句“我们几点出发？”开始')}</div><form id="chatForm" class="composer write-action"><textarea aria-label="聊天消息" name="text" required rows="2" maxlength="4000" placeholder="和同行人聊聊……"></textarea><button class="button">发送</button></form></section>`;
}
function attachmentHTML(file) {
  return file ? `<div class="file-list">${button('file','▤ ' + esc(file.name),file.id,'link-button')}</div>` : '';
}
function writings(kind) {
  const rows = store.list(kind).sort((a,b)=>(b.at||'').localeCompare(a.at||''));
  return heading(kind==='note'?'旅途随记':'旅行日记',kind==='note'?'记下风景，也记下这一刻的心情。':'给这趟旅行留几段自己的文字。',button('add-'+kind,kind==='note'?'＋ 写随记':'＋ 写日记','','button write-action')) +
    `<section class="card">${rows.length?rows.map(n=>`<article class="list-row"><div class="row-between"><h3>${esc(n.title||n.mood||'路上的一刻')}</h3><small>${fmt(n.at)}</small></div><p>${esc(n.text)}</p><small>${esc(name(n.memberId))} ${n.location?' · '+esc(n.location):''}</small>${attachmentHTML(n.file)}${controls(kind,n.id)}</article>`).join(''):empty('路上的小事值得记住')}</section>`;
}
function reminders() {
  const rows = store.list('reminder').sort((a,b)=>(a.when||'').localeCompare(b.when||''));
  return heading('行程提醒','可导入手机日历，在约定时间提醒。',button('add-reminder','＋ 新建提醒','','button write-action')) +
    `<div class="notice">网页打开时会检查到期提醒；关闭网页后的提醒，请导入手机日历。${button('calendar','导出到日历')}${button('notifications','开启网页通知')}</div><section class="card">${rows.map(r=>`<article class="list-row"><div class="row-between"><h3>${r.done?'✓ ':''}${esc(r.title)}</h3>${button('reminderDone',r.done?'重新开启':'已完成',r.id,'quiet write-action')}</div><p>${esc(r.when?.replace('T',' '))}</p>${controls('reminder',r.id)}</article>`).join('')||empty('重要的事，提前记一下')}</section>`;
}
function vault() {
  const rows = store.list('vault');
  return heading('证件与票据','附件用你设置的密码加密，再保存。',button('add-vault','＋ 保存票据','','button write-action')) +
    `<div class="notice">密码只用于设备内加解密，请自行记住。忘记密码后无法解密附件。下载过的附件可在此设备离线打开。</div><section class="card">${rows.map(v=>`<article class="list-row"><div class="row-between"><h3>${esc(v.title)}</h3><span class="pill">${esc(v.category||'票据')}</span></div><p>${esc(v.note)}</p>${attachmentHTML(v.file)}${controls('vault',v.id)}</article>`).join('')||empty('车票、门票和订单集中放好')}</section>`;
}
function writeMoment(source = {}) {
  if (!store.writable()) throw Error('当前行程为只读');
  const tripId = store.state.trip.id, member = { ...store.state.self }, recordId = uid();
  const context = momentContext({ moments: allMoments(), ...source, key: recordId });
  const attached = Boolean(source.event || source.moment);
  const draftKey = momentDraftKey(tripId, member.id, source);
  let draft = {};
  try { draft = JSON.parse(localStorage.getItem(draftKey)) || {}; } catch {}
  const fields = field('text','想记住什么？','textarea',draft.text || '') +
    (attached ? '<p class="form-hint">'+esc([context.memoryDate,context.sceneTitle,context.location].filter(Boolean).join(' · '))+'</p>'
      : '<div class="split">'+field('date','哪一天','date',draft.date || context.memoryDate,[],true)+field('place','在哪里（选填）','text',draft.place || '')+'</div>') +
    '<label>照片（选填）<input name="photo" type="file" accept="image/*"></label><small id="draftState" role="status">'+(draft.text?'已恢复本机文字草稿，照片需重新选择。':'')+'</small>';
  showForm(source.moment ? '补上我的视角' : '记一刻', fields, async form => {
    const picked = form.get('photo');
    const ensureTrip = () => { if (store.state?.trip.id !== tripId || store.state.self.id !== member.id || !store.writable()) throw Error('行程或身份已切换，请重新打开'); };
    ensureTrip();
    const note = momentNote(context, {text:form.get('text'),file:picked?.size ? picked : null,date:attached ? context.memoryDate : form.get('date'),location:attached ? context.location : form.get('place'),member,at:now()});
    if (note.file) note.file = await saveFile(picked);
    ensureTrip(); await store.add('note',note,recordId);
    try { localStorage.removeItem(draftKey); } catch {}
    toast('已记下这一刻');
  });
  const saveDraft = () => {
    const form = new FormData($('#editor'));
    const status = $('#draftState');
    if (!status) return;
    try {
      localStorage.setItem(draftKey,JSON.stringify({text:form.get('text'),date:form.get('date'),place:form.get('place')}));
      status.textContent = '文字草稿已存在本机。';
    } catch { status.textContent = '此设备未能保存草稿，请先保存记录。'; }
  };
  $('#editorFields').oninput = saveDraft;
}
function memory() {
  const trip = store.state.trip.data, moments = allMoments();
  const dates = [...new Set(moments.map(m=>m.date || 'unknown'))];
  if (!dates.includes(memoryDay)) memoryDay = '';
  const validKeys = new Set(moments.map(m=>m.key));
  chosenMoments = new Set([...chosenMoments].filter(key=>validKeys.has(key)));
  const shown = moments.filter(m=>!memoryDay || (m.date || 'unknown') === memoryDay);
  const days = [...new Set(shown.map(m=>m.date))];
  const introduction = '<section class="card book-intro"><div><h2>'+esc(trip.title)+'</h2><p>'+esc([trip.place,trip.startDate,trip.endDate].filter(Boolean).join(' · '))+'</p></div>'+button('moment','记一刻','','button write-action')+'</section>';
  const filters = '<div class="day-tabs">'+button('memoryDay','全部日期','','chip '+(!memoryDay?'active':''))+dates.map(d=>button('memoryDay',esc(d==='unknown'?'未标日期':d),d,'chip '+(memoryDay===d?'active':''))).join('')+'</div>';
  const entries = days.map(day=>'<section class="memory-day"><h2>'+esc(day || '未标日期')+'</h2>'+shown.filter(m=>m.date===day).map(m=>{
    const voices=m.voices.map(v=>'<article class="memory-voice"><strong>'+esc(credit(v,store.state.members))+'</strong>'+ (v.mood?' <small>'+esc(v.mood)+'</small>':'')+'<p>'+esc(v.text)+'</p>'+attachmentHTML(v.file)+'</article>').join('');
    return '<div class="card moment-card" data-moment="'+esc(m.key)+'"><div class="row-between"><h3>'+esc(m.title)+'</h3><label class="pick-moment"><input type="checkbox" data-pick-moment="'+esc(m.key)+'" '+(chosenMoments.has(m.key)?'checked':'')+'>选入册</label></div>'+(m.place&&m.place!==m.title?'<small>'+esc(m.place)+'</small>':'')+voices+button('replyMoment','补上我的视角',m.key,'quiet write-action')+'</div>';
  }).join('')+'</section>').join('');
  const selection = '<section class="card book-tools"><div><h3>带走这些回忆</h3><p>精选册只收录勾选片段里的署名、文字、地点和照片。</p></div><button class="button small" data-act="exportChosen" '+(!chosenMoments.size?'disabled':'')+'>导出精选（'+chosenMoments.size+'）</button></section>';
  const visited=store.list('event').filter(e=>e.done);
  const recap='<details class="card"><summary>行程回顾与完整导出</summary><p>'+visited.length+' 处打卡 · 共同花费 '+money(store.list('expense').reduce((s,e)=>s+e.amountCents,0))+'</p>'+visited.map(e=>'<p>'+esc([e.date,e.title,e.place].filter(Boolean).join(' · '))+'</p>').join('')+button('exportMemory','导出完整回忆册')+'</details>';
  return heading('旅行回忆册','')+introduction+(moments.length?filters+entries+selection:'<div class="card">'+empty('这趟旅行的第一页还空着','在这里，或从当天安排旁的“记下这一站”开始。')+'</div>')+recap;
}
function footprints() {
  const visited = store.list('event').filter(e=>e.done);
  return heading('我的足迹','来自时间线里的真实打卡。') +
    `<section class="card">${visited.map(e=>`<article class="footprint"><small>${esc(e.date)} · ${esc(e.time)}</small><h3>${esc(e.title)}</h3><p>${esc(e.place)}</p></article>`).join('')||empty('打卡后，你的足迹会出现在这里')}</section>`;
}
function favorites() {
  const rows=store.list('favorite');
  return heading('收藏夹','留住想再看的攻略和地点。',button('add-favorite','＋ 新收藏','','button write-action')) +
    `<section class="card">${rows.map(f=>`<article class="list-row"><h3>${esc(f.title)}</h3><p>${esc(f.note)}</p>${safeURL(f.url)?`<a target="_blank" rel="noopener" href="${esc(safeURL(f.url))}">打开链接</a>`:''}${controls('favorite',f.id)}</article>`).join('')||empty('把喜欢的地方和链接收进来')}</section>`;
}
function square() {
  return heading('旅行广场','分享走过的路线，也看看别人的旅行。',button('post','＋ 分享这趟旅行','','button')) +
    `<div class="actions" style="margin-bottom:18px">${button('loadPosts','刷新广场')}</div><section class="card">${posts.length?posts.map(p=>`<article class="post"><small>${esc(p.author_name)} · ${fmt(p.created_at)} · ${esc(p.data.place)}</small><h3>${esc(p.data.title)}</h3><p>${esc(p.data.text)}</p><div class="actions">${button('like',(p.liked?'♥':'♡')+' '+p.likes,p.id,'')}${button('savePost','收藏',p.id,'')}${p.data.route?.length?button('copyRoute','复制路线到当前行程',p.id,'write-action'):''}${p.author===store.identity()?.id?button('deletePost','删除',p.id,''):button('report','举报',p.id,'')}</div></article>`).join(''):empty('还没有载入旅行分享','点击刷新查看云端广场，或分享自己的路线。')}</section>`;
}
function me() {
  const member = store.state.self;
  return heading('我的旅行空间','每一次出发，都有迹可循。') +
    `<section class="card"><div class="profile"><div class="profile-avatar">${esc(member.name[0])}</div><div><h2>${esc(member.name)}</h2><p class="form-hint">${store.isLocal()?'当前行程保存在此设备':'已加入云端行程'}</p></div></div><div class="menu-grid">${features.filter(f=>['foot','fav','diary','memory','remind','vault'].includes(f[0])).map(([key,label,icon])=>`<button data-act="go-${key}"><span>${icon}</span>${label}</button>`).join('')}</div></section><section class="card" style="margin-top:22px"><h2>行程与数据</h2><div class="actions" style="margin-top:18px">${button('mobilePreview','小程序界面预览')}${button('members','同行人和权限')}${button('trips','切换行程')}${button('create','新建云端行程')}${button('duplicate','复制本次清单新建行程')}${button('openTrash','回收站')}${button('backup','导出完整备份')}${button('restore','恢复备份')}${store.isLocal()?button('publish','上传为云端行程'):button('sync','立即同步')}</div><p class="form-hint" style="margin-top:18px">离线时可查看已打开的行程，编辑会等待联网后同步。证件附件需先在本设备打开一次。</p>${legacyChoices()}</section>`;
}
function parsePage() {
  return heading('拆解旅行攻略','粘贴攻略正文或上传截图，再选择要加入路线的地点。') +
    `<section class="card"><form id="parseForm">${field('url','原帖链接（可选）','url')}${field('text','攻略正文','textarea')}${field('image','攻略截图（可选）','file')}<p class="form-hint">AI 会列出疑似推广线索供你判断，无法保证一篇内容是否为广告。</p><button class="button">解析攻略</button></form>${parseResult?`<div style="margin-top:24px"><h3>提取结果</h3><p>${esc(parseResult.summary)}</p>${(parseResult.adSignals||[]).map(s=>`<p class="notice warning">${esc(s)}</p>`).join('')}${(parseResult.places||[]).map((p,i)=>`<div class="list-row"><strong>${esc(p.name)} · ${esc(p.category)}</strong><p>${esc(p.address||p.reason)}</p>${button('importPlace','加入路线',String(i),'quiet write-action')}</div>`).join('')}</div>`:''}</section>`;
}

function editRecord(kind, id = '', defaults = {}) {
  const original = id ? data(id) : defaults;
  let fields = '', transform = f => Object.fromEntries(f);
  const members = store.state.members.filter(m=>m.role!=='viewer').map(m=>[m.id,m.name]);
  const save = async f => {
    const value = await transform(f);
    if (id) await store.edit(id,value); else await store.add(kind,value);
    toast(store.isLocal()?'已保存在本机':'改动已提交');
  };
  if (kind === 'item') {
    const cats = [...new Set(store.list('category').map(c=>c.name))];
    if (!cats.length) cats.push('其他类');
    fields = field('name','物品名称','text',original.name||'',[],true) + field('category','分类','select',original.category||cats[0],cats) +
      field('type','携带方式','select',original.type||'everyone',[['everyone','每人必带'],['shared','一人带即可']]) + field('note','备注','textarea',original.note||'');
    transform = f => ({ ...Object.fromEntries(f), per: original.per || {}, assignee: original.assignee || '', status: original.status || 'todo', order: original.order ?? store.list('item').length });
  }
  if (kind === 'event') {
    if (original.journeyLeg) return ticketForm(original,id);
    fields = field('title','安排名称','text',original.title||'',[],true) +
      '<div class="split">' + field('date','日期','date',original.date||agendaDate||store.state.trip.data.startDate||'',[],true) + field('time','时间','time',original.time||'') + '</div>' +
      field('type','类型','select',original.type||'游玩',['游玩','交通','美食','住宿','提醒']) +
      field('place','地点','text',original.place||'') + field('durationMins','停留时长（分钟）','number',original.durationMins??60,[],true)+field('bufferMins','之后预留时间（分钟）','number',original.bufferMins??0)+field('note','备注与备选安排','textarea',original.note||'');
    transform = f => ({ ...Object.fromEntries(f), ...eventTiming(Object.fromEntries(f)), done: original.done || false });
  }
  if (kind === 'place') {
    fields = field('name','地点名称','text',original.name||'',[],true) +
      field('category','类型','select',original.category||'景点',['景点','美食','住宿','交通']) +
      field('address','地址或地图搜索词','text',original.address||'') +
      field('sourceURL','来源链接（可选）','url',original.sourceURL||'') +
      field('mapURL','高德地点分享链接（选填）','text',original.mapURL||'') +
      field('note','备注','textarea',original.note||'');
    transform = f => {
      const value = Object.fromEntries(f);
      value.mapURL = amapPin(value.mapURL);
      value.order = original.order ?? store.list('place').length;
      return value;
    };
  }
  if (kind === 'expense') {
    fields = field('title','这笔是什么花费','text',original.title||'',[],true) +
      field('amount','金额（元）','number',original.amountCents?original.amountCents/100:'',[],true) +
      field('category','分类','select',original.category||'餐饮',['餐饮','住宿','交通','门票','购物','其他']) +
      field('payBy','谁先垫付','select',original.payBy||store.state.self.id,members) +
      field('participants','谁参与分摊','checks',original.participants||members.map(([id])=>id),members) +
      field('date','日期','date',original.date||today());
    transform = f => {
      const amountCents = Math.round(Number(f.get('amount'))*100), participants=f.getAll('participants');
      if (!(amountCents>0)||amountCents>=100_000_000||!participants.length) throw Error('请填写有效金额并至少选择一位分摊成员');
      return { title:f.get('title'),amountCents,category:f.get('category'),payBy:f.get('payBy'),participants,date:f.get('date') };
    };
  }
  if (['note','diary'].includes(kind)) {
    fields = field('title',kind==='note'?'标题（可选）':'日记标题','text',original.title||'') +
      (kind==='note'?field('mood','此刻心情','select',original.mood||'',[['','不填写'],'开心','悠闲','惊喜','有点累','不太顺利']):'') +
      field('text','想记下的话','textarea',original.text||'',[],kind==='diary') +
      field('location','地点（可选）','text',original.location||'') +
      button('locate','填入当前位置','','quiet') + field('photo','添加照片（可选）','file');
    transform = async f => {
      const value = { title:f.get('title'),text:f.get('text'),mood:f.get('mood')||'',location:f.get('location'),at:original.at||now(),memberId:original.memberId||store.state.self.id };
      const file=f.get('photo');
      if (!value.text.trim() && !file?.size && !original.file) throw Error('写一句话或选一张照片即可保存');
      value.file=file?.size?await saveFile(file):original.file||null;
      return value;
    };
  }
  if (kind === 'reminder') {
    fields = field('title','提醒事项','text',original.title||'',[],true) + field('when','提醒时间','datetime-local',original.when||'',[],true);
    transform = f => ({ ...Object.fromEntries(f), done:original.done||false, memberId:store.state.self.id });
  }
  if (kind === 'favorite') fields = field('title','收藏名称','text',original.title||'',[],true) + field('url','链接（可选）','url',original.url||'') + field('note','备注','textarea',original.note||'');
  if (kind === 'vault') {
    fields = field('title','票据名称','text',original.title||'',[],true) +
      field('category','类型','select',original.category||'订单',['订单','车票','机票','门票','证件','其他']) +
      field('note','备注（请勿填写证件号码）','textarea',original.note||'') +
      field('attachment','附件'+(id?'（可选替换）':''),'file','',[],!id) +
      field('password','附件密码（至少 8 位）','password','',[],!id);
    transform = async f => {
      const file=f.get('attachment');
      const value={title:f.get('title'),category:f.get('category'),note:f.get('note'),file:original.file||null};
      if(file?.size){
        const password=f.get('password');
        if(password.length<8)throw Error('附件密码至少 8 位');
        value.file=await saveFile(file,password);
      }
      return value;
    };
  }
  showForm((id?'编辑':'添加') + ({item:'物品',event:'安排',place:'地点',expense:'账目',note:'随记',diary:'日记',reminder:'提醒',favorite:'收藏',vault:'票据'})[kind],fields,save);
}

async function blobDB() {
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('tripmate-files-v3',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('files');
    request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
  });
}
async function blobCache(id, blob) {
  const db=await blobDB();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('files',blob?'readwrite':'readonly');
    const request=blob?tx.objectStore('files').put(blob,id):tx.objectStore('files').get(id);
    tx.oncomplete=()=>resolve(request.result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error || Error('本机存储未完成'));
  }).finally(()=>db.close());
}
const base64 = value => {
  const bytes=new Uint8Array(value), parts=[];
  for(let i=0;i<bytes.length;i+=8192)parts.push(String.fromCharCode(...bytes.subarray(i,i+8192)));
  return btoa(parts.join(''));
};
const unbase64 = str => Uint8Array.from(atob(str),c=>c.charCodeAt(0));
async function fileKey(password,salt) {
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:210000,hash:'SHA-256'},key,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
async function saveFile(file,password) {
  if(file.size>7_500_000)throw Error('单个文件需小于 7.5MB');
  let blob=file;
  if(password) {
    const salt=crypto.getRandomValues(new Uint8Array(16)), iv=crypto.getRandomValues(new Uint8Array(12));
    const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv},await fileKey(password,salt),await file.arrayBuffer());
    blob=new Blob([JSON.stringify({salt:base64(salt),iv:base64(iv),cipher:base64(cipher)})],{type:'application/octet-stream'});
    if(blob.size>8_000_000)throw Error('加密后超过 8MB，请缩小附件');
  }
  const info=store.isLocal()?{id:uid(),size:blob.size}:await store.request('/trips/'+store.state.trip.id+'/files','POST',{body:blob,headers:{'Content-Type':blob.type||'application/octet-stream','X-File-Name':encodeURIComponent(password?'encrypted.bin':file.name)}},true);
  await blobCache(info.id,blob);
  return {...info,name:file.name,mime:file.type,encrypted:Boolean(password),local:store.isLocal()};
}
async function rawFile(info,tripId=store.state.trip.id) {
  let blob=await blobCache(info.id);
  if(!blob) {
    if(info.local || info.missing)throw Error('本机缺少附件“'+info.name+'”，请在原设备重新添加');
    blob=await store.request('/trips/'+tripId+'/files/'+info.id,'GET',undefined,true);
    await blobCache(info.id,blob);
  }
  return blob;
}
async function getFile(info,password) {
  const blob=await rawFile(info);
  if(!info.encrypted)return blob;
  const envelope=JSON.parse(await blob.text());
  try {
    const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:unbase64(envelope.iv)},await fileKey(password,unbase64(envelope.salt)),unbase64(envelope.cipher));
    return new Blob([plain],{type:info.mime});
  } catch {throw Error('密码不正确，无法解密附件');}
}
function download(blob,filename) {
  const link=document.createElement('a'),url=URL.createObjectURL(blob);
  link.href=url;link.download=filename;link.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
}
async function openFile(id) {
  const info=store.state.records.map(r=>r.data.file).find(file=>file?.id===id);
  if(!info)throw Error('附件记录不存在');
  let password;
  if(info.encrypted) {
    showForm('解密附件',field('password','输入保存时设置的密码','password','',[],true),async f=>{
      const blob=await getFile(info,f.get('password'));download(blob,info.name);
    },'解密并下载');
    return;
  }
  const blob=await getFile(info);
  if(info.mime.startsWith('image/')){
    const url=URL.createObjectURL(blob);
    showForm(info.name,`<img class="photo" alt="${esc(info.name)}" src="${url}">`,null);
    $('#modal').addEventListener('close',()=>URL.revokeObjectURL(url),{once:true});
  } else download(blob,info.name);
}
store.onFileUpload(async (info, tripId) => {
  const blob = await blobCache(info.id);
  if (!blob) throw Error('本机缺少附件“' + info.name + '”，请在保存附件的原设备上传行程');
  const remote = await store.request('/trips/' + tripId + '/files', 'POST', {
    body: blob,
    headers: { 'Content-Type': blob.type || 'application/octet-stream', 'X-File-Name': encodeURIComponent(info.encrypted ? 'encrypted.bin' : info.name) }
  }, true);
  await blobCache(remote.id, blob);
  return { ...info, ...remote, name: info.name, mime: info.mime, local: false };
});
async function aiRequest(question,mode='chat',image) {
  if(store.isLocal())throw Error('请先把当前行程上传为云端行程，再使用 AI');
  return store.request('/trips/'+store.state.trip.id+'/ai','POST',{question,mode,image});
}
async function askAI(question) {
  $('#aiDrawer').hidden=false;
  aiHistory.push({role:'user',text:question});renderAI();
  const form=$('#aiForm');form.querySelector('button').disabled=true;
  try {
    const result=await aiRequest(question);
    aiHistory.push({role:'assistant',text:result.answer});
  } catch(error) {aiHistory.push({role:'assistant',text:error.message});}
  finally {form.querySelector('button').disabled=false;renderAI();}
}
function renderAI() {
  const status = capabilities && !capabilities.ai ? '<p class="notice">AI 问答等待模型服务配置。下方行程工具可直接使用。</p>' : '<p class="form-hint">AI 问答会参考当前行程，生成结果请核对。</p>';
  $('#aiMessages').innerHTML=status+aiHistory.map(m=>`<div class="ai-entry ${m.role}">${esc(m.text)}</div>`).join('');
  $('#aiMessages').scrollTop=$('#aiMessages').scrollHeight;
}
$('#aiForm').onsubmit=e=>{e.preventDefault();const q=$('#aiQuestion').value.trim();if(q){$('#aiQuestion').value='';askAI(q);}};
async function screenshotData(file) {
  if(!file?.size)return undefined;
  if(!/^image\//.test(file.type))throw Error('攻略截图请使用图片格式');
  const bitmap=await createImageBitmap(file);
  const scale=Math.min(1,1400/Math.max(bitmap.width,bitmap.height));
  const canvas=document.createElement('canvas');canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);
  canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
  bitmap.close();
  const value=canvas.toDataURL('image/jpeg',.75);
  if(value.length>1_500_000)throw Error('截图仍然过大，请裁剪后再试');
  return value;
}
async function loadPosts() {
  if(!store.identity())throw Error('请先创建或加入云端行程，再访问共享广场');
  posts=(await store.request('/posts')).posts;render();
}
function showMembers() {
  const rows=store.state.members.map(m=>`<div class="member-row"><div><strong>${esc(m.name)}</strong><small>${m.user_id?'已绑定访问身份':'由同行人添加'} · ${({owner:'发起人',editor:'可编辑',viewer:'只读'})[m.role]}</small></div>${m.role!=='owner'&&store.state.self.role==='owner'?`<div class="inline-actions">${!store.isLocal()?button('roleMember',m.role==='viewer'?'设为可编辑':'设为只读',m.id,''):''}${button('removeMember','移除',m.id,'remove')}</div>`:''}</div>`).join('');
  showForm('同行人和权限',rows+button('add-member','＋ 添加成员','','quiet'),null);
}
function invite() {
  if(!store.state){joinForm();return;}
  if(store.isLocal()){
    showForm('把同行人邀请进来','<p class="form-hint">当前为本机行程。上传到云端后，就会生成可供同行人加入的邀请码。</p>'+button('publish','上传为云端行程','','button'),null);
    return;
  }
  const trip=store.state.trip;
  showForm('邀请同行人',trip.code?`<p class="form-hint">持有编辑码的人可以加入并共同填写。</p><h2>${esc(trip.code)}</h2><div class="actions" style="margin:16px 0">${button('copyInvite','复制编辑邀请','','button')}${button('copyViewInvite','复制只读邀请')}</div><small>只读码 ${esc(trip.view_code)}</small>${store.state.self.role==='owner'?'<div style="margin-top:22px">'+button('rotateInvite','更换邀请码')+'</div>':''}`:'<p>当前为只读访问，请向发起人索取邀请。</p>',null);
}
async function clipboard(value) {
  try{await navigator.clipboard.writeText(value);toast('已复制');}
  catch{showForm('复制内容',field('copy','内容','textarea',value),null);}
}
function missingItems() {
  const missing=packingSuggestions(store.state.trip.data,store.state.records,weather);
  showForm('清单查漏',`<p class="form-hint">根据常用物品、旅行天数和已查询的天气检查。可以按自己的需要选择。</p>${missing.length?field('names','建议补充','checks',missing,missing.map(n=>[n,n])):empty('常用项目已经列上了')}`,missing.length?async f=>{for(const name of f.getAll('names'))await store.add('item',{name,category:'其他类',type:'everyone',per:{},status:'todo',assignee:'',note:''});}:null,'加入清单');
}
function toolBudget() {
  if (!store.state) throw Error('请先创建或加入一次旅行');
  const expenses=store.list('expense');
  const total=expenses.reduce((sum,e)=>sum+e.amountCents,0);
  const result=settlement(store.state.members,expenses);
  const lines=result.transfers.map(t=>name(t.from)+' 给 '+name(t.to)+' '+money(t.amount));
  aiHistory.push({role:'tool',text:'账本计算结果\n共同花费 '+money(total)+'，共 '+expenses.length+' 笔。\n'+(lines.join('\n')||'目前无需互相补款。')});
  renderAI();
}
function previewSchedule() {
  if (!store.state) throw Error('请先创建或加入一次旅行');
  const draft=scheduleDraft(store.state.trip.data,store.state.records);
  if (!draft.length) throw Error('请先填写出发日期，并在路线中加入想去的地点');
  const existing=store.list('event');
  const fresh=draft.filter(e=>!existing.some(old=>old.title===e.title&&old.date===e.date));
  showForm('按地点顺序生成的行程草案','<p class="form-hint">这是根据已填地点与出行节奏生成的时间安排，尚未计算真实交通耗时和营业时间，请确认后加入。</p>'+draft.map(e=>`<div class="list-row"><strong>${esc(e.date)} ${esc(e.time)}</strong><p>${esc(e.title)}</p><small>${esc(e.place)}</small></div>`).join(''),store.writable()&&fresh.length?async()=>{for(const event of fresh)await store.add('event',event);toast('已加入 '+fresh.length+' 条安排');}:null,'加入时间线');
}
async function exportMemory(selectedOnly = false) {
  const trip = store.state.trip.data, moments = allMoments().filter(m=>!selectedOnly || chosenMoments.has(m.key));
  if (selectedOnly && !moments.length) throw Error('请先勾选要带走的片段');
  const overview = selectedOnly ? undefined : {
    details:[trip.place,trip.startDate,trip.endDate,store.state.members.map(m=>m.name).join('、')].filter(Boolean).join(' · '),
    totals:'共同花费 '+money(store.list('expense').reduce((s,e)=>s+e.amountCents,0)),
    visited:store.list('event').filter(e=>e.done)
  };
  const result = await memoryDocument({title:trip.title,moments,members:store.state.members,overview,imageBase64: async info=>base64(await (await getFile(info)).arrayBuffer())});
  download(new Blob([result.html],{type:'text/html'}),'Tripmate-'+trip.title+(selectedOnly?'-精选':'')+'-回忆册.html');
  if(result.missing) toast(result.missing+' 个附件未嵌入，文件中已标出');
}
function exportCalendar() {
  const clean=value=>String(value||'').replace(/\\/g,'\\\\').replace(/\n/g,'\\n').replace(/,/g,'\\,').replace(/;/g,'\\;');
  const stamp=value=>new Date(value).toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
  const entries=store.list('reminder').filter(r=>!r.done&&r.when).map(r=>`BEGIN:VEVENT\r\nUID:${r.id}@tripmate\r\nDTSTAMP:${stamp(now())}\r\nDTSTART:${stamp(r.when)}\r\nSUMMARY:${clean(r.title)}\r\nBEGIN:VALARM\r\nTRIGGER:PT0S\r\nACTION:DISPLAY\r\nDESCRIPTION:${clean(r.title)}\r\nEND:VALARM\r\nEND:VEVENT`);
  download(new Blob(['BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Tripmate//Travel//ZH\r\n'+entries.join('\r\n')+'\r\nEND:VCALENDAR'],{type:'text/calendar;charset=utf-8'}),'Tripmate-行程提醒.ics');
}
function tripSettings() {
  if(store.state.self.role!=='owner')throw Error('请让行程发起人修改信息');
  const t=store.state.trip.data;
  showForm('编辑这趟旅行',field('title','行程名称','text',t.title,[],true)+planningFields(t)+
    field('style','行程节奏','select',t.style||'relaxed',[['relaxed','慢慢逛'],['active','安排充实一点']]),async f=>{
      const error = planningDateError(Object.fromEntries(f),t);
      if (error) throw Error(error);
      await store.settings(Object.fromEntries(f));
    });
}

const actions = {
  ticketNew:leg=>ticketForm({journeyLeg:leg,date:(leg==='return'?store.state.trip.data.endDate:store.state.trip.data.startDate)||''}),
  ticketEdit:id=>ticketForm(data(id),id), ticketImport,
  mutualPlaces:()=>{placeFilter='mutual';nav('route');},
  agendaDay:day=>{agendaDate=day;render();},
  agendaWarnings:()=>showForm('安排提醒',agendaIssues(store.state.trip.data,store.list('event')).map(i=>`<p class="notice warning">${esc(i.message)}</p>`).join(''),null),
  moveAgendaDay:()=>{const selected=store.list('event').filter(e=>e.date===agendaDate);showForm('移动这一天的 '+selected.length+' 个安排',field('date','移到日期','date',agendaDate,[],true),async f=>{const date=eventTiming({date:f.get('date')}).date;for(const row of selected)await store.edit(row.id,movedEventDate(row,date));agendaDate=date;});},
  placeFilter:value=>{placeFilter=value;render();},
  batchPlaces,
  'vote-want':id=>store.edit(id,{votes:{[store.state.self.id]:'want'}}),
  'vote-maybe':id=>store.edit(id,{votes:{[store.state.self.id]:'maybe'}}),
  'vote-skip':id=>store.edit(id,{votes:{[store.state.self.id]:'skip'}}),
  reservePlace:async id=>{const scheduled=store.list('event').find(e=>e.sourcePlaceId===id);if(scheduled){if(confirm('仅撤回时间安排，地点会保留在待规划列表中。')){await store.remove(scheduled.id);await store.edit(id,{reserve:false});}}else await store.edit(id,{reserve:!data(id).reserve});},
  openTrash:async()=>{nav('trash');await loadTrash();},refreshTrash:loadTrash,
  restoreRecord:async id=>{const row=trashed.find(r=>r.id===id);if(!row)throw Error('回收站内容已变化，请刷新');if(confirm('恢复这条内容？')){await store.restoreRecord(id,row.version);await loadTrash();toast('已恢复');}},
  mobilePreview:()=>location.assign('./mobile/'),
  create:()=>tripForm(false),createLocal:()=>tripForm(true),join:()=>joinForm(),
  openTrip:async id=>{await store.loadTrip(id);nav('home');},
  trips:()=>showForm('我的行程',tripChoices()+button('create','新建云端行程','','button')+button('createLocal','新建本机行程')+button('join','输入邀请码'),null),
  legacy:async key=>{await store.importLegacy(key);nav('list');},
  close:closeDialogs,panel:()=>$('#functionPanel').showModal(),ai:()=>{$('#aiDrawer').hidden=false;renderAI();$('#aiQuestion').focus();},
  closeAI:()=>{$('#aiDrawer').hidden=true;},
  tripSettings,invite,members:showMembers,
  'add-member':()=>showForm('添加同行人',field('name','姓名或昵称','text','',[],true),async f=>{await store.memberAction('POST',{name:f.get('name')});}),
  removeMember:async id=>{if(confirm('移除这位成员并取消其行程访问权限？')){await store.memberAction('DELETE',{},id);showMembers();}},
  roleMember:async id=>{const m=store.state.members.find(m=>m.id===id);await store.memberAction('PATCH',{role:m.role==='viewer'?'editor':'viewer'},id);showMembers();},
  publish:async()=>{closeDialogs();toast('正在上传行程…');await store.publishLocal();toast('已上传为云端行程');render();},
  sync:()=>store.sync(),keepMine:()=>store.resolveConflict(true),useCloud:()=>store.resolveConflict(false),
  retrySync:()=>store.resolveSyncIssue(false),discardSync:()=>store.resolveSyncIssue(true),
  toolBudget,previewSchedule,
  copyInvite:()=>clipboard('一起填写旅行安排：'+location.origin+location.pathname+'?trip='+store.state.trip.code+'\n邀请码 '+store.state.trip.code),
  copyViewInvite:()=>clipboard('查看旅行安排：'+location.origin+location.pathname+'?trip='+store.state.trip.view_code+'\n只读邀请码 '+store.state.trip.view_code),
  rotateInvite:async()=>{if(confirm('更换邀请码后，旧邀请链接将失效，已经加入的成员仍保留访问权限。是否继续？')){await store.refreshInvites();invite();}},
  remove:async id=>{if(confirm('删除这条记录？'))await store.remove(id);},
  'add-category':()=>showForm('新建分类',field('name','分类名称','text','',[],true),async f=>{if(store.list('category').some(c=>c.name===f.get('name')))throw Error('已有同名分类');await store.add('category',{name:f.get('name')});}),
  categoryItem:cat=>editRecord('item','',{category:cat}),
  deleteCategory:async cat=>{
    if(!confirm('删除“'+cat+'”和其中所有物品？'))return;
    for(const row of store.list('item').filter(i=>i.category===cat))await store.remove(row.id);
    for(const row of store.list('category').filter(c=>c.name===cat))await store.remove(row.id);
  },
  templates:()=>showForm('从常用清单选择',Object.entries(categoryTemplates).map(([cat,names])=>field(cat,cat,'checks',[],names.map(n=>[n,n]))).join(''),async f=>{
    for(const [category,name] of f.entries()){
      if(store.list('item').some(i=>i.name===name&&i.category===category))continue;
      if(!store.list('category').some(c=>c.name===category))await store.add('category',{name:category});
      await store.add('item',{name,category,type:'everyone',per:{},status:'todo',assignee:'',note:''});
    }
  },'添加选中物品'),
  checkMissing:missingItems,
  copyAssignments:()=>{
    const lines=store.state.members.map(m=>m.name+'：'+store.list('item').filter(i=>i.type==='shared'?i.assignee===m.id:i.per?.[m.id]!=='skip').map(i=>i.name+'（'+({done:'已准备',skip:'不带',todo:'待准备'})[i.type==='shared'?i.status:i.per?.[m.id]||'todo']+'）').join('、'));
    return clipboard([store.state.trip.data.title,...lines].join('\n'));
  },
  copyLast:()=>{
    const choices=store.trips().filter(t=>t.id!==store.state.trip.id);
    if(!choices.length)throw Error('还没有其他行程的清单');
    showForm('复制其他行程的清单',field('id','选择行程','select',choices[0].id,choices.map(t=>[t.id,t.title])),async f=>{
      const cached=JSON.parse(localStorage.getItem('tripmate.v3.cache.'+f.get('id'))||'null');
      if(!cached)throw Error('请先打开一次那个行程');
      for(const row of cached.records.filter(r=>['category','item'].includes(r.kind))){
        if(row.kind==='category'&&store.list('category').some(c=>c.name===row.data.name))continue;
        await store.add(row.kind,{...row.data,...(row.kind==='item'?{per:{},assignee:'',status:'todo'}:{})});
      }
    },'复制清单');
  },
  duplicate:()=>tripForm(store.isLocal(),store.state.records.filter(r=>['category','item'].includes(r.kind))),
  checkin:async id=>{await store.edit(id,{done:!data(id).done,checkedAt:now()});},
  placeEvent:planPlaceForm,
  favoritePlace:async id=>{const p=data(id);await store.add('favorite',{title:p.name,note:p.address||'',url:'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(p.address||p.name)});toast('已收藏');},
  placeUp:id=>movePlace(id,-1),placeDown:id=>movePlace(id,1),
  travelMode:()=>showForm('出行方式',field('travelMode','选择导航方式','select',store.state.trip.data.travelMode||'walking',[['walking','步行'],['transit','公共交通'],['driving','打车 / 自驾']]),async f=>store.settings(Object.fromEntries(f))),
  budget:()=>showForm('共同预算',field('budget','预算（元）','number',(store.state.trip.data.budgetCents||0)/100),async f=>store.settings({budgetCents:Math.round(Number(f.get('budget'))*100)})),
  exportMoney:()=>{
    const cell=value=>'"'+String(value??'').replace(/"/g,'""').replace(/^[=+@-]/,"'$&")+'"';
    const rows=[['日期','内容','金额（元）','垫付人','分摊成员'],...store.list('expense').map(e=>[e.date,e.title,(e.amountCents/100).toFixed(2),name(e.payBy),e.participants.map(name).join('、')])];
    download(new Blob(['\ufeff'+rows.map(row=>row.map(cell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}),'Tripmate-账本.csv');
  },
  decide:id=>{
    const message=data(id);
    editRecord('event','',{title:message.text.slice(0,100),type:/吃|饭/.test(message.text)?'美食':/住|酒店/.test(message.text)?'住宿':'游玩'});
    const original=formSave;
    formSave=async f=>{await original(f);await store.edit(id,{decision:f.get('title')});};
  },
  locate:()=>{
    if(!navigator.geolocation)throw Error('此浏览器不支持定位');
    navigator.geolocation.getCurrentPosition(p=>{const input=$('#editorFields [name="location"]');if(input)input.value=p.coords.latitude.toFixed(5)+', '+p.coords.longitude.toFixed(5);},()=>toast('定位未获授权，可自行填写地点'),{timeout:12000});
  },
  file:openFile,calendar:exportCalendar,
  notifications:async()=>{if(!('Notification'in window))throw Error('此浏览器不支持网页通知，请导入日历');const result=await Notification.requestPermission();toast(result==='granted'?'网页打开期间会提醒你':'可继续通过日历接收提醒');},
  reminderDone:id=>store.edit(id,{done:!data(id).done}),
  moment:()=>writeMoment(), eventMoment:id=>writeMoment({event:{...data(id),id}}),
  replyMoment:key=>{const moment=allMoments().find(m=>m.key===key); if(!moment) throw Error('这个片段已移除'); writeMoment({moment});},
  memoryDay:day=>{memoryDay=day;render();}, exportChosen:()=>exportMemory(true), exportMemory:()=>exportMemory(),backup:async()=>{
    toast('正在整理完整备份，附件仍保留原加密…');
    const value=await store.exportBackup({readFile:async(info,tripId)=>new Uint8Array(await (await rawFile(info,tripId)).arrayBuffer()),encodeBase64:base64});
    download(new Blob([value],{type:'application/json'}),'Tripmate-完整备份.json');toast('完整备份已生成');
  },
  restore:()=>showForm('从备份恢复为本机行程',`<p class="form-hint">恢复为一个新行程。完整备份会恢复照片和票据；票据仍需原密码。原行程保留。</p>`+field('backup','选择 JSON 备份文件','file','',[],true),async f=>{
    const file=f.get('backup');if(file.size>MAX_BACKUP_BYTES)throw Error('备份文件超过 64MB');
    const warning=await store.restoreBackup(parseBackup(await file.text()),{decodeBase64:unbase64,cacheFile:(id,bytes)=>blobCache(id,new Blob([bytes]))});
    nav('home');if(warning)setTimeout(()=>showForm('记录已恢复，附件需补充',`<p>${esc(warning)}</p>`,null),0);else toast('已恢复完整备份');
  },'恢复备份'),
  weather:async()=>{
    if(store.isLocal()) {
      const place=store.state.trip.data.place;
      const geo=await fetch('https://geocoding-api.open-meteo.com/v1/search?count=1&language=zh&name='+encodeURIComponent(place));
      const point=(await geo.json()).results?.[0];if(!point)throw Error('没有找到目的地，请尝试城市名称');
      const result=await fetch('https://api.open-meteo.com/v1/forecast?latitude='+point.latitude+'&longitude='+point.longitude+'&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=4');
      if(!result.ok)throw Error('天气服务暂不可用');weather={name:point.name,daily:(await result.json()).daily};
    } else weather=await store.request('/weather?place='+encodeURIComponent(store.state.trip.data.place));
    render();
  },
  loadPosts,
  post:()=>{
    if(store.isLocal())throw Error('请先创建或加入云端行程，再发布到共享广场');
    showForm('分享旅行所见',field('title','分享标题','text','',[],true)+field('text','旅行所见','textarea','',[],true)+
      field('route','随帖分享当前路线','checks',[],[['yes','分享地点与地址（不包含私密清单、聊天和票据）']]),async f=>{
        await store.request('/posts','POST',{title:f.get('title'),text:f.get('text'),place:store.state.trip.data.place,tripId:f.get('route')?store.state.trip.id:undefined});
        await loadPosts();
      },'发布分享');
  },
  like:async id=>{await store.request('/posts/'+id+'/like','POST',{});await loadPosts();},
  savePost:async id=>{const p=posts.find(p=>p.id===id);await store.add('favorite',{title:p.data.title,note:p.data.text,url:''});toast('已收藏');},
  copyRoute:async id=>{const p=posts.find(p=>p.id===id);for(const point of p.data.route)await store.add('place',{...point,order:store.list('place').length});nav('route');},
  deletePost:async id=>{if(confirm('删除自己发布的分享？')){await store.request('/posts/'+id,'DELETE');await loadPosts();}},
  report:id=>showForm('举报内容',field('reason','举报理由','textarea','',[],true),async f=>{await store.request('/posts/'+id+'/report','POST',{reason:f.get('reason')});toast('举报已记录');},'提交举报'),
  importPlace:async index=>{const p=parseResult.places[Number(index)];await store.add('place',{name:p.name,address:p.address||'',category:p.category||'景点',note:p.reason||'',order:store.list('place').length});toast('已加入路线');}
};
async function movePlace(id,direction) {
  const rows=store.list('place').sort((a,b)=>(a.order||0)-(b.order||0));
  const index=rows.findIndex(r=>r.id===id),other=index+direction;
  if(other<0||other>=rows.length)return;
  [rows[index],rows[other]]=[rows[other],rows[index]];
  for(let i=0;i<rows.length;i++)await store.edit(rows[i].id,{order:i});
}
document.addEventListener('click',async event=>{
  const target=event.target.closest('[data-act], [data-question], [data-filter]');
  if(!target)return;
  try {
    if(target.dataset.question){await askAI(target.dataset.question);return;}
    if(target.dataset.filter){filter=target.dataset.filter;render();return;}
    const action=target.dataset.act,id=target.dataset.id;
    if(action.startsWith('go-')){nav(action.slice(3));if(action==='go-square')await loadPosts();if(action==='go-trash')await loadTrash();return;}
    if(action.startsWith('add-')&&action!=='add-member'&&action!=='add-category'){editRecord(action.slice(4));return;}
    if(action.startsWith('edit-')){editRecord(action.slice(5),id);return;}
    target.disabled=true;
    await actions[action]?.(id);
  }catch(error){toast(error.message);}
  finally{target.disabled=false;}
});
document.addEventListener('change',async event=>{
  const target=event.target;
  try{
    if (target.dataset.pickMoment) { if(target.checked) chosenMoments.add(target.dataset.pickMoment); else chosenMoments.delete(target.dataset.pickMoment); render(); return; }
    if(target.id==='filterMember'){filterMember=target.value;render();}
    if(target.dataset.owner)await store.edit(target.dataset.owner,{assignee:target.value});
    if(target.dataset.status){
      let value=target.value;
      if(value==='custom'){value=prompt('写下你的安排，例如“用阿禾的”');if(!value?.trim()){render();return;}value=value.trim().slice(0,100);}
      if (value === 'done' && data(target.dataset.status).type === 'shared' && !data(target.dataset.status).assignee) throw Error('请先选好由谁携带');
      await store.edit(target.dataset.status,target.dataset.member?{per:{[target.dataset.member]:value}}:{status:value});
    }
  }catch(error){toast(error.message);render();}
});
document.addEventListener('submit',async event=>{
  if(!['chatForm','parseForm'].includes(event.target.id))return;
  event.preventDefault();const form=event.target,f=new FormData(form),submit=form.querySelector('button');submit.disabled=true;
  try{
    if(form.id==='chatForm'){
      const text=f.get('text').trim();if(!text)return;
      await store.add('message',{text,memberId:store.state.self.id,at:now()});render();
    }else{
      const image=await screenshotData(f.get('image'));
      if(!f.get('text').trim()&&!image)throw Error('请粘贴攻略正文或上传截图');
      const result=await aiRequest('来源链接（仅作标注）：'+f.get('url')+'\n攻略正文：'+f.get('text'),'parse',image);
      try{parseResult=JSON.parse(result.answer.replace(/^\x60\x60\x60(?:json)?\s*|\x60\x60\x60$/g,''));}
      catch{throw Error('解析结果格式异常，请重试');}
      if(!Array.isArray(parseResult.places))throw Error('解析结果中没有地点列表，请补充正文');
      render();
    }
  }catch(error){toast(error.message);}
  finally{submit.disabled=false;}
});
$('#functionGrid').innerHTML=features.map(([page,label,icon])=>`<button data-act="${page==='ai'?'ai':'go-'+page}"><span>${icon}</span>${label}</button>`).join('');
window.addEventListener('hashchange',()=>{render();window.scrollTo(0,0);if(route()==='square'&&store.identity())loadPosts().catch(e=>toast(e.message));});
store.onChange(()=>{
  setConnection();
  if(document.activeElement?.matches('#app input,#app textarea,#app select'))return;
  render();
});
setInterval(()=>{
  if(store.state&&!store.isLocal()&&document.visibilityState==='visible')store.sync().catch(e=>{if(!queueView){toast(e.message);queueView=true;}});
},4000);
window.addEventListener('online',()=>store.sync().catch(e=>toast(e.message)));
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')store.sync().catch(e=>toast(e.message));});
const notified=new Set();
setInterval(()=>{
  if(!store.state)return;
  for(const reminder of store.list('reminder')){
    if(reminder.done||notified.has(reminder.id)||!reminder.when)continue;
    const delay=Date.now()-new Date(reminder.when).getTime();
    if(delay>=0&&delay<60000){
      notified.add(reminder.id);toast('提醒：'+reminder.title);
      if('Notification'in window&&Notification.permission==='granted')new Notification('Tripmate 行程提醒',{body:reminder.title});
    }
  }
},15000);
async function start() {
  store.request('/health').then(result=>{capabilities=result;}).catch(()=>{});
  const code = new URLSearchParams(location.search).get('trip') ||
    (location.hash.startsWith('#join?') && new URLSearchParams(location.hash.slice(6)).get('trip'));
  if(code){welcome();joinForm(code);return;}
  const last=localStorage.getItem('tripmate.v3.last');
  if(last){try{await store.loadTrip(last);}catch(error){toast(error.message);}}
  render();
  if('serviceWorker'in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
}
start().catch(error=>{welcome();toast(error.message);});


