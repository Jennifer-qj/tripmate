<template>
  <view v-if="open" class="dialog-mask"
    ><view class="dialog-card"
      ><view class="row between"
        ><text class="subtitle">{{ title }}</text
        ><button @click="$emit('close')">关闭</button></view
      >
      <view v-for="field in fields" :key="field.key" class="field"
        ><text class="field-label">{{ field.label }}</text>
        <textarea
          v-if="field.type === 'textarea'"
          v-model="form[field.key]"
          :aria-label="field.label"
          :maxlength="10000"
        />
        <view v-else-if="field.type === 'choices'" class="mode-choices">
          <button v-for="option in field.options" :key="option.value" :class="{ selected: form[field.key] === option.value }" @click="form[field.key] = option.value">
            <text>{{ option.label }}</text><text class="muted">{{ option.hint }}</text>
          </button>
        </view>
        <picker
          v-else-if="field.type === 'select'"
          :range="field.options"
          range-key="label"
          @change="form[field.key] = field.options[$event.detail.value].value"
          ><view class="picker">{{ optionLabel(field) }}</view></picker
        >
        <picker
          v-else-if="field.type === 'date' || field.type === 'time'"
          :mode="field.type"
          :value="form[field.key]"
          @change="form[field.key] = $event.detail.value"
          ><view class="picker">{{ form[field.key] || "请选择" }}</view></picker
        >
        <checkbox-group
          v-else-if="field.type === 'checks'"
          @change="form[field.key] = $event.detail.value"
          ><label
            v-for="option in field.options"
            :key="option.value"
            class="check"
            ><checkbox
              :value="option.value"
              :checked="(form[field.key] || []).includes(option.value)"
              color="#346b52"
            />{{ option.label }}</label
          ></checkbox-group
        >
        <input
          v-else
          v-model="form[field.key]"
          :aria-label="field.label"
          :password="field.type === 'password'"
          :type="field.type === 'number' ? 'digit' : 'text'"
          :maxlength="500"
        />
        <button v-if="(field.type === 'date' || field.type === 'time') && !field.required && form[field.key]" size="mini" @click="form[field.key] = ''">清除</button>
      </view>
      <view v-if="attachment" class="field"
        ><button @click="chooseAttachment">
          {{
            chosenFile
              ? "更换附件 · " + chosenFile.name
              : "选择" + (attachment === "photo" ? "照片" : "附件")
          }}
        </button></view
      >
      <text v-if="hint" class="muted">{{ hint }}</text>
      <text v-if="error" class="error">{{ error }}</text
      ><button class="primary wide" :disabled="busy" @click="save">
        {{ busy ? "正在保存…" : "保存" }}
      </button>
    </view></view
  >
</template>
<script setup>
import { reactive, ref, watch } from "vue";
import { chooseFile } from "../files.js";
const props = defineProps({
  open: Boolean,
  title: String,
  fields: Array,
  initial: Object,
  attachment: String,
  onSave: Function,
  onDraft: Function,
  hint: String,
});
const emit = defineEmits(["close"]);
const form = reactive({});
const chosenFile = ref(null),
  busy = ref(false),
  error = ref("");
watch(
  () => [props.open, props.initial],
  ([value]) => {
    if (value) {
      for (const key of Object.keys(form)) delete form[key];
      Object.assign(form, JSON.parse(JSON.stringify(props.initial || {})));
      chosenFile.value = null;
      error.value = "";
    }
  },
  { immediate: true },
);
watch(form, () => {
  if (props.open && props.onDraft) props.onDraft(form);
}, { deep: true });
function optionLabel(field) {
  return (
    field.options.find((o) => o.value === form[field.key])?.label || "请选择"
  );
}
async function chooseAttachment() {
  try {
    chosenFile.value = await chooseFile(props.attachment === "photo");
  } catch (e) {
    error.value = e.message || "未选择附件";
  }
}
async function save() {
  busy.value = true;
  error.value = "";
  try {
    for (const field of props.fields) {
      if (field.required && !String(form[field.key] || "").trim())
        throw Error("请填写" + field.label);
    }
    const finished = await props.onSave({ ...form }, chosenFile.value);
    if (finished !== false) emit("close");
  } catch (e) {
    error.value = e.message;
  } finally {
    busy.value = false;
  }
}
</script>
<style scoped>
.mode-choices { display:flex; gap:8px; }
.mode-choices button { flex:1; padding:10px; text-align:left; line-height:1.5; }
.mode-choices button text { display:block; }
.mode-choices button.selected { border-color:#346b52; background:#e8f3e8; color:#204732; }
.mode-choices .muted { font-size:12px; margin-top:4px; }
.check {
  display: flex;
  gap: 8px;
  align-items: center;
  margin: 8px 0;
}
.error {
  display: block;
  color: #a74635;
  margin-bottom: 14px;
  line-height: 1.7;
}
</style>
