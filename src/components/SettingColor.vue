<script setup lang="ts">
import { nextTick, ref, watch } from "vue";
import { NColorPicker } from "naive-ui";
import { ChevronDown } from "@vicons/ionicons5";
import { useUiText } from "../uiText";

const props = defineProps<{ value: string; labelledby: string; disabled?: boolean }>();
const emit = defineEmits<{ change: [color: string] }>();
const { t } = useUiText();
const show = ref(false);
const draft = ref<string | null>(props.value);
const panelActions = ref<HTMLDivElement>();
let trigger: HTMLButtonElement | null = null;

function setShow(value: boolean) {
  if (value) draft.value = props.value;
  show.value = value;
}

function toggle(event: MouseEvent, open?: () => void) {
  trigger = event.currentTarget as HTMLButtonElement;
  if (show.value) return close();
  open?.();
}

function close() {
  setShow(false);
  void nextTick(() => trigger?.focus());
}

function apply() {
  if (draft.value && /^#[0-9a-f]{6}$/i.test(draft.value)) emit("change", draft.value.toLowerCase());
  close();
}

watch(() => props.disabled, disabled => { if (disabled) setShow(false); });
watch(panelActions, actions => {
  if (show.value) actions?.closest(".n-color-picker-panel")?.querySelector("input")?.focus({ preventScroll: true });
}, { flush: "post" });
watch(show, (open, _, onCleanup) => {
  if (!open) return;
  const onEscape = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    close();
  };
  document.addEventListener("keydown", onEscape, true);
  onCleanup(() => document.removeEventListener("keydown", onEscape, true));
});
</script>

<template>
  <NColorPicker :show="show" v-model:value="draft" :disabled="disabled" placement="bottom-end"
    :modes="['hex']" :show-alpha="false"
    :theme-overrides="{ color: 'var(--ui-panel)', textColor: 'var(--ink)', dividerColor: 'var(--edge)', borderRadius: '8px' }"
    @update:show="setShow">
    <template #trigger="{ ref: bindTrigger, onClick }">
      <button :ref="bindTrigger" type="button" class="workbench-button setting-color-trigger"
        :aria-labelledby="labelledby" :aria-expanded="show" :disabled="disabled" @click="toggle($event, onClick)">
        <span class="setting-color-swatch" :style="{ backgroundColor: value }" aria-hidden="true"></span>
        <ChevronDown aria-hidden="true" />
      </button>
    </template>
    <template #action>
      <div ref="panelActions" class="setting-color-actions">
        <button type="button" class="workbench-button" @click="close">{{ t('取消','Cancel') }}</button>
        <button type="button" class="workbench-button primary" @click="apply">{{ t('应用','Apply') }}</button>
      </div>
    </template>
  </NColorPicker>
</template>

<style scoped>
.setting-color-trigger { min-width: 52px; padding: 4px 6px; }
.setting-color-swatch {
  display: block;
  width: 25px;
  height: 17px;
  border: 1px solid var(--ui-line-strong);
  border-radius: 3px;
}
.setting-color-actions { display: flex; justify-content: flex-end; gap: 6px; }
.setting-color-actions button { padding: 5px 10px; }
</style>
