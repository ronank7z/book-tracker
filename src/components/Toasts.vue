<script setup>
import { state } from '@/lib/store';
import { cn } from '@/lib/utils';
</script>
<template>
  <div class="pointer-events-none fixed bottom-5 left-1/2 z-[100] flex -translate-x-1/2 flex-col items-center gap-2">
    <div
      v-for="t in state.toasts"
      :key="t.id"
      :class="cn(
        'animate-in fade-in slide-in-from-bottom-2 rounded-full px-5 py-2.5 text-sm font-semibold text-white shadow-lg',
        t.isErr ? 'bg-destructive' : 'bg-primary',
      )"
    >
      {{ t.msg }}
    </div>
  </div>
</template>
