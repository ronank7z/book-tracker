<script setup>
import { defineProps } from 'vue';
import { cn } from '@/lib/utils';

const props = defineProps({
  modelValue: { type: [String, Number], default: '' },
  class: { type: String, default: '' },
  type: { type: String, default: 'text' },
});
defineEmits(['update:modelValue']);
</script>
<template>
  <input
    :type="props.type"
    :value="props.modelValue"
    :class="cn(
      'flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
      props.class,
    )"
    @input="(e) => $emit('update:modelValue', e.target.value)"
    @blur="$emit('update:modelValue', $event.target.value)"
  />
</template>
