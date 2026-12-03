<template>
  <view class="nav"
    ><button
      v-for="tab in tabs"
      :key="tab.key"
      :class="{ active: active === tab.key, plus: tab.key === 'panel' }"
      @click="go(tab.key)"
    >
      <text class="symbol">{{ tab.icon }}</text
      ><text v-if="tab.key !== 'panel'">{{ tab.label }}</text>
    </button></view
  >
  <view v-if="expanded" class="panel-mask" @click="expanded = false"
    ><view class="panel" @click.stop
      ><view class="row between"
        ><text class="subtitle">这趟旅行，想做什么？</text
        ><button @click="expanded = false">关闭</button></view
      ><view class="grid-menu"
        ><button
          v-for="feature in features"
          :key="feature.key"
          @click="tool(feature.key)"
        >
          {{ feature.label }}
        </button></view
      ></view
    ></view
  >
  <button class="assistant" @click="tool('assistant')">旅行助手</button>
  <AssistantDrawer v-model:open="assistantOpen" />
</template>
<script setup>
import { ref } from "vue";
import AssistantDrawer from "./AssistantDrawer.vue";
defineProps({ active: String });
const expanded = ref(false);
const assistantOpen = ref(false);
const tabs = [
  { key: "home", label: "行程", icon: "◷" },
  { key: "list", label: "清单", icon: "☷" },
  { key: "panel", icon: "＋" },
  { key: "square", label: "广场", icon: "◎" },
  { key: "me", label: "我的", icon: "☻" },
];
const features = [
  { key: "chat", label: "群聊" },
  { key: "assistant", label: "旅行助手" },
  { key: "route", label: "路线" },
  { key: "parse", label: "拆攻略" },
  { key: "note", label: "随记" },
  { key: "money", label: "账本" },
  { key: "vault", label: "证件票据" },
  { key: "reminder", label: "提醒" },
  { key: "diary", label: "旅行日记" },
  { key: "foot", label: "足迹" },
  { key: "favorite", label: "收藏" },
  { key: "memory", label: "旅行回忆册" },
  { key: "trash", label: "回收站" },
];
function go(key) {
  if (key === "panel") {
    expanded.value = true;
    return;
  }
  uni.reLaunch({ url: "/pages/" + key + "/index" });
}
function tool(key) {
  expanded.value = false;
  if (key === "assistant") {
    assistantOpen.value = true;
    return;
  }
  uni.navigateTo({ url: "/pages/tools/index?feature=" + key });
}
</script>
<style scoped>
.nav {
  position: fixed;
  bottom: 0;
  left: 0;
  right: 0;
  display: flex;
  justify-content: space-around;
  align-items: center;
  background: #ffffffed;
  border-top: 1px solid #dce5dc;
  padding: 10px 12px calc(10px + env(safe-area-inset-bottom));
  z-index: 30;
}
.nav button {
  font-size: 13px;
  background: transparent;
  line-height: 1.5;
  padding: 4px 13px;
  color: #63766e;
}
.nav button.active {
  color: #346b52;
  background: #e7f0e9;
}
.symbol {
  display: block;
  font-size: 23px;
}
.nav button.plus {
  border-radius: 50%;
  background: #346b52;
  color: white;
  width: 48px;
  height: 48px;
  line-height: 36px;
}
.panel-mask {
  position: fixed;
  inset: 0;
  background: #243b3266;
  z-index: 50;
  display: flex;
  align-items: flex-end;
}
.panel {
  background: white;
  width: 100%;
  padding: 24px 20px 40px;
  border-radius: 24px 24px 0 0;
}
.assistant {
  position: fixed;
  right: 18px;
  bottom: 110px;
  background: #f1d4c0;
  font-size: 13px;
  z-index: 20;
}
</style>
