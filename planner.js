const dayMillis = 86400000;
export const validDate = (value) =>
  typeof value === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(value + "T00:00:00Z")) &&
  new Date(value + "T00:00:00Z").toISOString().slice(0, 10) === value;

export const planningModes = [
  { value: "flexible", label: "先攒想法", hint: "先约人，把想去的地方放在一起挑。" },
  { value: "detailed", label: "按天细排", hint: "从每日安排开始，排好每一站。" },
];

export function planningMode(trip = {}) {
  return planningModes.some(mode => mode.value === trip.planningMode) ? trip.planningMode : (trip.startDate || trip.endDate ? "detailed" : "flexible");
}

export function planningDateError(trip, previous = {}) {
  const { startDate = "", endDate = "" } = trip;
  if (!planningModes.some((mode) => mode.value === trip.planningMode)) return "请选择规划方式";
  if (startDate && !validDate(startDate) || endDate && !validDate(endDate)) return "请选择有效日期";
  if (startDate && endDate && startDate > endDate) return "返程日期不能早于出发日期";
  if (Boolean(startDate) !== Boolean(endDate) &&
      (startDate !== (previous.startDate || "") || endDate !== (previous.endDate || ""))) {
    return "请同时选择出发日和返程日，也可以两项都留空";
  }
  return "";
}

export function bothWant(place, members) {
  return members.filter((member) => place.votes?.[member.id] === "want").length >= 2;
}

// Only official map hosts are accepted as a shared pin. No third-party URL is fetched.
export function amapPin(value) {
  if (!value?.trim()) return "";
  const candidate = value.trim().match(/https:\/\/[a-z\d.-]+\/[^\s<>"'，。；）】]*/i)?.[0];
  if (!candidate || !/^https:\/\/(?:(?:surl|uri|www|m|ditu)\.)?amap\.com\//i.test(candidate))
    throw Error("请粘贴高德地图的地点分享链接，或留空按名称搜索");
  return candidate;
}

export function amapLink(place, city = "", travelMode = "walking") {
  if (place.mapURL) {
    try { return amapPin(place.mapURL); } catch { /* Older imported links may be invalid. */ }
  }
  const enc = encodeURIComponent;
  const name = String(place.name || place.address || "").trim();
  if (place.coordType === "gcj02" && Number.isFinite(place.lat) && Number.isFinite(place.lng)) {
    const mode = { walking: "walk", driving: "car", transit: "bus" }[travelMode] || "walk";
    return "https://uri.amap.com/navigation?to=" + place.lng + "," + place.lat + "," + enc(name) + "&mode=" + mode + "&src=Tripmate&callnative=0";
  }
  const keyword = [name, place.address].filter((x, i, values) => x && values.indexOf(x) === i).join(" ");
  return "https://uri.amap.com/search?keyword=" + enc(keyword) + (city ? "&city=" + enc(city) : "") + "&view=list&src=Tripmate&callnative=0";
}
export function tripDays(trip) {
  if (
    !validDate(trip.startDate) ||
    !validDate(trip.endDate) ||
    trip.endDate < trip.startDate
  )
    return [];
  const start = Date.parse(trip.startDate + "T00:00:00Z");
  const count = Math.min(
    90,
    Math.round((Date.parse(trip.endDate + "T00:00:00Z") - start) / dayMillis) +
      1,
  );
  return Array.from({ length: count }, (_, index) =>
    new Date(start + index * dayMillis).toISOString().slice(0, 10),
  );
}
export function eventTiming(value) {
  if (!validDate(value.date)) throw Error("请填写有效的安排日期");
  if (value.time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(value.time))
    throw Error("时间格式应为 HH:mm");
  const durationMins =
    value.durationMins === "" || value.durationMins == null
      ? 60
      : Number(value.durationMins);
  const bufferMins =
    value.bufferMins === "" || value.bufferMins == null
      ? 0
      : Number(value.bufferMins);
  if (
    !Number.isInteger(durationMins) ||
    durationMins < 1 ||
    durationMins > 1440
  )
    throw Error("停留时长应为 1–1440 分钟");
  if (!Number.isInteger(bufferMins) || bufferMins < 0 || bufferMins > 240)
    throw Error("预留时间应为 0–240 分钟");
  return { date: value.date, time: value.time || "", durationMins, bufferMins };
}
export function agendaIssues(trip, events) {
  const issues = [],
    intervals = [];
  for (const event of events) {
    let timing;
    try {
      timing = eventTiming(event);
    } catch (error) {
      issues.push({
        type: "invalid",
        ids: [event.id],
        message: event.title + "：" + error.message,
      });
      continue;
    }
    if (
      (validDate(trip.startDate) && timing.date < trip.startDate) ||
      (validDate(trip.endDate) && (event.arrivalDate || timing.date) > trip.endDate)
    )
      issues.push({
        type: "outside",
        ids: [event.id],
        message: event.title + "的日期超出了行程日期",
      });
    if (!timing.time) {
      issues.push({
        type: "pending",
        ids: [event.id],
        message: event.title + "还没有确定时间",
      });
      continue;
    }
    const start = Date.parse(timing.date + "T" + timing.time + ":00Z");
    intervals.push({
      id: event.id,
      title: event.title,
      start,
      end: event.journeyLeg
        ? (event.arrivalDate && event.arrivalTime ? Date.parse(event.arrivalDate + "T" + event.arrivalTime + ":00Z") : start)
        : start + (timing.durationMins + timing.bufferMins) * 60000,
    });
  }
  intervals.sort((a, b) => a.start - b.start);
  for (let i = 0; i < intervals.length; i++)
    for (
      let j = i + 1;
      j < intervals.length && intervals[j].start < intervals[i].end;
      j++
    ) {
      issues.push({
        type: "overlap",
        ids: [intervals[i].id, intervals[j].id],
        message:
          intervals[i].title +
          "与" +
          intervals[j].title +
          "的时间有重叠（含手动预留时间）",
      });
    }
  return issues;
}
export function plannedEventId(placeId) {
  if (!/^[a-f0-9-]{36}$/.test(placeId)) throw Error("地点编号不正确");
  return placeId.slice(0, -1) + (parseInt(placeId.at(-1), 16) ^ 8).toString(16);
}
export function placeEventData(place, value) {
  return {
    ...eventTiming(value),
    title: value.title || place.name,
    place: value.place || place.address || place.name,
    type:
      value.type ||
      { 美食: "美食", 住宿: "住宿", 交通: "交通" }[place.category] ||
      "游玩",
    note: value.note ?? place.note ?? "",
    done: false,
    sourcePlaceId: place.id,
    sourceURL: place.sourceURL || "",
  };
}
export const placeStage = (place, events) =>
  events.some((e) => e.sourcePlaceId === place.id)
    ? "planned"
    : place.reserve
      ? "reserve"
      : "pending";
export function parsePlaceLines(text, sourceURL = "") {
  if (sourceURL && !/^https?:\/\//i.test(sourceURL.trim()))
    throw Error("来源链接请使用 http 或 https 地址");
  const lines = String(text || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (!lines.length || lines.length > 40)
    throw Error("请填写 1–40 个地点，每行一个");
  const seen = new Set();
  return lines.map((line) => {
    const [rawName, ...address] = line.split(/[｜|]/),
      name = rawName.replace(/^[-*•]\s*/, "").trim();
    if (!name || /^https?:\/\//i.test(name) || name.length > 100)
      throw Error("请填写地点名称，链接放在来源栏；每个名称不超过 100 字");
    if (seen.has(name))
      throw Error("清单里重复出现了“" + name + "”，请合并后再导入");
    seen.add(name);
    return {
      name,
      address: address.join("｜").trim(),
      category: "景点",
      note: "",
      sourceURL: sourceURL.trim(),
      votes: {},
    };
  });
}

export function rememberDeleted(state, row, actorName) {
  state.trash ||= [];
  state.trash = [
    {
      ...JSON.parse(JSON.stringify(row)),
      version: row.version + 1,
      deletedAt: new Date().toISOString(),
      deletedBy: actorName,
    },
    ...state.trash.filter((r) => r.id !== row.id),
  ].slice(0, 100);
}
export function localRestore(state, id, version) {
  const row = state.trash?.find((r) => r.id === id);
  if (!row || row.version !== version || state.records.some((r) => r.id === id))
    throw Error("回收站内容已变化，请刷新后重试");
  if (
    row.kind === "expense" &&
    (!state.members.some((m) => m.id === row.data.payBy) ||
      row.data.participants.some(
        (id) => !state.members.some((m) => m.id === id),
      ))
  )
    throw Error("这笔账关联的同行人已移除，请先补回同行人");
  const { deletedAt, deletedBy, ...record } = row;
  state.records.push({ ...record, version: record.version + 1 });
  state.trash = state.trash.filter((r) => r.id !== id);
}
