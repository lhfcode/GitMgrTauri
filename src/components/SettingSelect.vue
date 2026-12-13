<script setup lang="ts">
import { computed } from "vue";
import { OptionsOutline } from "@vicons/ionicons5";
import WorkbenchDropdown from "./WorkbenchDropdown.vue";

const props = defineProps<{ modelValue: string | number; options: { value: string | number; label: string }[]; labelledby: string; disabled?: boolean }>();
const emit = defineEmits<{ change: [value: string] }>();
const options = computed(() => props.options.map(({ value, label }) => ({ key: String(value), label })));
const value = computed(() => String(props.modelValue));
const label = computed(() => options.value.find(option => option.key === value.value)?.label ?? value.value);
</script>

<template>
  <!-- Keep the trigger bound to the committed setting, even if saving fails. -->
  <div class="setting-select">
    <WorkbenchDropdown
      :menu-id="`${labelledby}-menu`"
      :value="value"
      :label="label"
      :accessible-label="label"
      :labelledby="labelledby"
      :icon="OptionsOutline"
      :options="options"
      :disabled="disabled"
      stretch
      scrollable
      @select="emit('change', $event)"
    />
  </div>
</template>
