<template>
  <view class="page"
    ><StatusNotice /><text class="title">我的旅行空间</text
    ><view class="card"
      ><text class="subtitle">{{
        model.state?.self.name || model.auth?.user.name || "还没加入旅行"
      }}</text
      ><text class="muted">{{
        model.state?.trip.data.title || "先创建或加入一次旅行"
      }}</text
      ><view class="grid-menu" style="margin-top: 20px"
        ><button
          v-for="entry in shortcuts"
          :key="entry.key"
          @click="tool(entry.key)"
        >
          {{ entry.label }}
        </button></view
      ></view
    ><view class="card"
      ><text class="subtitle">我的行程</text
      ><view v-for="trip in trips" :key="trip.id" class="item row between"
        ><text>{{ trip.title }}{{ trip.local ? " · 本机" : "" }}</text
        ><button @click="open(trip.id)">打开</button></view
      ><button @click="newTrip">新建或加入行程</button></view
    ><view class="card stack"
      ><text class="subtitle">数据与身份</text
      ><button @click="tool('members')">同行人与权限</button
      ><button @click="tool('trash')">回收站</button
      ><button :disabled="busy" @click="backup">导出完整备份（含附件）</button
      ><button :disabled="busy" @click="restore">从备份恢复</button
      ><button
        v-if="model.state?.local"
        :disabled="busy || model.publishing"
        @click="publish"
      >
        上传为云端行程</button
      ><button v-else @click="sync">立即同步</button
      ><text class="muted"
        >本机行程需上传后才能邀请同行人。完整备份包含照片和加密票据，票据仍需原密码；单份备份的附件总量限
        40MB。关闭小程序后，提醒请使用系统日历。</text
      ><text class="muted"
        >微信登录
        {{ model.capabilities.wechat ? "已配置" : "等待 AppID 配置" }} · AI
        {{ model.capabilities.ai ? "已配置" : "等待模型服务配置" }}</text
      ></view
    ><BottomNav active="me"
  /></view>
</template>
<script setup>
import { ref } from "vue";
import { onShow } from "@dcloudio/uni-app";
import {
  model,
  knownTrips,
  request,
  openTrip,
  notify,
  sync,
} from "../../api.js";
import {
  exportText,
  exportCompleteBackup,
  restoreFromBackup,
  chooseFile,
  uploadLocalTrip,
} from "../../files.js";
import BottomNav from "../../components/BottomNav.vue";
import StatusNotice from "../../components/StatusNotice.vue";
const trips = ref(knownTrips());
const busy = ref(false);
const shortcuts = [
  { key: "foot", label: "足迹" },
  { key: "favorite", label: "收藏" },
  { key: "diary", label: "旅行日记" },
  { key: "memory", label: "旅行回忆册" },
  { key: "reminder", label: "行程提醒" },
  { key: "vault", label: "证件票据" },
];
const tool = (feature) =>
  uni.navigateTo({ url: "/pages/tools/index?feature=" + feature });
const home = () => uni.reLaunch({ url: "/pages/home/index" });
const newTrip = () => uni.reLaunch({ url: "/pages/home/index?new=1" });
async function open(id) {
  try {
    await openTrip(id);
    home();
  } catch (e) {
    notify(e.message);
  }
}
async function backup() {
  if (!model.state) {
    notify("请先加入旅行");
    return;
  }
  try {
    busy.value = true;
    await exportText(
      await exportCompleteBackup(),
      "Tripmate-备份.json",
      "application/json",
    );
  } catch (e) {
    notify(e.message);
  } finally {
    busy.value = false;
  }
}
async function restore() {
  busy.value = true;
  try {
    const file = await chooseFile(false, true);
    if (!file) return;
    const warning = await restoreFromBackup(file);
    trips.value = knownTrips();
    if (warning)
      uni.showModal({
        title: "记录已恢复，附件需补充",
        content: warning,
        showCancel: false,
      });
    else notify("已恢复为新的本机行程，原行程保留");
  } catch (e) {
    notify(e.message || "未选择备份文件");
  } finally {
    busy.value = false;
  }
}
async function publish() {
  busy.value = true;
  try {
    await uploadLocalTrip();
    trips.value = knownTrips();
    notify("行程已上传，可以邀请同行人");
  } catch (e) {
    notify(e.message);
  } finally {
    busy.value = false;
  }
}
onShow(async () => {
  trips.value = knownTrips();
  if (model.auth) {
    try {
      const remote = (await request("/trips")).trips.map((t) => ({
        id: t.id,
        title: t.data.title,
      }));
      trips.value = [
        ...knownTrips().filter((t) => !remote.some((r) => r.id === t.id)),
        ...remote,
      ];
    } catch {}
  }
});
</script>
