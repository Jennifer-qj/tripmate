import { validDate } from './planner.js';

export function localDay(date = new Date()) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}

export function datedMoments(stories) {
  const byKey = new Map();
  for (const story of stories) {
    const key = story.momentKey || story.id;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(story);
  }
  const moments = [];
  for (const [key, voices] of byKey) {
    voices.sort((a,b) => String(a.at || '').localeCompare(String(b.at || '')) || a.id.localeCompare(b.id));
    const first = voices[0];
    const legacyDate = String(first.at || '').slice(0, 10);
    const date = validDate(first.memoryDate) ? first.memoryDate : validDate(legacyDate) ? legacyDate : '';
    moments.push({
      key, date, title: first.sceneTitle || first.title || first.location || '路上的一刻',
      place: first.location || '', eventId: first.memoryEventId || '', voices
    });
  }
  return moments.sort((a,b) => (a.date || '9999').localeCompare(b.date || '9999') ||
    String(a.voices[0].at || '').localeCompare(String(b.voices[0].at || '')) || a.key.localeCompare(b.key));
}

// Each contribution is a separate note; the shared key identifies the scene across devices.
export function momentContext({ moments, event, moment, day = localDay(), key }) {
  const existing = moment || (event && moments.find(m => m.eventId === event.id));
  if (existing) return { momentKey: existing.key, memoryDate: existing.date, sceneTitle: existing.title, location: existing.place, memoryEventId: existing.eventId };
  return { momentKey: event?.id || key, memoryDate: validDate(event?.date) ? event.date : day,
    sceneTitle: event?.title || '', location: event?.place || '', memoryEventId: event?.id || '' };
}

export function momentDraftKey(tripId, memberId, source) {
  return ['tripmate.momentDraft', tripId, memberId, source.moment?.key || source.event?.id || 'new'].join('.');
}

export function momentNote(context, { text, file, date, location, member, at }) {
  const body = String(text || '').trim();
  if (!body && !file) throw Error('写一句话或选一张照片，就可以保存。');
  if (body.length > 10000) throw Error('每段文字最多 10000 字。');
  if (date && !validDate(date)) throw Error('请选择有效的记录日期。');
  return { ...context, memoryDate: date || '', location: String(location || '').trim(),
    text: body, file: file || null, memberId: member.id, recordedBy: member.name, at };
}

// Legacy notes may be referenced by their old record ID. Snapshot the grouping key on migration.
export function remapMemory(kind, oldId, data, recordMap) {
  if (kind !== 'note' && kind !== 'diary') return;
  data.momentKey ||= oldId;
  if (data.memoryEventId) data.memoryEventId = recordMap[data.memoryEventId]?.id || '';
}

export const credit = (voice, members) => members.find(m => m.id === voice.memberId)?.name || voice.recordedBy || '未署名';
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const imageTypes = new Set(['image/jpeg','image/png','image/webp','image/gif','image/avif']);

// Callers provide only the selected scenes. Financial and check-in details are opt-in for the full edition.
export async function memoryDocument({ title, moments, members, imageBase64, overview }) {
  const content = ['<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + escape(title) + ' · 旅行回忆册</title>',
    '<style>body{max-width:42rem;margin:3rem auto;padding:0 1.25rem;color:#203d34;font:1rem/1.8 system-ui,sans-serif}h1,h2,h3{line-height:1.35}h2{margin-top:2.5rem;border-bottom:1px solid #b4cbbb;padding-bottom:.5rem}article{border-left:3px solid #bfd7c6;padding:0 1rem;margin:1rem 0}p{white-space:pre-wrap;overflow-wrap:anywhere}img{display:block;max-width:100%;max-height:38rem;margin:.75rem 0}small{color:#465e52}@media print{body{margin:0}h2,h3{break-after:avoid}img{max-height:17cm;break-inside:avoid}}</style></head><body><h1>' + escape(title) + '</h1>'];
  if (overview) {
    content.push('<p>' + escape(overview.details) + '</p><p>' + escape(overview.totals) + '</p>');
    for (const event of overview.visited) content.push('<p>' + escape([event.date,event.title,event.place].filter(Boolean).join(' · ')) + '</p>');
  }
  let lastDay = null, missing = 0;
  for (const moment of moments) {
    if (moment.date !== lastDay) content.push('<h2>' + escape(moment.date || '未标日期') + '</h2>');
    lastDay = moment.date;
    content.push('<section><h3>' + escape(moment.title) + '</h3>');
    if (moment.place && moment.place !== moment.title) content.push('<small>' + escape(moment.place) + '</small>');
    for (const voice of moment.voices) {
      content.push('<article><strong>' + escape(credit(voice, members)) + '</strong>');
      if (voice.title && voice.title !== moment.title) content.push('<p>' + escape(voice.title) + '</p>');
      if (voice.mood) content.push('<small> · ' + escape(voice.mood) + '</small>');
      if (voice.text) content.push('<p>' + escape(voice.text) + '</p>');
      if (voice.file && !voice.file.encrypted) {
        try {
          if (!imageTypes.has(voice.file.mime)) throw Error();
          const bytes = await imageBase64(voice.file);
          if (!bytes || !/^[A-Za-z0-9+/]+=*$/.test(bytes)) throw Error();
          content.push('<img alt="旅行照片" src="data:' + voice.file.mime + ';base64,' + bytes + '">');
        } catch { missing++; content.push('<p>这张附件未嵌入。</p>'); }
      }
      content.push('</article>');
    }
    content.push('</section>');
  }
  return { html: content.join('') + '</body></html>', missing };
}
