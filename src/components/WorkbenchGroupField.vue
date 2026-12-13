<script setup lang="ts">
import { computed, ref, useId, watch } from "vue";
import { FolderOpenOutline, FolderOutline } from "@vicons/ionicons5";
import { NInput } from "naive-ui";
import { useProjectStore } from "../stores/projects";
import { useUiText } from "../uiText";
import WorkbenchDropdown from "./WorkbenchDropdown.vue";

const props = defineProps<{ disabled?: boolean }>();
const value = defineModel<string | null>({ required: true });
const id = useId();
const { t } = useUiText();
const projects = useProjectStore();
const show = ref(false);
const query = ref("");
const groups = computed(() => [...new Set(projects.projects.map(p => p.group).filter(Boolean))]
  .sort((a, b) => a.localeCompare(b)));
const options = computed(() => {
  // A freshly typed name can narrow suggestions; reopening always offers the full list.
  const match = query.value && !groups.value.includes(query.value)
    ? groups.value.filter(name => name.toLocaleLowerCase().includes(query.value.toLocaleLowerCase()))
    : groups.value;
  return [
    { key: "group:", label: t("默认分组", "Default group"), icon: FolderOpenOutline },
    ...(match.length ? match : groups.value).map(name => ({ key: `group:${name}`, label: name })),
  ];
});
watch(show, open => { if (!open) query.value = ""; });
watch(() => props.disabled, disabled => { if (disabled) { show.value = false; query.value = ""; } });

function input(name: string) {
  value.value = name || null;
  query.value = name.trim();
}
function select(key: string) {
  value.value = key.slice("group:".length) || null;
}
</script>

<template>
  <div class="workbench-group-field">
    <n-input
      :value="value ?? ''"
      :disabled="disabled"
      :input-props="{ 'aria-label': t('分组名称', 'Group name') }"
      :placeholder="t('输入分组名，留空为默认分组', 'Enter a name, or leave empty for the default group')"
      clearable
      @update:value="input"
    />
    <WorkbenchDropdown
      v-model:show="show"
      :menu-id="`${id}-group-menu`"
      :value="`group:${value ?? ''}`"
      :label="t('选择分组', 'Choose group')"
      :accessible-label="t('选择已有分组', 'Choose an existing group')"
      :icon="FolderOutline"
      :options="options"
      :disabled="disabled"
      scrollable
      @select="select"
    />
  </div>
</template>

<style scoped>
.workbench-group-field { display: flex; flex: 1; min-width: 0; align-items: center; gap: 6px; }
.workbench-group-field > .n-input { flex: 1; min-width: 0; }
</style>
