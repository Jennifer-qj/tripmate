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
export const uid = () => crypto.randomUUID();
export const sharedNames = new Set(['充电宝', '充电器', '数据线', '相机', '牙膏', '洗发水', '沐浴露', '纸巾/湿巾', '折叠衣架']);

export function initialRecords(memberId) {
  return Object.entries(categoryTemplates).flatMap(([category, names], order) => [
    { id: uid(), kind: 'category', data: { name: category, order } },
    ...names.map((name, index) => ({
      id: uid(), kind: 'item', data: {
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
