<template>
  <view class="page">
    <StatusNotice />
    <template v-if="!model.state">
      <view class="hero"
        ><text class="muted">一次旅行，一个共同空间</text
        ><text class="title">下一站，和谁一起？</text
        ><text class="muted">把行程、行李、花费和回忆放在一起。</text></view
      >
      <view class="card stack"
        ><button class="primary" @click="createTrip(false)">新建云端行程</button
        ><button @click="createTrip(true)">先在本机整理</button
        ><button @click="joinTrip()">输入邀请码</button
        ><button v-if="model.capabilities.wechat" @click="wechatLogin">
          微信登录
        </button></view
      >
      <view v-if="known.length" class="card"
        ><text class="subtitle">最近的旅行</text
        ><view v-for="trip in known" :key="trip.id" class="item row between"
          ><text>{{ trip.title }}</text
          ><button @click="run(() => openTrip(trip.id))">打开</button></view
        ></view
      >
    </template>
    <template v-else>
      <view class="hero"
        ><text class="muted">{{ countdown }}</text
        ><text class="title">{{ model.state.trip.data.title }}</text
        ><text class="muted"
          >{{ model.state.trip.data.place || "目的地待定" }} · {{ tripPeriod(model.state.trip.data.startDate, model.state.trip.data.endDate) }}</text
        ><view class="row" style="margin-top: 16px"
          ><button v-if="writable()" class="primary" @click="momentSource = {}">记一刻</button
          ><button @click="tool('memory')">旅行回忆册</button
          ><button v-if="model.state.self.role === 'owner'" @click="editTrip">编辑行程 · {{ planningMode(model.state.trip.data) === 'detailed' ? '按天细排' : '先攒想法' }}</button
          >
          <!-- #ifdef MP-WEIXIN -->
          <template v-if="model.state.trip.code && !model.state.local">
            <button open-type="share" data-access="edit">邀请同行填写</button>
            <button open-type="share" data-access="view">分享只读行程</button>
          </template>
          <button v-else @click="invite">邀请同行</button>
          <!-- #endif -->
          <!-- #ifdef H5 -->
          <button @click="invite">邀请同行</button>
          <!-- #endif -->
          <button @click="tool('chat')">聊聊安排</button
          ><button @click="createTrip(false)">新行程</button
          ><button @click="joinTrip()">加入行程</button></view
        ></view
      >
      <view v-if="planningMode(model.state.trip.data) === 'flexible'" class="card stack">
        <text class="subtitle">我们想去哪儿</text>
        <text class="muted">{{ rows('place').length ? '已收下 ' + rows('place').length + ' 个地点' : '先记一个店名、一条街，或一个想去的城市。' }}</text>
        <view class="row"><button v-if="writable()" class="primary" @click="tool('route','add=1')">记个地点</button>
          <button @click="tool('route')">全部地点</button>
          <button v-if="commonPlaces.length" @click="tool('route','filter=mutual')">共同想去 · {{ commonPlaces.length }}</button></view>
      </view>
      <view class="card"
        ><view class="row between"><text class="subtitle">按天安排</text><button v-if="writable()" @click="addEvent">{{ agendaDate ? '添加当天安排' : '添加安排' }}</button></view
        ><view class="row" style="margin: 14px 0">
          <button :class="{ primary: !agendaDate }" @click="agendaDate = ''">
            全部日期
          </button>
          <button
            v-for="date in days"
            :key="date"
            :class="{ primary: agendaDate === date }"
            @click="agendaDate = date"
          >
            {{ date.slice(5) }}
          </button> </view
        ><button
          v-if="agendaDate && writable() && events.length"
          @click="moveDay"
        >
          移动当天安排
        </button>
        <button v-if="!days.length && model.state.self.role === 'owner'" @click="editTrip">定出发日和返程日</button>
        <view v-if="issues.length" class="notice"
          ><text>{{ issues.length }} 项安排提醒</text
          ><view
            v-for="(issue, index) in issues"
            :key="index"
            class="body-text"
            >{{ issue.message }}</view
          ></view
        >
        </view
      >
      <view class="card stack">
        <view class="row between"><text class="subtitle">去程与返程</text><button v-if="writable()" @click="importTicket">粘贴车票通知</button></view>
        <text v-if="!tickets.length" class="muted">买好票后，在这里补开车时间和车站。</text>
        <view v-for="ticket in tickets" :key="ticket.id" class="item">
          <text>{{ ticket.title }}</text><text class="muted">{{ ticket.date }} {{ ticket.time }} 出发</text>
          <text v-if="ticket.arrivalTime" class="muted">{{ ticket.arrivalDate }} {{ ticket.arrivalTime }} 到达</text>
          <button v-if="writable()" size="mini" @click="reviewTicket(ticket,ticket.id)">编辑</button>
        </view>
        <view v-if="writable()" class="row"><button @click="newTicket('outbound')">＋ 填去程</button><button @click="newTicket('return')">＋ 填返程</button></view>
      </view>
      <view class="card"
        ><view class="row between"
          ><text class="subtitle">这一路的安排</text
          ><button v-if="writable()" @click="addEvent">
            ＋ 添加安排
          </button></view
        ><view v-if="!events.length" class="empty"
          >先记下集合、车次或第一个想去的地方。</view
        ><view v-for="event in events" :key="event.id" class="item"
          ><text class="muted"
            >{{ event.date }} {{ event.time }} · {{ event.type }}</text
          ><view class="row between"
            ><text style="font-weight: 600"
              >{{ event.done ? "✓ " : "" }}{{ event.title }}</text
            ><button
              v-if="writable()"
              class="small-button"
              @click="
                run(() =>
                  edit(event.id, {
                    done: !event.done,
                    checkedAt: new Date().toISOString(),
                  }),
                )
              "
            >
              {{ event.done ? "取消打卡" : "打卡" }}
            </button></view
          ><text class="muted">{{ event.place }}</text
          ><text v-if="!event.journeyLeg" class="muted"
            >停留 {{ event.durationMins || 60 }} 分钟 · 之后预留
            {{ event.bufferMins || 0 }} 分钟</text
          ><view class="body-text muted">{{ event.note }}</view
          ><view v-if="writable()" class="row"
            ><button class="small-button" @click="momentSource = { event }">记下这一站</button
            ><button class="small-button" @click="editEvent(event)">编辑</button
            ><button class="small-button danger" @click="deleteEvent(event.id)">
              删除
            </button></view
          ></view
        ></view
      >
      <view class="card"
        ><view class="row between"
          ><text class="subtitle">目的地天气</text
          ><button @click="weather">未来四天</button></view
        ><view v-if="forecast"
          ><text class="muted">{{ forecast.name }} · Open-Meteo</text
          ><view
            v-for="(day, index) in forecast.daily.time"
            :key="day"
            class="item row between"
            ><text>{{ day.slice(5) }}</text
            ><text
              >{{ forecast.daily.temperature_2m_min[index] }}–{{
                forecast.daily.temperature_2m_max[index]
              }}°</text
            ><text class="muted"
              >降水
              {{ forecast.daily.precipitation_probability_max[index] }}%</text
            ></view
          ></view
        ><text v-else class="muted">按目的地查询实际预报。</text></view
      >
      <view class="card"
        ><text class="subtitle">这趟一起去的人</text
        ><view
          v-for="member in model.state.members"
          :key="member.id"
          class="item row between"
          ><text
            >{{ member.name
            }}{{ member.id === model.state.self.id ? " · 我" : "" }}</text
          ><text class="muted">{{
            member.role === "owner"
              ? "发起人"
              : member.role === "viewer"
                ? "只读"
                : "可编辑"
          }}</text></view
        ><button @click="tool('members')">管理同行人</button></view
      >
    </template>
    <RecordEditor
      :open="editor.open"
      :title="editor.title"
      :fields="editor.fields"
      :initial="editor.initial"
      :on-save="editor.save"
      @close="editor.open = false"
    />
    <MomentEditor v-if="momentSource && model.state" :source="momentSource" @close="momentSource = null" />
    <BottomNav active="home" />
  </view>
</template>
<script setup>
import { reactive, computed, ref, watch } from "vue";
import {
  onLoad,
  onShow,
  onPullDownRefresh,
  onShareAppMessage,
} from "@dcloudio/uni-app";
import {
  model,
  rows,
  create,
  createLocal,
  join,
  openTrip,
  knownTrips,
  notify,
  writable,
  edit,
  remove,
  add,
  settings,
  sync,
  request,
  login,
  pendingInvite,
  clearInvite,
} from "../../api.js";
import { tripPeriod } from "../../../../shared.js";
import { shareInvitation } from "../../invites.js";
import MomentEditor from "../../components/MomentEditor.vue";
import BottomNav from "../../components/BottomNav.vue";
import RecordEditor from "../../components/RecordEditor.vue";
import StatusNotice from "../../components/StatusNotice.vue";
import { uploadLocalTrip } from "../../files.js";
import { tripDays, agendaIssues, eventTiming, planningMode, planningModes, planningDateError, bothWant } from "../../../../planner.js";
import { journeyLegs, ticketFields, parseRailNotice, ticketEvent, sameTicket, movedEventDate } from "../../../../tickets.js";
const momentSource = ref(null);
const agendaDate = ref("");
watch(() => model.state?.trip.id, () => { agendaDate.value = ""; });
const commonPlaces = computed(() => rows("place").filter(p => bothWant(p, model.state?.members || [])));
const tickets = computed(() => rows("event").filter(e => e.journeyLeg).sort((a,b) => (a.date+a.time).localeCompare(b.date+b.time)));
const days = computed(() =>
  [
    ...new Set([
      ...tripDays(model.state?.trip.data || {}),
      ...rows("event")
        .map((e) => e.date)
        .filter(Boolean),
    ]),
  ].sort(),
);
const issues = computed(() =>
  agendaIssues(model.state?.trip.data || {}, rows("event")),
);
const known = ref(knownTrips()),
  forecast = ref(null),
  editor = reactive({
    open: false,
    title: "",
    fields: [],
    initial: {},
    save: null,
  });
const day = () => {
  const d = new Date();
  return (
    d.getFullYear() +
    "-" +
    String(d.getMonth() + 1).padStart(2, "0") +
    "-" +
    String(d.getDate()).padStart(2, "0")
  );
};
const f = (key, label, type = "text", required = false, options = []) => ({
  key,
  label,
  type,
  required,
  options,
});
const events = computed(() =>
  rows("event")
    .sort((a, b) =>
      ((a.date || "") + (a.time || "")).localeCompare(
        (b.date || "") + (b.time || ""),
      ),
    )
    .filter((e) => !agendaDate.value || e.date === agendaDate.value),
);
const countdown = computed(() => {
  const date = model.state?.trip.data.startDate;
  if (!date) return "安排下一次出发";
  const n = Math.ceil(
    (new Date(date + "T00:00:00") - new Date(day() + "T00:00:00")) / 86400000,
  );
  return n > 0
    ? "还有 " + n + " 天出发"
    : n === 0
      ? "今天出发"
      : "把路上的时刻记下来";
});
function show(title, fields, initial, save) {
  Object.assign(editor, { title, fields, initial, save, open: true });
}
async function run(fn) {
  try {
    await fn();
  } catch (e) {
    notify(e.message);
  }
}
const planFields = [
  f("planningMode","这趟想怎么安排","choices",true,planningModes),
  f("place","大概去哪儿（选填）"),
  f("startDate","出发日（日期待定可留空）","date"),
  f("endDate","返程日（与出发日一起填）","date"),
];
function createTrip(local = false) {
  show(
    local ? "新建本机行程" : "新建旅行",
    [
      f("name", "你的昵称", "text", true),
      f("title", "行程名称（选填）"), ...planFields,
    ],
    { name: model.auth?.user.name || "", planningMode:"flexible", place: "", startDate: "", endDate: "" },
    async (value) => {
      const error = planningDateError(value);
      if (error) throw Error(error);
      value.title = value.title?.trim() || (value.place?.trim() ? value.place.trim()+"之旅" : "我们的旅行");
      await (local ? createLocal(value) : create(value));
      known.value = knownTrips();
    },
  );
}
function reviewTicket(initial,id) {
  show("核对交通安排",ticketFields,initial,async form=>{
    const value=ticketEvent(form);
    if(rows("event").some(e=>e.id!==id && sameTicket(e,value))) throw Error("这张票已在行程中，可从「去程与返程」编辑");
    if(id) await edit(id,value); else await add("event",{...value,done:false});
    notify("已存入每日安排");
  });
}
function newTicket(leg) {
  const trip=model.state.trip.data;
  reviewTicket({journeyLeg:leg,date:(leg==="return"?trip.endDate:trip.startDate) || ""});
}
function importTicket() {
  show("导入车票通知", [f("journeyLeg","这段交通","select",true,journeyLegs), f("notice","粘贴单程车票文字（仅在本机识别）","textarea",true)],
    {journeyLeg:"outbound"}, form=>{
      const value=parseRailNotice(form.notice,model.state.trip.data);
      reviewTicket({...value,journeyLeg:form.journeyLeg});
      return false;
    });
}
function joinTrip(code = "") {
  show(
    "加入同行人的旅行",
    [f("name", "你的昵称", "text", true), f("code", "邀请码", "text", true)],
    { name: model.auth?.user.name || "", code },
    async (value) => {
      await join(value.code, value.name);
      clearInvite();
      known.value = knownTrips();
    },
  );
}
const eventFields = [
  f("title", "安排名称", "text", true),
  f("date", "日期", "date", true),
  f("time", "时间", "time"),
  f("durationMins", "停留时长（分钟）", "number", true),
  f("bufferMins", "之后预留时间（分钟）", "number"),
  f(
    "type",
    "类型",
    "select",
    false,
    ["游玩", "交通", "美食", "住宿", "提醒"].map((value) => ({
      value,
      label: value,
    })),
  ),
  f("place", "地点"),
  f("note", "备注与备选安排", "textarea"),
];
function addEvent() {
  show(
    "添加安排",
    eventFields,
    {
      date: agendaDate.value || model.state.trip.data.startDate || "",
      time: "",
      durationMins: 60,
      bufferMins: 0,
      type: "游玩",
    },
    (value) => add("event", { ...value, ...eventTiming(value), done: false }),
  );
}
function editEvent(event) {
  if (event.journeyLeg) return reviewTicket(event,event.id);
  show(
    "编辑安排",
    eventFields,
    {
      ...event,
      durationMins: event.durationMins ?? 60,
      bufferMins: event.bufferMins ?? 0,
    },
    (value) => edit(event.id, { ...value, ...eventTiming(value) }),
  );
}
function moveDay() {
  const selected = events.value.slice();
  show(
    "移动当天 " + selected.length + " 个安排",
    [f("date", "移到日期", "date", true)],
    { date: agendaDate.value },
    async (value) => {
      const { date } = eventTiming(value);
      for (const event of selected) await edit(event.id, movedEventDate(event,date));
      agendaDate.value = date;
    },
  );
}
function deleteEvent(id) {
  uni.showModal({
    title: "删除安排",
    content: "确定删除这条安排？",
    success: (r) => {
      if (r.confirm) run(() => remove(id));
    },
  });
}
function editTrip() {
  if (model.state.self.role !== "owner") {
    notify("请让发起人修改行程");
    return;
  }
  show(
    "编辑行程",
    [
      f("title", "行程名称", "text", true),
      ...planFields,
    ],
    { ...model.state.trip.data, planningMode: planningMode(model.state.trip.data) },
    async (value) => {
      const error = planningDateError(value, model.state.trip.data);
      if (error) throw Error(error);
      const patch = Object.fromEntries(["title", ...planFields.map(field=>field.key)].map(key=>[key,value[key] || ""]));
      await settings(patch);
    },
  );
}
function invite() {
  if (model.state.local) {
    uni.showModal({
      title: "上传后邀请同行人",
      content:
        "当前行程只保存在本机。上传到云端后，可以用同一个邀请码一起填写。",
      confirmText: "上传行程",
      success: (result) => {
        if (result.confirm)
          run(async () => {
            await uploadLocalTrip();
            invite();
          });
      },
    });
    return;
  }
  if (!model.state.trip.code) {
    notify("请向发起人索取邀请");
    return;
  }
  uni.setClipboardData({
    data:
      "一起填写旅行安排：https://jennifer-qj.github.io/tripmate/?trip=" +
      model.state.trip.code +
      "\n邀请码 " +
      model.state.trip.code,
  });
}
const tool = (feature, query = "") =>
  uni.navigateTo({ url: "/pages/tools/index?feature=" + feature + (query ? "&"+query : "") });
async function weather() {
  await run(async () => {
    forecast.value = await request(
      "/weather?place=" + encodeURIComponent(model.state.trip.data.place),
    );
  });
}
async function wechatLogin() {
  await run(async () => {
    const result = await uni.showModal({
      title: "你的昵称",
      editable: true,
      placeholderText: "请输入昵称",
    });
    if (result.confirm && result.content) {
      await login(result.content, true);
      const list = await request("/trips");
      if (list.trips.length) await openTrip(list.trips[0].id);
      notify("已登录");
    }
  });
}
onLoad((query) => {
  if (query.new) {
    uni.showActionSheet({
      itemList: ["新建云端行程", "先在本机整理", "输入邀请码"],
      success: (r) =>
        r.tapIndex === 2 ? joinTrip() : createTrip(r.tapIndex === 1),
    });
  } else if (query.trip) joinTrip(query.trip);
  else if (pendingInvite()) joinTrip(pendingInvite());
});
onShow(() => {
  known.value = knownTrips();
});
onPullDownRefresh(async () => {
  await sync();
  uni.stopPullDownRefresh();
});
onShareAppMessage((event) => shareInvitation(model.state, event));
</script>
