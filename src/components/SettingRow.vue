<script setup lang="ts">
import { useId } from "vue";
defineProps<{ label: string; hint?: string; wide?: boolean }>();
const id = useId();
</script>

<template>
  <div class="setting-row" :class="{ 'setting-wide': wide }">
    <div class="setting-copy">
      <div :id="id" class="setting-label">{{ label }}</div>
      <p v-if="hint" class="setting-hint">{{ hint }}</p>
      <slot name="feedback" />
    </div>
    <div class="setting-control"><slot :labelledby="id" /></div>
  </div>
</template>
