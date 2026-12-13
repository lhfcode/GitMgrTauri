<script setup lang="ts">
import { computed } from "vue";
const props = defineProps<{ labelledby: string; value: number; min: number; max: number }>();
const fill = computed(() => `${((props.value - props.min) / (props.max - props.min)) * 100}%`);
const emit = defineEmits<{ preview: [number]; change: [number] }>();
</script>

<template>
  <div class="appearance-range">
    <input type="range" :style="{ '--range-fill': fill }" :aria-labelledby="labelledby" :aria-valuetext="`${value}%`"
      :value="value" :min="min" :max="max"
      @input="emit('preview', ($event.target as HTMLInputElement).valueAsNumber)"
      @change="emit('change', ($event.target as HTMLInputElement).valueAsNumber)" />
    <output aria-hidden="true">{{ value }}%</output>
  </div>
</template>
