<script setup>
import { SelectRoot } from 'reka-ui';
const props = defineProps({
  modelValue: { type: [String, Number], default: undefined },
  disabled: { type: Boolean, default: false },
});
const emit = defineEmits(['update:modelValue']);
</script>
<template>
  <SelectRoot :model-value="props.modelValue" :disabled="props.disabled" @update:model-value="emit('update:modelValue', $event)">
    <slot />
  </SelectRoot>
</template>
