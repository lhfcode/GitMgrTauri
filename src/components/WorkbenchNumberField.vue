<script setup lang="ts">
import { computed } from "vue";

const props = defineProps<{
  label: string;
  increaseLabel: string;
  decreaseLabel: string;
  min: number;
  max?: number;
  prefix?: string;
  clampOnBlur?: boolean;
}>();
const model = defineModel<number | string>({ required: true });

function clamp(value: number) {
  const integer = Number.isFinite(value) ? Math.trunc(value) : props.min;
  return Math.min(props.max ?? Infinity, Math.max(props.min, integer));
}

const current = computed(() => clamp(Number(model.value)));
function commit(event: FocusEvent) {
  if (!props.clampOnBlur) return;
  const input = event.target as HTMLInputElement;
  model.value = clamp(input.valueAsNumber);
  input.value = String(model.value);
}
</script>

<template>
  <div class="workbench-input workbench-number">
    <span v-if="prefix" aria-hidden="true" class="workbench-number-prefix">{{ prefix }}</span>
    <button type="button" class="workbench-button workbench-number-step"
      :aria-label="decreaseLabel" :disabled="current <= min" @click="model = current - 1">−</button>
    <input v-model.number="model" class="workbench-number-value" type="number"
      :aria-label="label" :min="min" :max="max" step="1" @blur="commit" />
    <button type="button" class="workbench-button workbench-number-step"
      :aria-label="increaseLabel" :disabled="current >= (max ?? Infinity)" @click="model = current + 1">+</button>
  </div>
</template>
