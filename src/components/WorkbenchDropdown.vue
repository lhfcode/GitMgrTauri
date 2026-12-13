<script setup lang="ts">
import { computed, h, watch, type Component } from "vue";
import { Checkmark, ChevronDown } from "@vicons/ionicons5";
import { NDropdown } from "naive-ui";
import { useSettingsStore } from "../stores/settings";

const props = defineProps<{
  menuId: string;
  value: string;
  label: string;
  accessibleLabel: string;
  labelledby?: string;
  icon: Component;
  options: readonly { key: string; label: string; icon?: Component }[];
  disabled?: boolean;
  scrollable?: boolean;
  stretch?: boolean;
}>();
const show = defineModel<boolean>("show", { default: false });
const emit = defineEmits<{ select: [key: string] }>();
const settings = useSettingsStore();
const options = computed(() => props.options.map(({ key, label, icon }) => ({
  key,
  ariaLabel: label,
  icon: () => h(icon ?? props.icon, { class: "workbench-dropdown-option-icon", "aria-hidden": "true" }),
  label: () => h("span", { class: "workbench-dropdown-option" }, [
    h("span", { title: label }, label),
    key === props.value ? h(Checkmark, { "aria-hidden": "true" }) : null,
  ]),
})));

watch(() => props.disabled, disabled => { if (disabled) show.value = false; });
function closeOnEscape(event: KeyboardEvent) {
  if (!show.value) return;
  // Dismiss the dropdown first when its trigger is inside a dialog.
  event.preventDefault();
  event.stopPropagation();
  show.value = false;
}
function select(key: string | number) {
  if (props.disabled || typeof key !== "string") return;
  show.value = false;
  emit("select", key);
}
</script>

<template>
  <n-dropdown
    :id="menuId"
    v-model:show="show"
    class="workbench-dropdown-menu"
    role="menu"
    :aria-label="labelledby ? undefined : accessibleLabel"
    :aria-labelledby="labelledby"
    :animated="settings.settings.ui.motion !== 'off'"
    :options="options"
    :value="value"
    :node-props="option => ({
      role: 'menuitemradio',
      'aria-checked': option.key === value ? 'true' : 'false',
      'aria-label': typeof option.ariaLabel === 'string' ? option.ariaLabel : undefined,
    })"
    :scrollable="scrollable"
    :style="scrollable ? { maxHeight: 'min(320px, 55vh)' } : undefined"
    :placement="stretch ? 'bottom-start' : 'bottom-end'"
    :disabled="disabled"
    trigger="click"
    @select="select"
  >
    <button
      :id="`${menuId}-trigger`"
      type="button"
      class="workbench-dropdown-trigger"
      :class="{ 'workbench-dropdown-stretch': stretch }"
      aria-haspopup="menu"
      :aria-expanded="show"
      :aria-controls="show ? menuId : undefined"
      :aria-label="labelledby ? undefined : accessibleLabel"
      :aria-labelledby="labelledby ? `${labelledby} ${menuId}-value` : undefined"
      :title="labelledby ? undefined : accessibleLabel"
      :disabled="disabled"
      @keydown.tab="show = false"
      @keydown.esc="closeOnEscape"
    >
      <component :is="icon" aria-hidden="true" />
      <span :id="`${menuId}-value`">{{ label }}</span>
      <ChevronDown class="workbench-dropdown-chevron" aria-hidden="true" />
    </button>
  </n-dropdown>
</template>

<style scoped>
button.workbench-dropdown-trigger {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: flex-start;
  gap: 7px;
  box-sizing: border-box;
  font: inherit;
  line-height: 1.35;
  white-space: nowrap;
  background: var(--ui-control);
  color: var(--ink);
  border: 1px solid var(--ui-line-strong);
  border-radius: 6px;
  padding: 8px 13px;
  cursor: pointer;
}
button.workbench-dropdown-trigger:hover:not(:disabled) { border-color: var(--sea); color: var(--sea); }
button.workbench-dropdown-trigger:disabled { opacity: 0.5; cursor: not-allowed; }
button.workbench-dropdown-trigger:focus-visible { outline: 2px solid var(--sea); outline-offset: 2px; }
.workbench-dropdown-trigger span { overflow: hidden; text-overflow: ellipsis; }
.workbench-dropdown-stretch { width: 100%; min-width: 0; text-align: start; }
.workbench-dropdown-stretch .workbench-dropdown-chevron { margin-inline-start: auto; }
button.workbench-dropdown-trigger[aria-expanded="true"] { background: var(--ui-hover); border-color: var(--sea); color: var(--sea); }
.workbench-dropdown-trigger svg { flex: none; width: 16px; height: 16px; }
.workbench-dropdown-trigger .workbench-dropdown-chevron { width: 12px; height: 12px; }
/* Keep the teleported follower's viewport coordinates unscaled, then apply app zoom to the menu. */
:global(.v-binder-follower-content:has(> .workbench-dropdown-menu)) { zoom: calc(1 / var(--ui-zoom)); }
:global(.workbench-dropdown-menu) { zoom: var(--ui-zoom); }
:global(.workbench-dropdown-option-icon) { width: 16px; height: 16px; }
:global(.workbench-dropdown-option) { display: flex; align-items: center; justify-content: space-between; gap: 20px; min-width: 106px; }
:global(.workbench-dropdown-option span) { max-width: 22em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
:global(.workbench-dropdown-option svg) { flex: none; width: 15px; height: 15px; color: var(--sea); }
</style>
