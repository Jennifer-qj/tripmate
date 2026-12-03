<template>
  <RecordEditor :open="true" :title="source.moment ? '补上我的视角' : '记一刻'"
    :fields="fields" :initial="initial" attachment="photo" :hint="hint" :on-draft="keepDraft"
    :on-save="save" @close="$emit('close')" />
</template>

<script setup>
import { ref } from 'vue';
import { model, rows, add, newId, writable } from '../api.js';
import { upload } from '../files.js';
import { datedMoments, momentContext, momentNote, momentDraftKey } from '../../../memories.js';
import RecordEditor from './RecordEditor.vue';

const props = defineProps({ source: { type: Object, required: true } });
defineEmits(['close']);
const tripId = model.state.trip.id, member = { ...model.state.self };
const attached = Boolean(props.source.moment || props.source.event);
const context = momentContext({moments: datedMoments([...rows('note'),...rows('diary')]), ...props.source});
const key = momentDraftKey(tripId, member.id, props.source);
let draft = {};
try { draft = uni.getStorageSync(key) || {}; } catch {}
const hint = ref(draft.text ? '已恢复本机文字草稿，照片需重新选择。' : '');
const fields = [{key:'text',label:'想记住什么？',type:'textarea'}];
if (!attached) fields.push({key:'date',label:'哪一天',type:'date',required:true},{key:'place',label:'在哪里（选填）',type:'text'});
const caption = attached ? [context.memoryDate,context.sceneTitle,context.location].filter(Boolean).join(' · ') : '';
if (caption) hint.value = [caption,hint.value].filter(Boolean).join(' / ');
const initial = {text:draft.text || '', date:draft.date || context.memoryDate, place:draft.place || context.location};
function keepDraft(form) {
  try {
    uni.setStorageSync(key, {text:form.text || '',date:form.date || '',place:form.place || ''});
    hint.value = [caption,'文字草稿已存在本机。'].filter(Boolean).join(' / ');
  } catch { hint.value = '此设备未能保存草稿，请先保存记录。'; }
}
function ensureTrip() {
  if (model.state?.trip.id !== tripId || model.state.self.id !== member.id || !writable()) throw Error('行程或身份已切换，请重新打开');
}
async function save(form, photo) {
  ensureTrip();
  const id = await newId();
  const data = momentNote({...context,momentKey:context.momentKey || id},{
    text:form.text, file:photo, date:attached ? context.memoryDate : form.date,
    location:attached ? context.location : form.place, member, at:new Date().toISOString()
  });
  if (photo) data.file = await upload(photo);
  ensureTrip(); await add('note', data, id);
  try { uni.removeStorageSync(key); } catch {}
}
</script>
