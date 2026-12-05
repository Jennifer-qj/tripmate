import { validDate } from "./planner.js";

export const journeyLegs = [
  { value: "outbound", label: "去程" },
  { value: "return", label: "返程" },
  { value: "transfer", label: "途中交通" },
];
export const ticketFields = [
  { key: "journeyLeg", label: "这段交通", type: "select", options: journeyLegs },
  { key: "train", label: "车次（选填）", type: "text" },
  { key: "fromStation", label: "出发站（选填）", type: "text" },
  { key: "toStation", label: "到达站（选填）", type: "text" },
  { key: "date", label: "出发日期", type: "date", required: true },
  { key: "time", label: "开车时间", type: "time", required: true },
  { key: "arrivalDate", label: "到达日期（选填）", type: "date" },
  { key: "arrivalTime", label: "到达时间（选填）", type: "time" },
];

export function movedEventDate(event, date) {
  if (!event.journeyLeg || !validDate(event.arrivalDate)) return { date };
  const offset = Date.parse(date) - Date.parse(event.date);
  return { date, arrivalDate: new Date(Date.parse(event.arrivalDate) + offset).toISOString().slice(0, 10) };
}
const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const pad = (value) => String(value).padStart(2, "0");
const nextDay = (date) => new Date(Date.parse(date + "T00:00:00Z") + 86400000).toISOString().slice(0, 10);

function noticeDate(match, trip) {
  if (!match) return "";
  const [, year, month, day] = match;
  const suffix = "-" + pad(month) + "-" + pad(day);
  if (year) return validDate(year + suffix) ? year + suffix : "";
  // A yearless notification is only unambiguous within a known trip window.
  if (!validDate(trip.startDate) || !validDate(trip.endDate)) return "";
  const possible = [];
  for (let y = Number(trip.startDate.slice(0, 4)); y <= Number(trip.endDate.slice(0, 4)); y++) {
    const date = y + suffix;
    if (validDate(date) && date >= trip.startDate && date <= trip.endDate) possible.push(date);
    if (possible.length > 1) return "";
  }
  return possible[0] || "";
}

// Parse on the device. The returned fields are the entire import allowlist.
export function parseRailNotice(input, trip = {}) {
  const text = String(input || "").slice(0, 10000).normalize("NFKC").replace(/\r/g, "");
  if (/退票成功|已退票|取消订单|已取消|候补订单|待支付|停运通知/.test(text))
    throw Error("请使用已出票的单程乘车信息");
  const trains = [...new Set([...text.matchAll(/(?:^|[^A-Z0-9])([GDCZTKYSPL]\d{1,5}|\d{4}(?=\s*次列车))(?=$|[^A-Z0-9])/gi)].map(m => m[1].toUpperCase()))];
  if (trains.length > 1) throw Error("识别到多趟列车，请每次粘贴一张票的乘车信息");
  const dates = [...text.matchAll(/(?:(\d{4})[年./-])?(\d{1,2})[月./-](\d{1,2})(?:日|号)?(?![\d:])/g)];
  const date = noticeDate(dates[0], trip);
  const cleanStation = value => (value || "").trim().replace(/站$/, "");
  const stationLabel = label => text.match(new RegExp("(?:" + label + ")\\s*[:：]\\s*([\\u3400-\\u9fff·]{1,16})"))?.[1];
  const route = text.match(/(?:^|[\s,，;:、日】]|从)([\u3400-\u9fff·]{1,12}?)\s*(?:→|->|—|–|-(?!\d)|至|到)\s*([\u3400-\u9fff·]{1,12}?)(?=站(?:[\s,，;。]|$)|[\s,，;。]|\d|$)/);
  const origin = text.match(/(?:^|[\s,，;:、日】]|乘坐)([\u3400-\u9fff·]{1,12}?)站?\s*\d{1,2}:\d{2}\s*(?:开|发车|出发)/);
  const destination = text.match(/(?:^|[\s,，;:、日】])([\u3400-\u9fff·]{1,12}?)站?\s*\d{1,2}:\d{2}\s*(?:到达|到)/);
  const times = /(\d{1,2}):([0-5]\d)/;
  const readClock = match => match && Number(match[1]) < 24 ? pad(match[1]) + ":" + match[2] : "";
  const dep = text.match(new RegExp("(?:出发时间|开车时间|发车时间|发车|开车|出发)\\s*:?\\s*" + times.source)) ||
    text.match(new RegExp(times.source + "\\s*(?:开|出发|发车)"));
  const arr = text.match(new RegExp("(?:到达时间|抵达时间|到达|抵达)\\s*:?\\s*(?:次日|翌日)?\\s*" + times.source)) ||
    text.match(new RegExp(times.source + "\\s*(?:到达|到|抵达)"));
  const pair = text.match(/(\d{1,2}):(\d{2})\s*(?:-|—|–|→|至)\s*(?:次日|翌日)?\s*(\d{1,2}):(\d{2})/);
  const time = readClock(dep || pair);
  const arrivalTime = readClock(arr || (pair && ["", pair[3], pair[4]]));
  const arrivalDate = !arrivalTime ? "" : dates.length > 1 ? noticeDate(dates[1], trip) :
    date && /次日|翌日|\+1天/.test(text) ? nextDay(date) : date && time && arrivalTime >= time ? date : "";
  const result = {
    train: trains[0] || "", date, time, arrivalDate, arrivalTime,
    fromStation: cleanStation(stationLabel("出发站|发站|上车站") || route?.[1] || origin?.[1]),
    toStation: cleanStation(stationLabel("到达站|到站|下车站") || route?.[2] || destination?.[1]),
  };
  if (!result.train && !result.fromStation && !result.toStation)
    throw Error("没有识别到车次或车站。请粘贴单程乘车信息，或手动填写");
  return result;
}

export function ticketEvent(value) {
  const leg = journeyLegs.find(option => option.value === value.journeyLeg);
  if (!leg) throw Error("请选择去程、返程或途中交通");
  const date = value.date || "", time = value.time || "";
  const arrivalDate = value.arrivalDate || "", arrivalTime = value.arrivalTime || "";
  if (!validDate(date) || !clock.test(time)) throw Error("请核对出发日期和开车时间");
  if (arrivalDate || arrivalTime) {
    if (!validDate(arrivalDate) || !clock.test(arrivalTime)) throw Error("请一起填写到达日期和到达时间，或都留空");
    if (arrivalDate + arrivalTime <= date + time) throw Error("到达应晚于出发，跨夜车请选实际到达日");
  }
  const train = String(value.train || "").trim().toUpperCase();
  if (train && !/^(?:[A-Z]\d{1,5}|\d{1,5})$/.test(train)) throw Error("请核对车次，例如 G1001");
  const fromStation = String(value.fromStation || "").trim(), toStation = String(value.toStation || "").trim();
  if ([fromStation, toStation].some(s => s.length > 32)) throw Error("车站名称过长，请只填写站名");
  const route = [fromStation, toStation].filter(Boolean).join(" → ");
  return { journeyLeg: leg.value, train, fromStation, toStation, date, time, arrivalDate, arrivalTime,
    type: "交通", title: [leg.label, train || (route ? "" : "出发"), route].filter(Boolean).join(" · "), place: fromStation };
}

export function sameTicket(a, b) {
  return Boolean(a.journeyLeg && a.journeyLeg === b.journeyLeg && a.date === b.date && a.time === b.time &&
    (a.train || "") === b.train && (a.fromStation || "") === b.fromStation && (a.toStation || "") === b.toStation);
}
