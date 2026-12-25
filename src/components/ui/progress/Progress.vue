<script setup>
import { ProgressIndicator, ProgressRoot } from 'reka-ui';
import { computed } from 'vue';
import { cn } from '@/lib/utils';

const props = defineProps({
  modelValue: { type: Number, default: 0 },
  max: { type: Number, default: 100 },
  class: { type: String, default: '' },
});
const pct = computed(() => Math.min(100, Math.max(0, (props.modelValue / props.max) * 100)));
</script>

<template>
  <ProgressRoot
    :model-value="modelValue"
    :max="max"
    :class="cn('relative h-2.5 w-full overflow-hidden rounded-full bg-secondary', props.class)"
  >
    <ProgressIndicator
      class="h-full flex-1 bg-primary transition-all"
      :style="`transform: translateX(-${100 - pct}%)`"
    />
  </ProgressRoot>
</template>
