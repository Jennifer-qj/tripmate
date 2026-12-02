import { test } from "node:test";
import assert from "node:assert/strict";
import {
  tripDays,
  eventTiming,
  agendaIssues,
  plannedEventId,
  placeEventData,
  placeStage,
  parsePlaceLines,
  rememberDeleted,
  localRestore,
} from "../planner.js";

test("day grouping handles leap years, invalid dates and long trips without changing the input", () => {
  assert.deepEqual(
    tripDays({ startDate: "2028-02-28", endDate: "2028-03-01" }),
    ["2028-02-28", "2028-02-29", "2028-03-01"],
  );
  assert.deepEqual(
    tripDays({ startDate: "2026-02-30", endDate: "2026-03-02" }),
    [],
  );
  assert.equal(
    tripDays({ startDate: "2026-01-01", endDate: "2027-01-01" }).length,
    90,
  );
  assert.throws(
    () => eventTiming({ date: "2026-12-10", time: "24:01" }),
    /时间格式/,
  );
  assert.throws(
    () => eventTiming({ date: "2026-12-10", durationMins: 0 }),
    /停留/,
  );
  assert.throws(
    () => eventTiming({ date: "2026-12-10", bufferMins: -1 }),
    /预留/,
  );
});
test("schedule checks include manual buffers and cross-midnight overlaps but allow touching endpoints", () => {
  const trip = { startDate: "2026-12-10", endDate: "2026-12-11" };
  const events = [
    {
      id: "a",
      title: "博物馆",
      date: "2026-12-10",
      time: "09:00",
      durationMins: 60,
      bufferMins: 30,
    },
    {
      id: "b",
      title: "午饭",
      date: "2026-12-10",
      time: "10:15",
      durationMins: 15,
    },
    {
      id: "c",
      title: "下午",
      date: "2026-12-10",
      time: "10:30",
      durationMins: 30,
    },
    {
      id: "d",
      title: "夜间车次",
      date: "2026-12-10",
      time: "23:30",
      durationMins: 90,
    },
    {
      id: "e",
      title: "接站",
      date: "2026-12-11",
      time: "00:30",
      durationMins: 15,
    },
  ];
  const overlaps = agendaIssues(trip, events)
    .filter((i) => i.type === "overlap")
    .map((i) => i.ids);
  assert.deepEqual(overlaps, [
    ["a", "b"],
    ["d", "e"],
  ]);
  assert.equal(
    agendaIssues(trip, [
      { id: "f", title: "候选", date: "2026-12-12", time: "" },
    ]).length,
    2,
  );
});
test("candidate imports preserve numeric names and provenance and require explicit place names", () => {
  const values = parsePlaceLines(
    "798艺术区｜北京\n3.14咖啡｜顺德",
    "https://example.com/original",
  );
  assert.equal(values[0].name, "798艺术区");
  assert.equal(values[1].name, "3.14咖啡");
  assert.equal(values[1].sourceURL, "https://example.com/original");
  assert.throws(
    () => parsePlaceLines("https://example.com/article"),
    /地点名称/,
  );
  assert.throws(() => parsePlaceLines("清晖园\n清晖园"), /重复/);
  assert.throws(
    () => parsePlaceLines("清晖园", "javascript:alert(1)"),
    /来源链接/,
  );
});
test("a candidate has one deterministic schedule identity and retains its source", () => {
  const place = {
    id: crypto.randomUUID(),
    name: "清晖园",
    category: "景点",
    sourceURL: "https://example.com/original",
  };
  assert.equal(plannedEventId(place.id), plannedEventId(place.id));
  assert.notEqual(plannedEventId(place.id), place.id);
  const event = {
    id: plannedEventId(place.id),
    ...placeEventData(place, {
      date: "2026-12-10",
      time: "09:00",
      durationMins: 90,
      bufferMins: 20,
    }),
  };
  assert.equal(placeStage(place, []), "pending");
  assert.equal(placeStage({ ...place, reserve: true }, []), "reserve");
  assert.equal(placeStage(place, [event]), "planned");
  assert.equal(event.sourcePlaceId, place.id);
  assert.equal(event.sourceURL, place.sourceURL);
});
test("local trash restores exact content and prevents restoring an expense with missing members", () => {
  const state = { members: [{ id: "me" }], records: [] };
  const row = {
    id: "r",
    kind: "item",
    version: 3,
    data: { name: "相机", type: "shared", status: "done" },
  };
  rememberDeleted(state, row, "自己");
  row.data.name = "changed";
  localRestore(state, "r", 4);
  assert.equal(state.records[0].data.name, "相机");
  assert.equal(state.records[0].version, 5);
  assert.equal(state.trash.length, 0);
  rememberDeleted(
    state,
    {
      id: "e",
      kind: "expense",
      version: 1,
      data: { payBy: "removed", participants: ["me"] },
    },
    "自己",
  );
  assert.throws(() => localRestore(state, "e", 2), /同行人/);
});
