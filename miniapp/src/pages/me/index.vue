<template>
  <view class="page"
    ><StatusNotice /><text class="title">我的旅行空间</text
    ><view class="card"
      ><text class="subtitle">{{
        model.auth?.user.name || "还没加入旅行"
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
        ><text>{{ trip.title }}</text
        ><button @click="open(trip.id)">打开</button></view
      ><button @click="home">新建或加入行程</button></view
    ><view class="card stack"
      ><text class="subtitle">数据与身份</text
      ><button @click="tool('members')">同行人与权限</button
      ><button @click="backup">导出当前行程备份</button
      ><button @click="sync">立即同步</button
      ><text class="muted"
        >离线时保留已打开的行程；关闭小程序后，提醒请使用系统日历。</text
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
import { exportText } from "../../files.js";
import BottomNav from "../../components/BottomNav.vue";
import StatusNotice from "../../components/StatusNotice.vue";
const trips = ref(knownTrips());
const shortcuts = [
  { key: "foot", label: "足迹" },
  { key: "favorite", label: "收藏" },
  { key: "diary", label: "旅行日记" },
  { key: "memory", label: "总结回忆" },
  { key: "reminder", label: "行程提醒" },
  { key: "vault", label: "证件票据" },
];
const tool = (feature) =>
  uni.navigateTo({ url: "/pages/tools/index?feature=" + feature });
const home = () => uni.reLaunch({ url: "/pages/home/index" });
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
    await exportText(
      JSON.stringify(
        {
          format: "tripmate-v3",
          exportedAt: new Date().toISOString(),
          state: model.state,
        },
        null,
        2,
      ),
      "Tripmate-备份.json",
      "application/json",
    );
  } catch (e) {
    notify(e.message);
  }
}
onShow(async () => {
  trips.value = knownTrips();
  if (model.auth) {
    try {
      trips.value = (await request("/trips")).trips.map((t) => ({
        id: t.id,
        title: t.data.title,
      }));
    } catch {}
  }
});
</script>
