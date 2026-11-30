const STORAGE_PREFIX='tripmate-space-';const params=new URLSearchParams(location.search);const code=params.get('code')||'TRIP';let spaceCode=code.toUpperCase();let members=['我'];let activeFilter='all';const categories=[['证件类',['身份证','驾照','银行卡','学生证','现金']],['电子类',['充电宝','充电器','数据线','耳机']],['洗漱类',['牙刷','牙膏','洗发水','沐浴露','洗面奶','一次性毛巾']],['护肤化妆类',['卸妆','防晒','面膜','护肤品','化妆品']],['衣物类',['换洗衣物','睡衣','内衣/袜子','外套','拖鞋']],['药品类',['感冒药','肠胃药','晕车药','创可贴']],['其他类',['纸巾/湿巾','折叠衣架','雨伞','水杯','收纳袋']]];const defaultItems=categories.flatMap(([category,names])=>names.map(name=>({name,category,statuses:{我:'待填写'},note:''})));let saved=null;try{saved=JSON.parse(localStorage.getItem(STORAGE_PREFIX+spaceCode)||'null')}catch(e){}let items=Array.isArray(saved?.items)?saved.items:defaultItems;if(saved?.members?.length)members=saved.members;const tripFields = ['tripTitle', 'tripDate', 'tripPlace'];
function persist() {
  const trip = Object.fromEntries(tripFields.map(id => [id, document.getElementById(id).value]));
  try {
    localStorage.setItem(STORAGE_PREFIX + spaceCode, JSON.stringify({ members, items, trip }));
  } catch {
    alert('当前浏览器无法保存改动。请先复制分工留作备份。');
  }
}
function assignmentLines() {
  const lines = members.map(member => {
    const packed = items.filter(item => item.statuses[member] === '我带').map(item => item.name);
    return member + '：' + (packed.join('、') || '还没认领物品');
  });
  const pending = items.filter(item => members.some(member =>
    ['待填写', '待决定'].includes(item.statuses[member] || '待填写')
  ));
  if (pending.length) lines.push('待确认：' + pending.map(item => item.name).join('、'));
  return lines;
}
function renderAssignments() {
  document.getElementById('memberCount').textContent = members.length + ' 位成员';
  document.getElementById('assignments').replaceChildren(...assignmentLines().map(line => {
    const p = document.createElement('p');
    p.textContent = line;
    return p;
  }));
}
async function copyAssignments() {
  const heading = tripFields.map(id => document.getElementById(id).value)
    .filter(value => value && value !== '目的地' && value !== '出发日期').join(' · ');
  const summary = [heading, ...assignmentLines()].join('\n');
  try {
    await navigator.clipboard.writeText(summary);
    showToast('已复制分工，可以发到群里');
  } catch {
    prompt('请复制这份分工', summary);
  }
}
const list=document.getElementById('packingList'),modal=document.getElementById('modalBackdrop'),toast=document.getElementById('toast');
function esc(s){return String(s||'').replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]))}function avatar(n){return n==='我'?'我':n[0]}
function renderMembers(){const strip=document.getElementById('memberStrip');strip.innerHTML=members.map((m,i)=>`<button class="member-chip ${i===0?'active':''}" data-member="${esc(m)}"><span class="member-avatar ${i%2?'mint':'coral'}">${avatar(m)}</span><span>${esc(m)}</span></button>`).join('')+'<button class="member-chip add-member-chip" id="addMemberBtn">＋ 添加成员</button>';document.getElementById('addMemberBtn').onclick=addMember;strip.querySelectorAll('[data-member]').forEach(b=>b.onclick=()=>{strip.querySelectorAll('[data-member]').forEach(x=>x.classList.toggle('active',x===b));});const people=document.getElementById('peopleList');people.innerHTML=members.map((m,i)=>`<div class="person-row"><span class="person-avatar ${i%2?'mint':'coral'}">${avatar(m)}</span><div><strong>${esc(m)}</strong><small>${i===0?'清单发起人':'行程成员'}</small></div><span class="person-state online"></span></div>`).join('')}
function addMember(){const n=prompt('输入同行人的名字');if(!n||!n.trim())return;const name=n.trim();if(members.includes(name)){showToast('这个名字已经添加过了');return}members.push(name);items.forEach(i=>i.statuses[name]='待填写');persist();render();showToast(`${name} 已加入，并新增一列`)}
function statusButton(item,member){const s=item.statuses[member]||'待填写';const cls=s==='我带'?'yes':s==='不用带'?'no':s==='用你的'?'use':s==='其他'?'other':'maybe';return `<button class="share-status ${cls}" data-name="${esc(item.name)}" data-member="${esc(member)}">${esc(s)}</button>`}
function render(){renderMembers();list.style.setProperty("--member-count",members.length);const filtered=items.filter(i=>activeFilter==='all'||(activeFilter==='待填写'&&Object.values(i.statuses).some(s=>s==='待填写'))||(activeFilter==='我会带'&&Object.values(i.statuses).some(s=>s==='我带'))||(activeFilter==='你会带'&&Object.values(i.statuses).some(s=>s==='用你的'))||(activeFilter==='待讨论'&&Object.values(i.statuses).some(s=>s==='其他')));const groups=Object.create(null);filtered.forEach(i=>(groups[i.category]??=[]).push(i));list.innerHTML='<div class="table-head"><span>物品</span>'+members.map(m=>`<span class="person-head">${esc(m)}</span>`).join('')+'<span>备注</span><span></span></div>'+Object.entries(groups).map(([cat,arr])=>`<div class="list-group-label category-head"><span class="group-dot"></span><strong>${esc(cat)}</strong><button class="delete-category" data-category="${esc(cat)}">×</button></div>${arr.map(i=>`<div class="share-row"><div class="item-main"><div class="item-name">${esc(i.name)}</div><div class="item-meta"><span class="tag">${cat==='共同物品'?'共同':'个人'}</span></div></div>${members.map(m=>statusButton(i,m)).join('')}<input class="row-note" data-note="${esc(i.name)}" value="${esc(i.note)}" placeholder="备注"/><button class="delete-item" data-name="${esc(i.name)}">×</button></div>`).join('')}<button class="add-row" data-category="${esc(cat)}">＋ 物品</button>`).join('');list.querySelectorAll('.share-status').forEach(b=>b.onclick=()=>cycle(b.dataset.name,b.dataset.member));list.querySelectorAll('.delete-item').forEach(b=>b.onclick=()=>removeItem(b.dataset.name));list.querySelectorAll('.add-row').forEach(b=>b.onclick=()=>open(b.dataset.category));list.querySelectorAll('.delete-category').forEach(b=>b.onclick=()=>removeCategory(b.dataset.category));list.querySelectorAll('[data-note]').forEach(i=>i.onchange=()=>{const x=items.find(a=>a.name===i.dataset.note);if(x){x.note=i.value;persist()}});updateProgress();renderAssignments()}
function cycle(name,member){const i=items.find(x=>x.name===name),vals=['待填写','我带','不用带','用你的','其他'];i.statuses[member]=vals[(vals.indexOf(i.statuses[member])+1)%vals.length];persist();render();showToast('已更新共享状态')}
function removeItem(name){const idx=items.findIndex(i=>i.name===name);if(idx>-1){items.splice(idx,1);persist();render();showToast('已删除物品')}}function removeCategory(cat){if(confirm(`删除“${cat}”及其中的物品？`)){for(let i=items.length-1;i>=0;i--)if(items[i].category===cat)items.splice(i,1);persist();render()}}
function updateProgress(){const total=items.length,done=items.filter(i=>Object.values(i.statuses).every(s=>s!=='待填写')).length,p=total?Math.round(done/total*100):0;document.getElementById('progressPercent').textContent=p+'%';document.getElementById('progressBar').style.width=p+'%';document.getElementById('doneCount').textContent=done;document.getElementById('todoCount').textContent=total-done;document.querySelector('.stamp-number').innerHTML=p+'<span>%</span>';document.querySelector('.stamp-line i').style.width=p+'%';document.querySelector('.hero-stamp small').textContent=`还有 ${total-done} 项待填写`}
function showToast(t){toast.textContent=t;toast.classList.add('show');clearTimeout(window.tt);window.tt=setTimeout(()=>toast.classList.remove('show'),2200)}function open(category){const select=document.getElementById("itemCategory");select.innerHTML=[...new Set(items.map(i=>i.category))].map(c=>`<option>${esc(c)}</option>`).join("");modal.hidden=false;if(category)select.value=category;document.getElementById("itemName").focus()}function close(){modal.hidden=true;document.getElementById('itemForm').reset()}
document.getElementById('addItemBtn').onclick=()=>open();document.getElementById('quickAddBtn').onclick=()=>open();document.getElementById('addCategoryBtn').onclick=()=>{const c=prompt('输入新分类名称');if(c&&c.trim()){const name=c.trim();if(items.some(i=>i.category===name)){showToast('这个分类已经存在');return}items.push({name:'新物品',category:name,statuses:Object.fromEntries(members.map(m=>[m,'待填写'])),note:''});persist();render();showToast('已新建分类')}};document.getElementById('modalClose').onclick=close;modal.onclick=e=>{if(e.target===modal)close()};document.getElementById('itemForm').onsubmit=e=>{e.preventDefault();const d=new FormData(e.target),name=d.get('name').trim();if(!name)return;items.push({name,category:d.get('category'),statuses:Object.fromEntries(members.map(m=>[m,d.get('mode')||'待填写'])),note:d.get('owner')||''});close();persist();render();showToast('已加入共享清单')};document.getElementById('shareBtn').onclick=copyAssignments;document.getElementById('inviteBtn').onclick=addMember;document.querySelectorAll('.filter-tab').forEach(t=>t.onclick=()=>{activeFilter=t.dataset.filter;document.querySelectorAll('.filter-tab').forEach(x=>x.classList.toggle('active',x===t));render()});for (const id of tripFields) {
  const field = document.getElementById(id);
  if (typeof saved?.trip?.[id] === 'string') field.value = saved.trip[id];
  field.oninput = persist;
}
document.getElementById('itemTemplate').onchange = event => {
  if (event.target.value) document.getElementById('itemName').value = event.target.value;
};
render();




