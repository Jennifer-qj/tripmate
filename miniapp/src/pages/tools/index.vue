<template>
  <view class="page"
    ><StatusNotice /><view class="row between" style="margin-bottom: 20px"
      ><text class="title">{{ titles[feature] || "旅行工具" }}</text
      ><button
        v-if="editableKind && writable()"
        class="primary"
        @click="recordEditor()"
      >
        ＋ 添加
      </button></view
    >
    <view v-if="!model.state" class="empty"
      >请先在“行程”中新建或加入旅行。</view
    >
    <template v-else>
      <!-- #ifdef MP-WEIXIN -->
      <button
        v-if="feature === 'route' && writable()"
        style="margin-bottom: 16px"
        @click="chooseLocation"
      >
        在地图上选择地点
      </button>
      <!-- #endif -->
      <button
        v-if="feature === 'note' && writable()"
        style="margin-bottom: 16px"
        @click="locateNote"
      >
        用当前位置写随记
      </button>
      <template v-if="feature === 'chat'"
        ><view class="card"
          ><view v-if="!entries.length" class="empty"
            >从一句“我们几点出发？”开始。</view
          ><view v-for="message in entries" :key="message.id" class="chat-item"
            ><text class="muted"
              >{{ person(message.memberId) }} ·
              {{ displayTime(message.at) }}</text
            ><view class="body-text">{{ message.text }}</view
            ><text v-if="message.decision" class="pill"
              >已敲定 · {{ message.decision }}</text
            ><button
              v-else-if="
                /住|吃|去|约|定|票|酒店|饭店/.test(message.text) && writable()
              "
              class="small-button"
              @click="decide(message)"
            >
              敲定到行程
            </button></view
          ></view
        ><view v-if="writable()" class="card">
          <textarea
            v-model="message"
            placeholder="和同行人聊聊安排…"
            maxlength="4000"
          /><button class="primary" :disabled="busy" @click="send">
            发送
          </button></view
        ></template
      >
      <template v-else-if="feature === 'route'"
        ><view class="notice"
          >先收集地点，填写各自的想法，再确定日期与时间。</view
        ><view class="row" style="margin: 14px 0"
          ><button v-if="writable()" @click="batchPlaces">批量整理地点</button
          ><button @click="uniHome">查看每日安排</button></view
        >
        <view class="row" style="margin-bottom: 16px"
          ><button
            v-for="stage in routeStages"
            :key="stage.value"
            :class="{ primary: routeFilter === stage.value }"
            @click="routeFilter = stage.value"
          >
            {{ stage.label }}
          </button></view
        >
        <view v-if="batchPreview.length" class="card"
          ><text class="subtitle">确认待规划地点</text
          ><checkbox-group @change="batchSelected = $event.detail.value"
            ><label
              v-for="(place, index) in batchPreview"
              :key="index"
              class="item row"
              ><checkbox
                :value="String(index)"
                :checked="batchSelected.includes(String(index))"
              /><text>{{ place.name }} {{ place.address }}</text></label
            ></checkbox-group
          ><view class="row"
            ><button class="primary" :disabled="busy" @click="addBatch">
              添加选中地点</button
            ><button @click="batchPreview = []">取消</button></view
          ></view
        ><!-- #ifdef MP-WEIXIN --><map
          v-if="markers.length"
          class="map"
          :latitude="markers[0].latitude"
          :longitude="markers[0].longitude"
          :markers="markers"
          :polyline="polyline"
        /><!-- #endif --><view
          v-for="(place, index) in entries"
          :key="place.id"
          class="card"
          ><text class="pill">{{ place.category }}</text
          ><text class="subtitle" style="margin-top: 10px">{{
            place.name
          }}</text
          ><text class="muted">{{ place.address }}</text
          ><view class="body-text">{{ place.note }}</view
          ><text class="pill">{{ stageName(place) }}</text
          ><view class="body-text muted">{{ voteSummary(place) }}</view>
          <view v-if="writable()" class="row"
            ><button
              v-for="choice in voteOptions"
              :key="choice.value"
              :class="{
                primary: place.votes?.[model.state.self.id] === choice.value,
              }"
              @click="
                run(() =>
                  edit(place.id, {
                    votes: { [model.state.self.id]: choice.value },
                  }),
                )
              "
            >
              {{ choice.label }}
            </button></view
          >
          <text v-if="scheduled(place)" class="muted"
            >{{ scheduled(place).date }}
            {{ scheduled(place).time || "时间待定" }}</text
          >
          <view class="row"
            ><button v-if="place.sourceURL" @click="openLink(place.sourceURL)">
              查看来源</button
            ><button v-if="writable()" @click="reserve(place)">
              {{
                scheduled(place)
                  ? "撤回到待规划"
                  : place.reserve
                    ? "放回待规划"
                    : "先放备选"
              }}
            </button></view
          ><view class="row" style="margin-top: 14px"
            ><button @click="openMap(place)">地图</button
            ><button v-if="writable()" @click="placeEvent(place)">
              {{ scheduled(place) ? "调整安排" : "安排进某一天" }}</button
            ><button
              v-if="writable() && routeFilter === 'all' && index > 0"
              @click="move(place, -1)"
            >
              上移</button
            ><button
              v-if="
                writable() &&
                routeFilter === 'all' &&
                index < entries.length - 1
              "
              @click="move(place, 1)"
            >
              下移
            </button></view
          ><view v-if="writable()" class="row" style="margin-top: 10px"
            ><button @click="recordEditor(place)">编辑</button
            ><button class="danger" @click="erase(place.id)">删除</button></view
          ></view
        ></template
      >
      <template v-else-if="feature === 'money'"
        ><view class="card"
          ><text class="muted">共同花费</text
          ><text class="amount">{{ money(total) }}</text
          ><view class="row between"
            ><text class="muted"
              >预算 {{ money(model.state.trip.data.budgetCents) }}</text
            ><button v-if="model.state.self.role === 'owner'" @click="budget">
              设置预算
            </button></view
          ></view
        ><view class="card"
          ><text class="subtitle">AA 结算建议</text
          ><view
            v-for="(transfer, index) in split.transfers"
            :key="index"
            class="item"
            >{{ person(transfer.from) }} 给 {{ person(transfer.to) }}
            {{ money(transfer.amount) }}</view
          ><text v-if="!split.transfers.length" class="muted"
            >目前无需互相补款。</text
          ><text class="muted">按分计算零头，实际转账在线下完成。</text></view
        ><view v-for="expense in entries" :key="expense.id" class="card"
          ><view class="row between"
            ><text class="subtitle">{{ expense.title }}</text
            ><text class="amount">{{ money(expense.amountCents) }}</text></view
          ><text class="muted"
            >{{ person(expense.payBy) }} 垫付 · {{ expense.date }}<br />分摊给
            {{ expense.participants.map(person).join("、") }}</text
          ><view v-if="writable()" class="row"
            ><button @click="recordEditor(expense)">编辑</button
            ><button class="danger" @click="erase(expense.id)">
              删除
            </button></view
          ></view
        ><button @click="exportExpenses">导出账本 CSV</button></template
      >
      <template v-else-if="feature === 'memory'"
        ><view class="card"
          ><text class="muted"
            >{{ model.state.trip.data.startDate }} 至
            {{ model.state.trip.data.endDate }}</text
          ><text class="title">{{ model.state.trip.data.title }}</text
          ><text class="muted"
            >和
            {{ model.state.members.map((m) => m.name).join("、") }} 一起</text
          ><view class="line" /><view
            >打卡 {{ rows("event").filter((e) => e.done).length }} 处 · 共花费
            {{ money(total) }}</view
          ><text class="subtitle" style="margin-top: 22px">走过的地方</text
          ><view
            v-for="event in rows('event').filter((e) => e.done)"
            :key="event.id"
            class="item"
            >{{ event.date }} · {{ event.title }} {{ event.place }}</view
          ><text class="subtitle" style="margin-top: 22px">路上的故事</text
          ><view v-for="note in stories" :key="note.id" class="item"
            ><text>{{ note.title || note.mood || "路上的一刻" }}</text
            ><view class="body-text">{{ note.text }}</view
            ><button v-if="note.file" @click="openAttachment(note.file)">
              查看照片
            </button></view
          ></view
        ><button class="primary wide" @click="exportMemory">
          导出图文回忆册
        </button></template
      >
      <template v-else-if="feature === 'foot'"
        ><view v-for="event in entries" :key="event.id" class="card"
          ><text class="muted">{{ event.date }} {{ event.time }}</text
          ><text class="subtitle">{{ event.title }}</text
          ><text>{{ event.place }}</text></view
        ></template
      >
      <template v-else-if="feature === 'parse'"
        ><view class="notice">{{
          model.capabilities.ai
            ? "提供攻略正文或截图，选择提取地点加入路线。"
            : "截图与正文解析等待模型服务配置。可以先在路线中手动添加地点。"
        }}</view
        ><view class="card"
          ><view class="field"
            ><text class="field-label">原帖链接</text
            ><input v-model="parseURL" /></view
          ><view class="field"
            ><text class="field-label">攻略正文</text
            ><textarea v-model="parseText" maxlength="12000" /></view
          ><button @click="chooseScreenshot">
            {{ screenshot ? "已选截图，可更换" : "选择攻略截图" }}</button
          ><button
            class="primary"
            :disabled="busy || !model.capabilities.ai"
            @click="parse"
          >
            解析攻略
          </button></view
        ><view v-if="parsed" class="card"
          ><text class="subtitle">提取结果</text
          ><view class="body-text">{{ parsed.summary }}</view
          ><view
            v-for="(signal, index) in parsed.adSignals"
            :key="index"
            class="notice"
            >{{ signal }}</view
          ><text class="muted">疑似推广线索供你判断，无法保证是否为广告。</text
          ><view
            v-for="(place, index) in parsed.places"
            :key="index"
            class="item"
            ><text>{{ place.name }} · {{ place.category }}</text
            ><view class="muted">{{ place.address || place.reason }}</view
            ><button v-if="writable()" @click="importPlace(place)">
              加入路线
            </button></view
          ></view
        ></template
      >
      <template v-else-if="feature === 'members'"
        ><view class="card"
          ><view
            v-for="member in model.state.members"
            :key="member.id"
            class="item"
            ><text
              >{{ member.name }} ·
              {{
                member.role === "owner"
                  ? "发起人"
                  : member.role === "viewer"
                    ? "只读"
                    : "可编辑"
              }}</text
            ><view
              v-if="
                model.state.self.role === 'owner' && member.role !== 'owner'
              "
              class="row"
              ><button @click="role(member)">
                {{
                  member.role === "viewer" ? "设为可编辑" : "设为只读"
                }}</button
              ><button class="danger" @click="removeMember(member.id)">
                移除
              </button></view
            ></view
          ><button v-if="writable()" @click="addMember">＋ 添加同行人</button
          ><button
            v-if="model.state.local"
            :disabled="model.publishing"
            @click="run(uploadLocalTrip)"
          >
            上传行程并开启邀请</button
          ><button v-if="model.state.trip.code" @click="invite(false)">
            复制编辑邀请</button
          ><button v-if="model.state.trip.view_code" @click="invite(true)">
            复制只读邀请
          </button></view
        ></template
      >
      <template v-else-if="feature === 'trash'"
        ><view class="card"
          ><text class="muted"
            >最近 100
            条已删除内容。分类与物品需分别恢复。当前内容备份不包含回收站，备份前请先恢复要保留的记录。</text
          ><button @click="refreshTrash">刷新回收站</button
          ><view v-for="row in trashRows" :key="row.id" class="item"
            ><text class="subtitle">{{
              row.data.name || row.data.title || row.data.text || "记录"
            }}</text
            ><text class="muted">{{
              displayTime(row.deletedAt || row.updated_at)
            }}</text
            ><button v-if="writable()" @click="restoreDeleted(row)">
              恢复
            </button></view
          ><text v-if="!trashRows.length" class="muted"
            >这里没有已删除的内容。</text
          ></view
        ></template
      >
      <template v-else-if="feature === 'assistant'"
        ><button class="primary" @click="assistantOpen = true">
          打开旅行助手
        </button></template
      >
      <template v-else
        ><view v-if="feature === 'vault'" class="notice"
          >附件先用密码加密，再保存。密码不会上传，忘记后无法恢复。已打开的附件可离线查看。</view
        ><view v-if="feature === 'reminder'" class="notice"
          >关闭小程序后的提醒，请将事项添加到系统日历。</view
        ><view v-for="entry in entries" :key="entry.id" class="card"
          ><view class="row between"
            ><text class="subtitle"
              >{{ entry.done ? "✓ " : "" }}{{ entry.title || entry.mood }}</text
            ><text class="muted">{{
              displayTime(entry.at) || entry.when?.replace("T", " ")
            }}</text></view
          ><view class="body-text">{{ entry.text || entry.note }}</view
          ><text v-if="entry.location" class="muted">{{ entry.location }}</text
          ><view v-if="entry.file" style="margin-top: 10px"
            ><button @click="openAttachment(entry.file)">
              {{ entry.file.encrypted ? "解密并打开附件" : "查看附件" }} ·
              {{ entry.file.name }}
            </button></view
          ><button
            v-if="feature === 'favorite' && entry.url"
            @click="openLink(entry.url)"
          >
            打开收藏链接</button
          ><view v-if="feature === 'reminder'" class="row"
            ><button @click="addCalendar(entry)">添加到系统日历</button
            ><button
              v-if="writable()"
              @click="run(() => edit(entry.id, { done: !entry.done }))"
            >
              {{ entry.done ? "重新开启" : "已完成" }}
            </button></view
          ><view v-if="writable()" class="row" style="margin-top: 14px"
            ><button @click="recordEditor(entry)">编辑</button
            ><button class="danger" @click="erase(entry.id)">删除</button></view
          ></view
        ></template
      >
      <view
        v-if="
          !entries.length &&
          ![
            'memory',
            'parse',
            'assistant',
            'members',
            'chat',
            'trash',
          ].includes(feature)
        "
        class="empty"
        >这里还没有记录，先添加第一条吧。</view
      >
    </template>
    <RecordEditor
      :open="editor.open"
      :title="editor.title"
      :fields="editor.fields"
      :initial="editor.initial"
      :attachment="editor.attachment"
      :on-save="editor.save"
      @close="editor.open = false"
    /><AssistantDrawer v-model:open="assistantOpen" /><BottomNav />
  </view>
</template>
<script setup>
import { ref, reactive, computed } from "vue";
import { onLoad, onPullDownRefresh } from "@dcloudio/uni-app";
import {
  model,
  rows,
  person,
  writable,
  notify,
  add,
  edit,
  remove,
  settings,
  members,
  request,
  sync,
  planPlace,
  getTrash,
  restoreRecord,
} from "../../api.js";
import {
  chooseFile,
  upload,
  getFile,
  saveDocument,
  exportText,
  screenshotBase64,
  uploadLocalTrip,
} from "../../files.js";
import { settlement } from "../../../../shared.js";
import {
  placeStage,
  parsePlaceLines,
  eventTiming,
} from "../../../../planner.js";
import BottomNav from "../../components/BottomNav.vue";
import StatusNotice from "../../components/StatusNotice.vue";
import RecordEditor from "../../components/RecordEditor.vue";
import AssistantDrawer from "../../components/AssistantDrawer.vue";
const feature = ref("chat"),
  message = ref(""),
  busy = ref(false),
  assistantOpen = ref(false),
  parseText = ref(""),
  parseURL = ref(""),
  screenshot = ref(null),
  parsed = ref(null);
const routeFilter = ref("all"),
  batchPreview = ref([]),
  batchSelected = ref([]),
  trashRows = ref([]);
const routeStages = [
  { value: "all", label: "全部" },
  { value: "pending", label: "待规划" },
  { value: "planned", label: "已安排" },
  { value: "reserve", label: "备选" },
];
const voteOptions = [
  { value: "want", label: "想去" },
  { value: "maybe", label: "都可以" },
  { value: "skip", label: "这次不去" },
];
const scheduled = (place) =>
  rows("event").find((e) => e.sourcePlaceId === place.id);
const stageName = (place) =>
  routeStages.find((s) => s.value === placeStage(place, rows("event")))?.label;
const voteSummary = (place) =>
  model.state.members
    .filter((m) => place.votes?.[m.id])
    .map(
      (m) =>
        m.name +
        "：" +
        (voteOptions.find((c) => c.value === place.votes[m.id])?.label ||
          "待填写"),
    )
    .join("、") || "同行人还没有填写想法";
const uniHome = () => uni.reLaunch({ url: "/pages/home/index" });
const editor = reactive({
  open: false,
  title: "",
  fields: [],
  initial: {},
  save: null,
  attachment: "",
});
const titles = {
  chat: "一起聊聊安排",
  route: "路线与想去的地方",
  money: "共同账本",
  note: "旅途随记",
  diary: "旅行日记",
  vault: "证件与票据",
  reminder: "行程提醒",
  favorite: "收藏夹",
  foot: "我的足迹",
  memory: "总结与回忆",
  parse: "拆解旅行攻略",
  members: "同行人与权限",
  assistant: "旅行助手",
  trash: "回收站",
};
const kind = computed(
  () =>
    ({ route: "place", money: "expense", foot: "event", chat: "message" })[
      feature.value
    ] || feature.value,
);
const editableKind = computed(() =>
  [
    "place",
    "expense",
    "note",
    "diary",
    "vault",
    "reminder",
    "favorite",
  ].includes(kind.value),
);
const entries = computed(() => {
  const list = rows(kind.value);
  if (feature.value === "foot") return list.filter((e) => e.done);
  if (feature.value === "route")
    return list
      .sort((a, b) => (a.order || 0) - (b.order || 0))
      .filter(
        (p) =>
          routeFilter.value === "all" ||
          placeStage(p, rows("event")) === routeFilter.value,
      );
  if (feature.value === "chat")
    return list.sort((a, b) => (a.at || "").localeCompare(b.at || ""));
  return list;
});
const stories = computed(() => [...rows("note"), ...rows("diary")]);
const total = computed(() =>
  rows("expense").reduce((sum, e) => sum + e.amountCents, 0),
);
const split = computed(() =>
  settlement(model.state?.members || [], rows("expense")),
);
const markers = computed(() =>
  rows("place")
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng))
    .map((p, index) => ({
      id: index,
      latitude: p.lat,
      longitude: p.lng,
      title: p.name,
      callout: { content: p.name, display: "BYCLICK" },
    })),
);
const polyline = computed(() => [
  {
    points: markers.value.map((m) => ({
      latitude: m.latitude,
      longitude: m.longitude,
    })),
    color: "#346b52",
    width: 4,
  },
]);
const money = (value) => "¥" + (Number(value || 0) / 100).toFixed(2);
const displayTime = (value) => (value ? new Date(value).toLocaleString() : "");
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
const options = (values) => values.map((value) => ({ value, label: value }));
const f = (key, label, type = "text", required = false, choices = []) => ({
  key,
  label,
  type,
  required,
  options: choices,
});
function show(title, fields, initial, save, attachment = "") {
  Object.assign(editor, {
    title,
    fields,
    initial,
    save,
    attachment,
    open: true,
  });
}
async function run(fn) {
  try {
    await fn();
  } catch (e) {
    notify(e.message);
  }
}
function recordEditor(record, preset = {}) {
  const value = record || preset,
    type = kind.value,
    people = (model.state?.members || [])
      .filter((m) => m.role !== "viewer")
      .map((m) => ({ value: m.id, label: m.name }));
  const schemas = {
    place: [
      f("name", "地点名称", "text", true),
      f(
        "category",
        "类型",
        "select",
        false,
        options(["景点", "美食", "住宿", "交通"]),
      ),
      f("address", "地址或搜索词"),
      f("sourceURL", "来源链接（可选）"),
      f("lat", "纬度（可选）"),
      f("lng", "经度（可选）"),
      f("note", "备注", "textarea"),
    ],
    expense: [
      f("title", "花费内容", "text", true),
      f("amount", "金额（元）", "number", true),
      f(
        "category",
        "分类",
        "select",
        false,
        options(["餐饮", "住宿", "交通", "门票", "购物", "其他"]),
      ),
      f("payBy", "谁先垫付", "select", true, people),
      f("participants", "参与分摊成员", "checks", false, people),
      f("date", "日期", "date", true),
    ],
    note: [
      f("title", "标题（可选）"),
      f(
        "mood",
        "心情",
        "select",
        false,
        options(["开心", "悠闲", "惊喜", "有点累", "不太顺利"]),
      ),
      f("text", "想记下的话", "textarea", true),
      f("location", "地点（可选）"),
    ],
    diary: [
      f("title", "日记标题", "text", true),
      f("text", "日记内容", "textarea", true),
      f("location", "地点（可选）"),
    ],
    reminder: [
      f("title", "提醒事项", "text", true),
      f("date", "日期", "date", true),
      f("time", "时间", "time", true),
    ],
    favorite: [
      f("title", "收藏名称", "text", true),
      f("url", "链接（可选）"),
      f("note", "备注", "textarea"),
    ],
    vault: [
      f("title", "票据名称", "text", true),
      f(
        "category",
        "类型",
        "select",
        false,
        options(["订单", "车票", "机票", "门票", "证件", "其他"]),
      ),
      f("note", "备注（勿填证件号码）", "textarea"),
      f("password", "新附件密码（至少八位）", "password"),
    ],
  };
  const initial = {
    date: day(),
    time: "09:00",
    mood: "开心",
    category: type === "place" ? "景点" : type === "expense" ? "餐饮" : "订单",
    payBy: model.state.self.id,
    participants: people.map((p) => p.value),
    ...value,
    amount: value.amountCents ? value.amountCents / 100 : "",
  };
  if (type === "reminder" && value.when) {
    initial.date = value.when.slice(0, 10);
    initial.time = value.when.slice(11, 16);
  }
  show(
    (record ? "编辑" : "添加") + (titles[feature.value] || "记录"),
    schemas[type],
    initial,
    async (form, file) => {
      let next = Object.fromEntries(
        schemas[type]
          .filter((field) => field.key !== "password")
          .map((field) => [field.key, form[field.key]]),
      );
      if (type === "place") {
        if (
          (form.lat !== "" && form.lat !== undefined) ||
          (form.lng !== "" && form.lng !== undefined)
        ) {
          next.lat = Number(form.lat);
          next.lng = Number(form.lng);
          if (
            !Number.isFinite(next.lat) ||
            !Number.isFinite(next.lng) ||
            Math.abs(next.lat) > 90 ||
            Math.abs(next.lng) > 180
          )
            throw Error("坐标不正确");
        } else {
          next.lat = record ? null : undefined;
          next.lng = record ? null : undefined;
        }
        next.order = value.order ?? rows("place").length;
      }
      if (type === "expense") {
        next.amountCents = Math.round(Number(form.amount) * 100);
        delete next.amount;
        if (
          !Number.isSafeInteger(next.amountCents) ||
          next.amountCents <= 0 ||
          next.amountCents >= 100000000 ||
          !form.participants?.length
        )
          throw Error("请输入有效金额并选择分摊成员");
      }
      if (type === "reminder") {
        next = {
          title: form.title,
          when: form.date + "T" + form.time,
          done: value.done || false,
          memberId: model.state.self.id,
        };
      }
      if (["note", "diary"].includes(type)) {
        next.at = value.at || new Date().toISOString();
        next.memberId = value.memberId || model.state.self.id;
      }
      if (["note", "diary", "vault"].includes(type)) {
        if (type === "vault" && !file && !value.file)
          throw Error("请选择票据附件");
        if (type === "vault" && file && String(form.password || "").length < 8)
          throw Error("附件密码至少八位");
        next.file = file
          ? await upload(file, type === "vault" ? form.password : undefined)
          : value.file || null;
      }
      if (record) await edit(record.id, next);
      else await add(type, next);
    },
    ["note", "diary"].includes(type) ? "photo" : type === "vault" ? "file" : "",
  );
}
function erase(id) {
  uni.showModal({
    title: "删除记录",
    content: "确定删除这条内容？",
    success: (r) => {
      if (r.confirm) run(() => remove(id));
    },
  });
}
async function send() {
  if (!message.value.trim()) return;
  busy.value = true;
  try {
    await add("message", {
      text: message.value.trim(),
      memberId: model.state.self.id,
      at: new Date().toISOString(),
    });
    message.value = "";
  } catch (e) {
    notify(e.message);
  } finally {
    busy.value = false;
  }
}
function eventForm(initial, save) {
  show(
    "加入行程",
    [
      f("title", "安排名称", "text", true),
      f("date", "日期", "date", true),
      f("time", "时间", "time"),
      f("durationMins", "停留时长（分钟）", "number", true),
      f("bufferMins", "之后预留时间（分钟）", "number"),
      f("place", "地点"),
      f(
        "type",
        "类型",
        "select",
        false,
        options(["游玩", "交通", "美食", "住宿"]),
      ),
    ],
    {
      date: model.state.trip.data.startDate || day(),
      time: "09:00",
      durationMins: 60,
      bufferMins: 0,
      type: "游玩",
      ...initial,
    },
    (value) => save({ ...value, ...eventTiming(value) }),
  );
}
function batchPlaces() {
  show(
    "批量整理地点",
    [
      f("sourceURL", "来源链接（可选）"),
      f("lines", "地点清单，每行一个；地址可用 ｜ 分隔", "textarea", true),
    ],
    {},
    (value) => {
      batchPreview.value = parsePlaceLines(value.lines, value.sourceURL || "");
      batchSelected.value = batchPreview.value.map((_, index) => String(index));
    },
  );
}
async function addBatch() {
  if (!batchSelected.value.length) {
    notify("请至少选择一个地点");
    return;
  }
  busy.value = true;
  try {
    let count = 0;
    for (const index of batchSelected.value) {
      const value = batchPreview.value[Number(index)];
      if (
        rows("place").some(
          (p) => p.name === value.name && p.address === value.address,
        )
      )
        continue;
      await add("place", { ...value, order: rows("place").length });
      count++;
    }
    batchPreview.value = [];
    routeFilter.value = "pending";
    notify("已加入 " + count + " 个地点，重复内容已跳过");
  } catch (error) {
    notify(error.message);
  } finally {
    busy.value = false;
  }
}
function reserve(place) {
  const event = scheduled(place);
  if (!event) {
    run(() => edit(place.id, { reserve: !place.reserve }));
    return;
  }
  uni.showModal({
    title: "撤回时间安排",
    content: "只撤回安排，地点仍保留在待规划列表。",
    success: (result) => {
      if (result.confirm)
        run(async () => {
          await remove(event.id);
          await edit(place.id, { reserve: false });
        });
    },
  });
}
async function refreshTrash() {
  await run(async () => {
    const tripId = model.state.trip.id,
      result = await getTrash();
    if (model.state?.trip.id === tripId) trashRows.value = result;
  });
}
function restoreDeleted(row) {
  uni.showModal({
    title: "恢复内容",
    content: "恢复这条记录？分类内的物品需要分别恢复。",
    success: (result) => {
      if (result.confirm)
        run(async () => {
          await restoreRecord(row.id, row.version);
          await refreshTrash();
          notify("已恢复");
        });
    },
  });
}
function decide(message) {
  eventForm(
    {
      title: message.text.slice(0, 100),
      type: /吃|饭/.test(message.text)
        ? "美食"
        : /住|酒店/.test(message.text)
          ? "住宿"
          : "游玩",
    },
    async (value) => {
      await add("event", { ...value, done: false });
      await edit(message.id, { decision: value.title });
    },
  );
}
function placeEvent(place) {
  eventForm(
    {
      ...scheduled(place),
      title: place.name,
      place: place.address || place.name,
      type:
        place.category === "美食"
          ? "美食"
          : place.category === "住宿"
            ? "住宿"
            : "游玩",
    },
    (value) => planPlace(place.id, value),
  );
}
async function move(place, direction) {
  await run(async () => {
    const list = rows("place").sort((a, b) => (a.order || 0) - (b.order || 0)),
      index = list.findIndex((p) => p.id === place.id),
      other = index + direction;
    [list[index], list[other]] = [list[other], list[index]];
    for (let i = 0; i < list.length; i++) await edit(list[i].id, { order: i });
  });
}
function openLink(url) {
  if (!/^https?:\/\//i.test(url)) {
    notify("链接格式不正确");
    return;
  }
  // #ifdef H5
  window.open(url, "_blank", "noopener");
  // #endif
  // #ifdef MP-WEIXIN
  uni.setClipboardData({ data: url });
  // #endif
}
function openMap(place) {
  // #ifdef MP-WEIXIN
  if (Number.isFinite(place.lat) && Number.isFinite(place.lng)) {
    uni.openLocation({
      latitude: place.lat,
      longitude: place.lng,
      name: place.name,
      address: place.address,
    });
    return;
  }
  uni.showModal({
    title: "补充地点坐标",
    content: "请先在编辑地点中填写纬度、经度，以打开微信地图。",
    showCancel: false,
  });
  // #endif
  // #ifdef H5
  openLink(
    "https://www.google.com/maps/search/?api=1&query=" +
      encodeURIComponent(place.address || place.name),
  );
  // #endif
}
function budget() {
  show(
    "设置共同预算",
    [f("amount", "预算（元）", "number", true)],
    { amount: (model.state.trip.data.budgetCents || 0) / 100 },
    (value) =>
      settings({ budgetCents: Math.round(Number(value.amount) * 100) }),
  );
}
async function openAttachment(info) {
  if (info.encrypted) {
    show(
      "解密附件",
      [f("password", "输入保存时设置的密码", "password", true)],
      {},
      async (value) => {
        const bytes = await getFile(info, value.password);
        await saveDocument(bytes, info.name, info.mime);
      },
    );
    return;
  }
  await run(async () => {
    const bytes = await getFile(info);
    await saveDocument(bytes, info.name, info.mime);
  });
}
async function locateNote() {
  try {
    const point = await uni.getLocation({ type: "gcj02" });
    recordEditor(null, {
      location: point.latitude.toFixed(5) + ", " + point.longitude.toFixed(5),
    });
  } catch {
    notify("未获得定位权限，可以自行填写地点");
  }
}
async function chooseLocation() {
  try {
    const point = await uni.chooseLocation();
    recordEditor(null, {
      name: point.name,
      address: point.address,
      lat: point.latitude,
      lng: point.longitude,
    });
  } catch {
    notify("未选择位置，可以手动添加地点");
  }
}
function addMember() {
  show("添加同行人", [f("name", "姓名或昵称", "text", true)], {}, (value) =>
    members("POST", value),
  );
}
async function role(member) {
  await run(() =>
    members(
      "PATCH",
      { role: member.role === "viewer" ? "editor" : "viewer" },
      member.id,
    ),
  );
}
function removeMember(id) {
  uni.showModal({
    title: "移除成员",
    content: "移除后将取消此人的行程访问权限。",
    success: (r) => {
      if (r.confirm) run(() => members("DELETE", {}, id));
    },
  });
}
function invite(readonly) {
  const code = readonly ? model.state.trip.view_code : model.state.trip.code;
  uni.setClipboardData({
    data:
      "https://jennifer-qj.github.io/tripmate/?trip=" +
      code +
      "\n" +
      (readonly ? "只读邀请码 " : "编辑邀请码 ") +
      code,
  });
}
function exportExpenses() {
  const cell = (value) =>
    '"' +
    String(value ?? "")
      .replace(/"/g, '""')
      .replace(/^[=+@-]/, "'$&") +
    '"';
  const list = [
    ["日期", "内容", "金额（元）", "垫付人", "分摊成员"],
    ...rows("expense").map((e) => [
      e.date,
      e.title,
      (e.amountCents / 100).toFixed(2),
      person(e.payBy),
      e.participants.map(person).join("、"),
    ]),
  ];
  return run(() =>
    exportText(
      "\ufeff" + list.map((row) => row.map(cell).join(",")).join("\r\n"),
      "Tripmate-账本.csv",
      "text/csv",
    ),
  );
}
const escape = (value) =>
  String(value || "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
async function exportMemory() {
  await run(async () => {
    const trip = model.state.trip.data;
    let html =
      '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>' +
      escape(trip.title) +
      "</title><style>body{font-family:system-ui;max-width:760px;margin:32px auto;padding:20px;line-height:1.9;color:#243b32}img{max-width:100%}article{margin-top:24px}</style><h1>" +
      escape(trip.title) +
      "</h1><p>" +
      escape(trip.place) +
      " · " +
      escape(trip.startDate) +
      " 至 " +
      escape(trip.endDate) +
      "</p><p>共同花费 " +
      money(total.value) +
      "</p>";
    for (const event of rows("event").filter((e) => e.done))
      html += "<p>" + escape(event.date) + " · " + escape(event.title) + "</p>";
    for (const note of stories.value) {
      html +=
        "<article><h2>" +
        escape(note.title || note.mood || "随记") +
        "</h2><p>" +
        escape(note.text).replace(/\n/g, "<br>") +
        "</p>";
      if (
        note.file &&
        !note.file.encrypted &&
        note.file.mime?.startsWith("image/")
      ) {
        try {
          const bytes = await getFile(note.file);
          html +=
            '<img alt="旅行照片" src="data:' +
            note.file.mime +
            ";base64," +
            uni.arrayBufferToBase64(
              bytes.buffer.slice(
                bytes.byteOffset,
                bytes.byteOffset + bytes.byteLength,
              ),
            ) +
            '">';
        } catch {
          html += "<p>此照片暂时无法载入</p>";
        }
      }
      html += "</article>";
    }
    await exportText(html + "</html>", "Tripmate-回忆册.html", "text/html");
  });
}
function addCalendar(entry) {
  // #ifdef MP-WEIXIN
  if (!wx.canIUse("addPhoneCalendar")) {
    notify("当前微信版本不支持，请在网页版导出日历");
    return;
  }
  wx.addPhoneCalendar({
    title: entry.title,
    startTime: Math.floor(new Date(entry.when).getTime() / 1000),
    remind: true,
    remindOffset: 0,
    success: () => notify("已添加到系统日历"),
    fail: () => notify("未获得日历授权"),
  });
  // #endif
  // #ifdef H5
  const stamp = new Date(entry.when)
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
  const title = entry.title
    .replace(/[\r\n]/g, " ")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
  exportText(
    "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:" +
      entry.id +
      "@tripmate\r\nDTSTART:" +
      stamp +
      "\r\nSUMMARY:" +
      title +
      "\r\nEND:VEVENT\r\nEND:VCALENDAR",
    "Tripmate-提醒.ics",
    "text/calendar",
  );
  // #endif
}
async function chooseScreenshot() {
  try {
    screenshot.value = await chooseFile(true);
  } catch (e) {
    notify(e.message);
  }
}
async function parse() {
  if (model.state.local) {
    notify("请先上传当前行程，再解析攻略");
    return;
  }
  if (!parseText.value.trim() && !screenshot.value) {
    notify("请提供正文或截图");
    return;
  }
  busy.value = true;
  try {
    const image = screenshot.value
      ? await screenshotBase64(screenshot.value)
      : undefined;
    const result = await request(
      "/trips/" + model.state.trip.id + "/ai",
      "POST",
      {
        mode: "parse",
        question:
          "来源链接：" + parseURL.value + "\n攻略正文：" + parseText.value,
        image,
      },
    );
    parsed.value = JSON.parse(
      result.answer.replace(/^\x60\x60\x60(?:json)?\s*|\x60\x60\x60$/g, ""),
    );
    if (!Array.isArray(parsed.value.places)) throw Error("解析结果缺少地点");
  } catch (e) {
    notify(e.message);
  } finally {
    busy.value = false;
  }
}
async function importPlace(place) {
  await run(() =>
    add("place", {
      name: place.name,
      address: place.address || "",
      category: place.category || "景点",
      note: place.reason || "",
      order: rows("place").length,
    }),
  );
  notify("已加入路线");
}
onLoad((query) => {
  feature.value = titles[query.feature] ? query.feature : "chat";
  if (feature.value === "assistant") assistantOpen.value = true;
  if (feature.value === "trash" && model.state) refreshTrash();
});
onPullDownRefresh(async () => {
  await sync();
  if (feature.value === "trash") await refreshTrash();
  uni.stopPullDownRefresh();
});
</script>
<style scoped>
.chat-item {
  padding: 16px 0;
  border-bottom: 1px solid #dce5dc;
}
.chat-item:last-child {
  border-bottom: none;
}
.amount {
  display: block;
  margin: 8px 0;
}
.body-text {
  margin: 10px 0;
}
.notice {
  margin-top: 8px;
}
</style>
