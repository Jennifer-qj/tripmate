<template>
  <view class="page"
    ><StatusNotice /><template v-if="model.state"
      ><view class="row between" style="margin-bottom: 18px"
        ><text class="title">共享清单</text
        ><button v-if="writable()" class="primary" @click="itemEditor()">
          ＋ 物品
        </button></view
      >
      <view class="row" style="margin-bottom: 18px"
        ><button @click="filter = 'all'">全部</button
        ><button @click="filter = 'everyone'">每人必带</button
        ><button @click="filter = 'shared'">一人带即可</button
        ><button v-if="writable()" @click="categoryEditor">
          ＋ 分类
        </button></view
      >
      <view v-for="category in categories" :key="category" class="card"
        ><view class="row between"
          ><text class="subtitle">{{ category }}</text
          ><view v-if="writable()" class="row"
            ><button class="small-button" @click="itemEditor(null, category)">
              ＋ 物品</button
            ><button
              class="small-button danger"
              @click="deleteCategory(category)"
            >
              删除分类
            </button></view
          ></view
        >
        <view
          v-for="item in items.filter((i) => i.category === category)"
          :key="item.id"
          class="item"
          ><view class="row between"
            ><text style="font-weight: 600">{{ item.name }}</text
            ><text class="pill">{{
              item.type === "shared" ? "一人带即可" : "每人必带"
            }}</text></view
          ><text class="muted">{{ item.note }}</text>
          <view
            v-if="item.type === 'everyone'"
            class="stack"
            style="margin-top: 12px"
            ><view
              v-for="member in members"
              :key="member.id"
              class="row between"
              ><text>{{ member.name }}</text
              ><picker
                :disabled="!writable()"
                :range="statuses"
                range-key="label"
                @change="changeStatus(item, member.id, $event.detail.value)"
                ><view
                  class="picker"
                  :class="{ 'tag-done': item.per?.[member.id] === 'done' }"
                  >{{ statusLabel(item.per?.[member.id]) }}</view
                ></picker
              ></view
            ></view
          >
          <view v-else class="row" style="margin-top: 12px"
            ><picker
              :disabled="!writable()"
              :range="owners"
              range-key="label"
              @change="saveOwner(item, $event.detail.value)"
              ><view class="picker">{{ person(item.assignee) }}</view></picker
            ><picker
              :disabled="!writable()"
              :range="statuses"
              range-key="label"
              @change="changeStatus(item, '', $event.detail.value)"
              ><view
                class="picker"
                :class="{ 'tag-done': item.status === 'done' }"
                >{{ statusLabel(item.status) }}</view
              ></picker
            ></view
          >
          <view v-if="writable()" class="row" style="margin-top: 12px"
            ><button class="small-button" @click="itemEditor(item)">编辑</button
            ><button class="small-button danger" @click="deleteItem(item.id)">
              删除
            </button></view
          > </view
        ><view v-if="!items.some((i) => i.category === category)" class="empty"
          >这个分类还没有物品。</view
        > </view
      ><button v-if="writable()" class="wide" @click="restoreTemplates">
        补充常用清单
      </button>
      <view class="card" style="margin-top: 18px"
        ><text class="subtitle">按人看分工</text
        ><view v-for="member in members" :key="member.id" class="item"
          ><text>{{ member.name }}</text
          ><view class="muted">{{ assignment(member.id) }}</view></view
        ><button @click="copyAssignments">复制分工到群里</button></view
      > </template
    ><view v-else class="empty">请先在“行程”中新建或加入一次旅行。</view>
    <RecordEditor
      :open="editor.open"
      :title="editor.title"
      :fields="editor.fields"
      :initial="editor.initial"
      :on-save="editor.save"
      @close="editor.open = false" /><BottomNav active="list"
  /></view>
</template>
<script setup>
import { computed, reactive, ref } from "vue";
import { onPullDownRefresh } from "@dcloudio/uni-app";
import {
  model,
  rows,
  writable,
  edit,
  add,
  remove,
  person,
  notify,
  sync,
} from "../../api.js";
import { categoryTemplates } from "../../../../shared.js";
import BottomNav from "../../components/BottomNav.vue";
import RecordEditor from "../../components/RecordEditor.vue";
import StatusNotice from "../../components/StatusNotice.vue";
const editor = reactive({
  open: false,
  title: "",
  fields: [],
  initial: {},
  save: null,
});
const filter = ref("all");
const members = computed(
  () => model.state?.members.filter((m) => m.role !== "viewer") || [],
);
const owners = computed(() => [
  { value: "", label: "谁来带？" },
  ...members.value.map((m) => ({ value: m.id, label: m.name })),
]);
const items = computed(() =>
  rows("item")
    .filter((i) => filter.value === "all" || i.type === filter.value)
    .sort((a, b) => (a.order || 0) - (b.order || 0)),
);
const categories = computed(() => [
  ...new Set([
    ...rows("category").map((c) => c.name),
    ...rows("item").map((i) => i.category),
  ]),
]);
const statuses = [
  { value: "todo", label: "待准备" },
  { value: "done", label: "已准备" },
  { value: "skip", label: "不需要带" },
  { value: "custom", label: "其他，自由填写" },
];
const statusLabel = (value) =>
  statuses.find((s) => s.value === value)?.label || value || "待准备";
async function run(fn) {
  try {
    await fn();
  } catch (e) {
    notify(e.message);
  }
}
async function saveOwner(item, index) {
  await run(() => edit(item.id, { assignee: owners.value[index].value }));
}
async function changeStatus(item, member, index) {
  await run(async () => {
    let value = statuses[index].value;
    if (value === "custom") {
      const result = await uni.showModal({
        title: "写下你的安排",
        editable: true,
        placeholderText: "例如：用阿禾的",
      });
      if (!result.confirm || !result.content?.trim()) return;
      value = result.content.trim().slice(0, 100);
    }
    if (item.type === "shared" && value === "done" && !item.assignee)
      throw Error("请先选好由谁携带");
    await edit(
      item.id,
      member ? { per: { [member]: value } } : { status: value },
    );
  });
}
function itemEditor(item, category) {
  const categoryOptions = categories.value.length
    ? categories.value
    : ["其他类"];
  Object.assign(editor, {
    open: true,
    title: item ? "编辑物品" : "添加物品",
    fields: [
      { key: "name", label: "物品名称", required: true },
      {
        key: "category",
        label: "分类",
        type: "select",
        options: categoryOptions.map((value) => ({ value, label: value })),
      },
      {
        key: "type",
        label: "携带方式",
        type: "select",
        options: [
          { value: "everyone", label: "每人必带" },
          { value: "shared", label: "一人带即可" },
        ],
      },
      { key: "note", label: "备注", type: "textarea" },
    ],
    initial: item || {
      category: category || categoryOptions[0],
      type: "everyone",
    },
    save: async (value) => {
      const next = {
        ...value,
        per: item?.per || {},
        status: item?.status || "todo",
        assignee: item?.assignee || "",
        order: item?.order ?? rows("item").length,
      };
      if (item) await edit(item.id, next);
      else await add("item", next);
    },
  });
}
function categoryEditor() {
  Object.assign(editor, {
    open: true,
    title: "新建分类",
    fields: [{ key: "name", label: "分类名称", required: true }],
    initial: {},
    save: async (value) => {
      if (categories.value.includes(value.name)) throw Error("已有同名分类");
      await add("category", { name: value.name });
    },
  });
}
function deleteItem(id) {
  uni.showModal({
    title: "删除物品",
    content: "确定删除这个物品？",
    success: (r) => {
      if (r.confirm) run(() => remove(id));
    },
  });
}
function deleteCategory(category) {
  uni.showModal({
    title: "删除分类",
    content: "删除“" + category + "”和其中所有物品？",
    success: (r) => {
      if (r.confirm)
        run(async () => {
          for (const row of rows("item").filter((i) => i.category === category))
            await remove(row.id);
          for (const row of rows("category").filter((c) => c.name === category))
            await remove(row.id);
        });
    },
  });
}
async function restoreTemplates() {
  await run(async () => {
    for (const [category, names] of Object.entries(categoryTemplates)) {
      if (!categories.value.includes(category))
        await add("category", { name: category });
      for (const name of names) {
        if (
          rows("item").some((i) => i.name === name && i.category === category)
        )
          continue;
        await add("item", {
          name,
          category,
          type: "everyone",
          per: {},
          assignee: "",
          status: "todo",
          note: "",
          order: rows("item").length,
        });
      }
    }
  });
  notify("已补充缺少的常用项目");
}
function assignment(memberId) {
  return (
    rows("item")
      .filter((i) =>
        i.type === "shared"
          ? i.assignee === memberId
          : i.per?.[memberId] !== "skip",
      )
      .map(
        (i) =>
          i.name +
          "（" +
          statusLabel(i.type === "shared" ? i.status : i.per?.[memberId]) +
          "）",
      )
      .join("、") || "还没有物品"
  );
}
function copyAssignments() {
  uni.setClipboardData({
    data:
      model.state.trip.data.title +
      "\n" +
      members.value.map((m) => m.name + "：" + assignment(m.id)).join("\n"),
  });
}
onPullDownRefresh(async () => {
  await sync();
  uni.stopPullDownRefresh();
});
</script>
