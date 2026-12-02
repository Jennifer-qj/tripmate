<template>
  <view v-if="model.conflict" class="notice"
    ><text>{{ model.conflict.error.message }}</text
    ><view class="row"
      ><button
        v-if="model.conflict.error.record"
        @click="resolveConflict(true)"
      >
        保留我的修改</button
      ><button @click="resolveConflict(false)">采用云端内容</button></view
    ></view
  >
  <view v-else-if="model.state" class="sync"
    ><text>{{ model.status }}</text
    ><text
      v-if="
        !model.state.local &&
        model.queue.some((q) => q.tripId === model.state.trip.id)
      "
    >
      ·
      {{
        model.queue.filter((q) => q.tripId === model.state.trip.id).length
      }}
      项待同步</text
    ></view
  >
</template>
<script setup>
import { model, resolveConflict } from "../api.js";
</script>
<style scoped>
.sync {
  font-size: 13px;
  color: #63766e;
  margin-bottom: 14px;
}
</style>
