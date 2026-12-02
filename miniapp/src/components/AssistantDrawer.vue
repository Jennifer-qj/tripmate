<template>
  <view v-if="open" class="backdrop" @click="$emit('update:open', false)"
    ><view class="drawer" @click.stop
      ><view class="row between"
        ><text class="subtitle">旅行助手</text
        ><button @click="$emit('update:open', false)">关闭</button></view
      ><view class="notice">{{
        model.capabilities.ai
          ? "AI 问答会参考当前行程。"
          : "AI 问答等待配置。下面的行程工具可直接使用。"
      }}</view
      ><view class="row"
        ><button @click="calculate">计算分账</button
        ><button @click="missing">常用物品查漏</button
        ><button @click="plan">生成行程草案</button></view
      ><scroll-view class="history" scroll-y
        ><view
          v-for="(message, index) in messages"
          :key="index"
          class="bubble body-text"
          >{{ message }}</view
        ><view v-if="draft.length" class="bubble"
          ><text class="muted"
            >按地点顺序生成，尚未核算真实交通耗时和营业时间。</text
          ><view
            v-for="event in draft"
            :key="event.title + event.date"
            class="item"
            >{{ event.date }} {{ event.time }} · {{ event.title }}</view
          ><button v-if="writable()" :disabled="busy" @click="applyPlan">
            加入时间线
          </button></view
        ></scroll-view
      ><view class="question">
        <textarea
          v-model="question"
          placeholder="问问这趟旅行"
          maxlength="5000"
        /><button
          class="primary"
          :disabled="busy || !model.capabilities.ai"
          @click="ask"
        >
          发送
        </button></view
      ></view
    ></view
  >
</template>
<script setup>
import { ref } from "vue";
import { model, rows, person, request, add, notify, writable } from "../api.js";
import {
  settlement,
  packingSuggestions,
  scheduleDraft,
} from "../../../shared.js";
defineProps({ open: Boolean });
defineEmits(["update:open"]);
const messages = ref([]),
  question = ref(""),
  busy = ref(false),
  draft = ref([]);
const ready = () => {
  if (!model.state) {
    notify("请先创建或加入一次旅行");
    return false;
  }
  return true;
};
function calculate() {
  if (!ready()) return;
  const expenses = rows("expense"),
    sum = expenses.reduce((n, e) => n + e.amountCents, 0);
  const result = settlement(model.state.members, expenses);
  messages.value.push(
    "账本计算结果\n共同花费 ¥" +
      (sum / 100).toFixed(2) +
      "\n" +
      (result.transfers
        .map(
          (t) =>
            person(t.from) +
            " 给 " +
            person(t.to) +
            " ¥" +
            (t.amount / 100).toFixed(2),
        )
        .join("\n") || "目前无需互相补款。"),
  );
}
function missing() {
  if (!ready()) return;
  const names = packingSuggestions(model.state.trip.data, model.state.records);
  messages.value.push(
    names.length
      ? "常用清单查漏，建议补充：" + names.join("、")
      : "常用项目已经列上了。请继续按个人需要检查。",
  );
}
function plan() {
  if (!ready()) return;
  draft.value = scheduleDraft(model.state.trip.data, model.state.records);
  if (!draft.value.length) notify("请先填写日期，并在路线中加入地点");
}
async function applyPlan() {
  busy.value = true;
  try {
    for (const event of draft.value) {
      if (
        !rows("event").some(
          (e) => e.title === event.title && e.date === event.date,
        )
      )
        await add("event", event);
    }
    draft.value = [];
    notify("已加入时间线");
  } catch (e) {
    notify(e.message);
  } finally {
    busy.value = false;
  }
}
async function ask() {
  if (!ready() || !question.value.trim()) return;
  busy.value = true;
  const text = question.value.trim();
  messages.value.push("我：" + text);
  question.value = "";
  try {
    if (model.state.local)
      throw Error(
        "请先上传当前本机行程，再使用云端 AI；分账、查漏和行程草案可以直接使用。",
      );
    const result = await request(
      "/trips/" + model.state.trip.id + "/ai",
      "POST",
      { question: text },
    );
    messages.value.push(result.answer);
  } catch (e) {
    messages.value.push(e.message);
  } finally {
    busy.value = false;
  }
}
</script>
<style scoped>
.backdrop {
  position: fixed;
  inset: 0;
  background: #243b3255;
  z-index: 70;
  display: flex;
  justify-content: flex-end;
}
.drawer {
  width: 94%;
  max-width: 440px;
  background: white;
  padding: 24px 20px calc(20px + env(safe-area-inset-bottom));
  display: flex;
  flex-direction: column;
  height: 100vh;
  box-sizing: border-box;
}
.history {
  flex: 1;
  height: 0;
  min-height: 80px;
  margin-top: 16px;
}
.bubble {
  padding: 16px;
  background: #eef4eb;
  border-radius: 14px;
  margin-bottom: 12px;
  font-size: 15px;
}
.question {
  display: flex;
  align-items: flex-end;
  gap: 10px;
  margin-top: 14px;
}
.question textarea {
  height: 80px;
  min-height: 80px;
  flex: 1;
}
.row button {
  font-size: 13px;
}
</style>
