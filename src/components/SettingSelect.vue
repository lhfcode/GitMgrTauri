<script setup lang="ts">
const props = defineProps<{ modelValue: string|number; options: { value: string|number; label: string }[]; labelledby: string }>();
const emit = defineEmits<{ change: [value: string] }>();
function change(event: Event) {
  const el = event.target as HTMLSelectElement;
  const next = el.value;
  // Display committed state until the backend confirms the write (including failures).
  el.value = String(props.modelValue);
  emit("change", next);
}
</script>

<template>
  <select :aria-labelledby="labelledby" :value="modelValue" @change="change">
    <option v-for="option in options" :key="option.value" :value="option.value">{{ option.label }}</option>
  </select>
</template>
