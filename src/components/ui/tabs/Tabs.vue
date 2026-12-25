<script setup>
import { TabsRoot } from 'reka-ui';
const props = defineProps({ modelValue: { type: String, default: '' }, class: { type: String, default: '' } });
const emit = defineEmits(['update:modelValue']);
</script>
<template>
  <TabsRoot :model-value="props.modelValue" :class="props.class" @update:model-value="emit('update:modelValue', $event)">
    <slot />
  </TabsRoot>
</template>
