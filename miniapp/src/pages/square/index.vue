<template>
  <view class="page"
    ><StatusNotice /><view class="row between"
      ><text class="title">旅行广场</text
      ><button class="primary" @click="compose">分享</button></view
    ><view class="notice"
      >分享旅行所见与路线。请确认公开内容中没有私人订单和联系方式。</view
    ><button @click="load">刷新广场</button
    ><view v-if="!posts.length" class="empty"
      >还没有载入分享。先加入一次云端旅行，再刷新查看。</view
    ><view
      v-for="post in posts"
      :key="post.id"
      class="card"
      style="margin-top: 18px"
      ><text class="muted">{{ post.author_name }} · {{ post.data.place }}</text
      ><text class="subtitle" style="margin-top: 12px">{{
        post.data.title
      }}</text
      ><view class="body-text">{{ post.data.text }}</view
      ><text v-if="post.data.moderation?.status === 'review'" class="pill"
        >待复核，仅自己可见</text
      ><view class="row" style="margin-top: 16px"
        ><button @click="like(post)">
          {{ post.liked ? "♥" : "♡" }} {{ post.likes }}</button
        ><button @click="save(post)">收藏</button
        ><button
          v-if="post.data.route?.length && writable()"
          @click="copy(post)"
        >
          复制路线</button
        ><button
          v-if="post.author === model.auth?.user.id"
          class="danger"
          @click="erase(post)"
        >
          删除</button
        ><button v-else @click="report(post)">举报</button></view
      ></view
    ><RecordEditor
      :open="editor.open"
      :title="editor.title"
      :fields="editor.fields"
      :initial="editor.initial"
      :on-save="editor.save"
      @close="editor.open = false" /><BottomNav active="square"
  /></view>
</template>
<script setup>
import { ref, reactive } from "vue";
import { onShow, onPullDownRefresh } from "@dcloudio/uni-app";
import { model, request, rows, add, writable, notify } from "../../api.js";
import BottomNav from "../../components/BottomNav.vue";
import RecordEditor from "../../components/RecordEditor.vue";
import StatusNotice from "../../components/StatusNotice.vue";
const posts = ref([]),
  editor = reactive({
    open: false,
    title: "",
    fields: [],
    initial: {},
    save: null,
  });
async function load() {
  if (!model.auth) {
    notify("请先创建或加入旅行");
    return;
  }
  try {
    posts.value = (await request("/posts")).posts;
  } catch (e) {
    notify(e.message);
  }
}
function compose() {
  if (model.state?.local) {
    notify("请先上传本机行程，再发布到广场");
    return;
  }
  if (!model.state) {
    notify("请先创建或加入旅行");
    return;
  }
  Object.assign(editor, {
    open: true,
    title: "分享旅行所见",
    initial: { route: [] },
    fields: [
      { key: "title", label: "标题", required: true },
      { key: "text", label: "旅行所见", type: "textarea", required: true },
      {
        key: "route",
        label: "随帖分享当前路线（仅地点与地址）",
        type: "checks",
        options: [{ value: "yes", label: "分享路线" }],
      },
    ],
    save: async (value) => {
      const result = await request("/posts", "POST", {
        title: value.title,
        text: value.text,
        place: model.state.trip.data.place,
        tripId: value.route?.length ? model.state.trip.id : undefined,
      });
      notify(result.pending ? "内容已提交，等待复核" : "已发布");
      await load();
    },
  });
}
async function like(post) {
  try {
    await request("/posts/" + post.id + "/like", "POST", {});
    await load();
  } catch (e) {
    notify(e.message);
  }
}
async function save(post) {
  try {
    await add("favorite", {
      title: post.data.title,
      note: post.data.text,
      url: "",
    });
    notify("已收藏到当前行程");
  } catch (e) {
    notify(e.message);
  }
}
async function copy(post) {
  try {
    for (const place of post.data.route)
      await add("place", { ...place, order: rows("place").length });
    notify("已复制到当前路线");
  } catch (e) {
    notify(e.message);
  }
}
function erase(post) {
  uni.showModal({
    title: "删除分享",
    content: "确定删除自己发布的分享？",
    success: async (r) => {
      if (r.confirm) {
        try {
          await request("/posts/" + post.id, "DELETE");
          await load();
        } catch (e) {
          notify(e.message);
        }
      }
    },
  });
}
function report(post) {
  Object.assign(editor, {
    open: true,
    title: "举报内容",
    initial: {},
    fields: [
      { key: "reason", label: "举报理由", type: "textarea", required: true },
    ],
    save: async (value) => {
      await request("/posts/" + post.id + "/report", "POST", value);
      notify("举报已记录");
    },
  });
}
onShow(load);
onPullDownRefresh(async () => {
  await load();
  uni.stopPullDownRefresh();
});
</script>
