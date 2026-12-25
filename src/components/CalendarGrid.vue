<script setup>
import { computed } from 'vue';
import { todayStr, fmtMinutes } from '@/lib/api';
import { cn } from '@/lib/utils';

const props = defineProps({
  cursor: { type: Date, required: true },
  calendar: { type: Object, default: () => ({}) },
  finishedDays: { type: Array, default: () => [] },
  selectedDay: { type: String, default: '' },
  selectable: { type: Boolean, default: true },
});
const emit = defineEmits(['select']);

const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const intensity = (min) => (min <= 0 ? 0 : min < 20 ? 1 : min < 45 ? 2 : min < 90 ? 3 : min < 150 ? 4 : 5);

const cells = computed(() => {
  const y = props.cursor.getFullYear();
  const m = props.cursor.getMonth();
  const offset = (new Date(y, m, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(y, m + 1, 0).getDate();
  const daysPrev = new Date(y, m, 0).getDate();
  const total = offset + daysInMonth;
  const count = total <= 35 ? 35 : 42;
  const finished = new Set(props.finishedDays);
  const out = [];
  for (let i = 0; i < count; i++) {
    let dayNum; let dateObj; let other = false;
    if (i < offset) { dayNum = daysPrev - offset + 1 + i; dateObj = new Date(y, m - 1, dayNum); other = true; }
    else if (i >= total) { dayNum = i - total + 1; dateObj = new Date(y, m + 1, dayNum); other = true; }
    else { dayNum = i - offset + 1; dateObj = new Date(y, m, dayNum); }
    const ds = todayStr(dateObj);
    const info = props.calendar?.[ds];
    out.push({
      ds, dayNum, other, info,
      lv: info ? intensity(info.minutes) : 0,
      fin: finished.has(ds),
      isToday: ds === todayStr(),
      isSelected: ds === props.selectedDay,
    });
  }
  return out;
});
</script>

<template>
  <div>
    <div class="mb-1 grid grid-cols-7 gap-1.5 text-center text-xs font-semibold text-muted-foreground">
      <div v-for="d in DOW" :key="d">{{ d }}</div>
    </div>
    <div class="grid grid-cols-7 gap-1.5">
      <button
        v-for="c in cells"
        :key="c.ds + c.other"
        type="button"
        :class="cn(
          'cal-lv' + c.lv,
          'min-h-14 rounded-lg border p-1.5 text-left transition hover:outline hover:outline-2 hover:outline-ring',
          c.other && 'opacity-40',
          c.isToday && 'outline outline-2 outline-amber-500',
          c.isSelected && props.selectable && 'ring-2 ring-primary ring-offset-1',
        )"
        @click="emit('select', c.ds)"
      >
        <span class="text-sm font-bold">{{ c.dayNum }}</span>
        <span v-if="c.fin" class="block text-xs" title="Finished a book">🏁</span>
        <span v-if="c.info" class="block text-[11px] opacity-80">{{ fmtMinutes(c.info.minutes) }}<span v-if="c.info.pages"> · {{ c.info.pages }}p</span></span>
      </button>
    </div>
  </div>
</template>
