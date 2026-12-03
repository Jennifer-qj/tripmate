export const collections = ['category', 'item', 'event', 'place', 'expense', 'message', 'note', 'diary', 'reminder', 'vault', 'favorite'];
export const categoryTemplates = {
  '证件类': ['身份证', '驾照', '银行卡', '学生证', '现金'],
  '电子类': ['充电宝', '充电器', '数据线', '耳机', '相机'],
  '洗漱类': ['牙刷', '牙膏', '洗发水', '沐浴露', '洗面奶', '一次性毛巾'],
  '护肤化妆类': ['卸妆', '防晒', '面膜', '护肤品', '化妆品'],
  '衣物类': ['换洗衣物', '睡衣', '内衣/袜子', '外套', '拖鞋'],
  '药品类': ['个人常用药', '创可贴'],
  '其他类': ['纸巾/湿巾', '折叠衣架', '雨伞', '水杯', '收纳袋']
};
export function uid() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
}
export function validTripDates(start, end) {
  return !start || !end || start <= end;
}
export function tripPeriod(start, end) {
  if (start && end) return start === end ? start : start + ' 至 ' + end;
  if (start) return start + ' 出发';
  if (end) return end + ' 返程';
  return '日期待定';
}
export const sharedNames = new Set(['充电宝', '充电器', '数据线', '相机', '牙膏', '洗发水', '沐浴露', '纸巾/湿巾', '折叠衣架']);

export function initialRecords(memberId, makeId = uid) {
  return Object.entries(categoryTemplates).flatMap(([category, names], order) => [
    { id: makeId(), kind: 'category', data: { name: category, order } },
    ...names.map((name, index) => ({
      id: makeId(), kind: 'item', data: {
        name, category, type: sharedNames.has(name) ? 'shared' : 'everyone',
        per: { [memberId]: 'todo' }, assignee: '', status: 'todo', note: '', order: index
      }
    }))
  ]);
}

// Allocate the remainder in cents deterministically so paid and owed totals agree.
export function settlement(members, expenses) {
  const balances = Object.fromEntries(members.map(m => [m.id, 0]));
  for (const expense of expenses) {
    if (!Object.hasOwn(balances, expense.payBy)) continue;
    const participants = [...new Set(expense.participants || members.map(m => m.id))]
      .filter(id => Object.hasOwn(balances, id));
    if (!participants.length || !Number.isSafeInteger(expense.amountCents) || expense.amountCents < 0) continue;
    balances[expense.payBy] += expense.amountCents;
    participants.forEach((id, index) => {
      balances[id] -= Math.floor(expense.amountCents / participants.length) + (index < expense.amountCents % participants.length ? 1 : 0);
    });
  }
  const creditors = Object.entries(balances).filter(([, n]) => n > 0).map(([id, amount]) => ({ id, amount }));
  const debtors = Object.entries(balances).filter(([, n]) => n < 0).map(([id, amount]) => ({ id, amount: -amount }));
  const transfers = [];
  for (const debtor of debtors) {
    for (const creditor of creditors) {
      const amount = Math.min(debtor.amount, creditor.amount);
      if (amount) transfers.push({ from: debtor.id, to: creditor.id, amount });
      debtor.amount -= amount;
      creditor.amount -= amount;
    }
  }
  return { balances, transfers };
}

export function mergePatch(value, patch) {
  const result = { ...value };
  for (const [key, next] of Object.entries(patch)) {
    if (next === null) delete result[key];
    else result[key] = next && typeof next === 'object' && !Array.isArray(next)
      ? mergePatch(result[key] || {}, next) : next;
  }
  return result;
}

// Generate a merge patch that also removes fields no longer present in the source.
export function replacementPatch(before, after) {
  const result = {};
  for (const key of Object.keys(before)) if (!Object.hasOwn(after, key)) result[key] = null;
  for (const [key, value] of Object.entries(after)) {
    result[key] = value && typeof value === 'object' && !Array.isArray(value)
      ? replacementPatch(before[key] && typeof before[key] === 'object' ? before[key] : {}, value)
      : value;
  }
  return result;
}

export function packingSuggestions(trip, records, weather) {
  const existing = new Set(records.filter(r => r.kind === 'item').map(r => r.data.name));
  const recommendations = ['身份证', '充电器', '个人常用药'];
  if (trip.endDate > trip.startDate) recommendations.push('换洗衣物');
  if (weather?.daily?.precipitation_probability_max?.some(n => n >= 50)) recommendations.push('雨伞');
  return recommendations.filter(name => !existing.has(name));
}

// A predictable draft from the user's ordered places. Travel times are not inferred.
export function scheduleDraft(trip, records) {
  const places = records.filter(r => r.kind === 'place').map(r => r.data).sort((a,b) => (a.order || 0) - (b.order || 0));
  if (!trip.startDate || !places.length) return [];
  const start = new Date(trip.startDate + 'T12:00:00Z');
  if (Number.isNaN(start.getTime())) return [];
  const end = new Date((trip.endDate || trip.startDate) + 'T12:00:00Z');
  const days = Math.max(1, Math.min(30, Math.round((end - start) / 86400000) + 1));
  const perDay = trip.style === 'active' ? 5 : 3;
  return places.slice(0, days * perDay).map((place, index) => {
    const day = new Date(start.getTime() + Math.floor(index / perDay) * 86400000);
    return {
      title: place.name, place: place.address || place.name,
      date: day.toISOString().slice(0,10), time: String(9 + (index % perDay) * 2).padStart(2,'0') + ':00',
      type: ({'美食':'美食','住宿':'住宿','交通':'交通'})[place.category] || '游玩',
      note: '按地点顺序生成的草案，请确认营业时间与交通耗时。', done: false
    };
  });
}
