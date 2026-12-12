<script setup lang="ts">
defineProps<{ labelledby: string; value: number; min: number; max: number }>();
const emit = defineEmits<{ preview: [number]; change: [number] }>();
</script>

<template>
  <div class="appearance-range">
    <input type="range" :aria-labelledby="labelledby" :aria-valuetext="`${value}%`"
      :value="value" :min="min" :max="max"
      @input="emit('preview', ($event.target as HTMLInputElement).valueAsNumber)"
      @change="emit('change', ($event.target as HTMLInputElement).valueAsNumber)" />
    <output aria-hidden="true">{{ value }}%</output>
  </div>
</template>
