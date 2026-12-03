<template>
  <view class="card cover">
    <text class="title">{{ trip.title }}</text><text class="muted">{{ details }}</text>
    <button v-if="writable()" class="primary" @click="source = {}">记一刻</button>
  </view>
  <view v-if="moments.length">
    <picker :range="dateLabels" @change="day = dates[$event.detail.value]">
      <view class="picker">查看日期 · {{ day || '全部日期' }}</view>
    </picker>
    <view v-for="group in visibleDays" :key="group.label">
      <text class="day-label">{{ group.label }}</text>
      <view v-for="moment in group.moments" :key="moment.key" class="card">
        <view class="row between"><text class="subtitle">{{ moment.title }}</text>
          <button class="small-button" :class="{primary:selected.includes(moment.key)}" @click="toggle(moment.key)">{{ selected.includes(moment.key) ? '已选入册' : '选入册' }}</button></view>
        <text v-if="moment.place && moment.place !== moment.title" class="muted">{{ moment.place }}</text>
        <view v-for="voice in moment.voices" :key="voice.id" class="voice">
          <text class="byline">{{ credit(voice, model.state.members) }}</text>
          <text v-if="voice.mood" class="muted">{{ voice.mood }}</text><view class="body-text">{{ voice.text }}</view>
          <button class="small-button" v-if="voice.file" @click="$emit('open-file',voice.file)">查看附件</button>
        </view>
        <button v-if="writable()" @click="source = { moment }">补上我的视角</button>
      </view>
    </view>
    <view class="card"><text class="subtitle">带走这些回忆</text>
      <text class="muted">精选册只收录勾选片段里的署名、文字、地点和照片。</text>
      <button class="primary wide" :disabled="!chosen.length || exporting" @click="exportBook(true)">导出精选（{{ chosen.length }}）</button></view>
  </view>
  <view v-else class="card">这趟旅行的第一页还空着。从这里或当天安排旁的“记下这一站”开始。</view>
  <view class="card"><text class="subtitle">行程回顾</text><text class="muted">{{ visited.length }} 处打卡 · 共同花费 {{ spent }}</text>
    <view v-for="event in visited" :key="event.id" class="item">{{ event.date }} · {{ event.title }} {{ event.place }}</view>
    <button :disabled="exporting" @click="exportBook(false)">导出完整回忆册</button></view>
  <MomentEditor v-if="source" :source="source" @close="source = null" />
</template>
<script setup>
import { computed, ref } from 'vue';
import { model, rows, writable, notify } from '../api.js';
import { getFile, exportText } from '../files.js';
import { datedMoments, credit, memoryDocument } from '../../../memories.js';
import MomentEditor from './MomentEditor.vue';
defineEmits(['open-file']);
const source = ref(null), selected = ref([]), day = ref(''), exporting = ref(false);
const trip = computed(()=>model.state.trip.data);
const details = computed(()=>[trip.value.place,trip.value.startDate,trip.value.endDate].filter(Boolean).join(' · '));
const moments = computed(()=>datedMoments([...rows('note'),...rows('diary')]));
const dates = computed(()=>['',...new Set(moments.value.map(m=>m.date || '未标日期'))]);
const dateLabels = computed(()=>dates.value.map(d=>d || '全部日期'));
const visibleDays = computed(()=>dates.value.slice(1).filter(d=>!dates.value.includes(day.value) || !day.value || d===day.value)
  .map(label=>({label,moments:moments.value.filter(m=>(m.date || '未标日期')===label)})));
const chosen = computed(()=>moments.value.filter(m=>selected.value.includes(m.key)));
const visited = computed(()=>rows('event').filter(e=>e.done));
const spent = computed(()=>'¥'+(rows('expense').reduce((s,e)=>s+e.amountCents,0)/100).toFixed(2));
function toggle(key) {
  selected.value = selected.value.includes(key) ? selected.value.filter(k=>k!==key) : [...selected.value,key];
}
async function exportBook(selectOnly) {
  if (exporting.value || selectOnly && !chosen.value.length) return;
  exporting.value = true;
  try {
    const result = await memoryDocument({ title:trip.value.title, moments:selectOnly?chosen.value:moments.value, members:model.state.members,
      overview:selectOnly?undefined:{details:[details.value,model.state.members.map(m=>m.name).join('、')].filter(Boolean).join(' · '),totals:'共同花费 '+spent.value,visited:visited.value},
      imageBase64:async file=>{ const b=await getFile(file); return uni.arrayBufferToBase64(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)); }});
    await exportText(result.html, selectOnly?'Tripmate-精选回忆册.html':'Tripmate-回忆册.html','text/html');
    if(result.missing) notify(result.missing+' 个附件未嵌入，文件中已标出');
  } catch(e) { notify(e.message || '回忆册未能导出'); }
  finally { exporting.value=false; }
}
</script>
<style scoped>
.cover {background:linear-gradient(115deg,#e6f2e7,#f8f1e1);border-left:4px solid #748d65}
.day-label,.byline {display:block;font-weight:650;color:#395e4c}.day-label {margin:18px 0 10px}
.voice {border-left:3px solid #a4c4ac;padding-left:13px;margin:16px 0}.voice .body-text {white-space:pre-wrap;overflow-wrap:anywhere}
</style>
