<script setup>
import { computed, ref, watch } from 'vue';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ChevronLeft, ChevronRight, Plus, Trash2 } from 'lucide-vue-next';
import CalendarGrid from '@/components/CalendarGrid.vue';
import { api, fmtMinutes, todayStr } from '@/lib/api';
import { state, toast, refreshAll, openLogForm } from '@/lib/store';

const cursor = ref(new Date());
const selectedDay = ref(state.logSelectedDay || todayStr());

watch(() => state.logSelectedDay, (ds) => {
  if (ds && ds !== selectedDay.value) {
    selectedDay.value = ds;
    const d = new Date(ds + 'T12:00:00');
    cursor.value = new Date(d.getFullYear(), d.getMonth(), 1);
  }
});

const calendar = computed(() => state.stats?.calendar || {});
const finishedDays = computed(() => state.books.filter((b) => b.finishedAt).map((b) => b.finishedAt));
const calTitle = computed(() => cursor.value.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }));

const dayLogs = computed(() => state.logs.filter((l) => l.date === selectedDay.value));
const dayMinutes = computed(() => dayLogs.value.reduce((a, l) => a + l.minutes, 0));
const dayPages = computed(() => dayLogs.value.reduce((a, l) => a + l.pages, 0));

function shift(dir) {
  cursor.value = new Date(cursor.value.getFullYear(), cursor.value.getMonth() + dir, 1);
}
function selectDay(ds) {
  selectedDay.value = ds;
  state.logSelectedDay = ds;
  const d = new Date(ds + 'T12:00:00');
  if (d.getMonth() !== cursor.value.getMonth() || d.getFullYear() !== cursor.value.getFullYear()) {
    cursor.value = new Date(d.getFullYear(), d.getMonth(), 1);
  }
}
async function deleteLog(id) {
  if (!confirm('Delete this reading session?')) return;
  await api(`/api/logs/${id}`, { method: 'DELETE' });
  toast('Session deleted');
  refreshAll();
}
function logLine(l) {
  return `${l.minutes ? fmtMinutes(l.minutes) : ''}${l.minutes && l.pages ? ' · ' : ''}${l.pages ? `${l.pages} pages` : ''}`;
}
</script>

<template>
  <div class="grid gap-6 lg:grid-cols-2">
    <Card>
      <CardHeader class="pb-3">
        <div class="flex items-center gap-2">
          <Button variant="ghost" size="icon" class="size-8" @click="shift(-1)"><ChevronLeft /></Button>
          <CardTitle class="flex-1 text-center">{{ calTitle }}</CardTitle>
          <Button variant="ghost" size="icon" class="size-8" @click="shift(1)"><ChevronRight /></Button>
          <Button variant="outline" size="sm" @click="cursor = new Date(); selectDay(todayStr())">Today</Button>
        </div>
      </CardHeader>
      <CardContent>
        <CalendarGrid :cursor="cursor" :calendar="calendar" :finished-days="finishedDays" :selected-day="selectedDay" @select="selectDay" />
        <p class="mt-2 text-xs text-muted-foreground">Click a day to see (and add) its sessions. 🏁 = finished a book that day.</p>

        <div class="mt-5 space-y-2">
          <h3 class="font-semibold">{{ selectedDay }} <span v-if="selectedDay === todayStr()" class="text-sm font-normal text-muted-foreground">(today)</span></h3>
          <div v-if="dayLogs.length" class="divide-y rounded-lg border">
            <div v-for="l in dayLogs" :key="l.id" class="flex items-start gap-3 px-3 py-2">
              <div class="min-w-0 flex-1 break-words text-sm">
                <b>{{ l.bookTitle }}</b> — {{ logLine(l) }}
                <span v-if="l.note" class="block text-muted-foreground">“{{ l.note }}”</span>
              </div>
              <Button variant="ghost" size="icon" class="size-7 text-destructive" @click="deleteLog(l.id)"><Trash2 /></Button>
            </div>
          </div>
          <p v-else class="text-sm text-muted-foreground">No reading logged this day yet.</p>
          <p v-if="dayLogs.length" class="text-xs text-muted-foreground">Day total: {{ fmtMinutes(dayMinutes) }} · {{ dayPages }} pages</p>
          <Button size="sm" @click="openLogForm({ date: selectedDay })"><Plus /> Log reading on this day</Button>
        </div>
      </CardContent>
    </Card>

    <Card>
      <CardHeader class="flex-row items-center justify-between pb-3">
        <CardTitle>Read log</CardTitle>
        <Button size="sm" @click="openLogForm({})"><Plus /> Log reading</Button>
      </CardHeader>
      <CardContent>
        <div v-if="state.logs.length" class="divide-y">
          <div v-for="l in state.logs.slice(0, 60)" :key="l.id" class="flex items-start gap-3 py-2">
            <span class="whitespace-nowrap text-sm font-semibold">{{ l.date }}</span>
            <span class="min-w-0 flex-1 break-words text-sm">
              <b>{{ l.bookTitle }}</b> — {{ logLine(l) }}
              <span v-if="l.note" class="text-muted-foreground"> “{{ l.note }}”</span>
            </span>
            <Button variant="ghost" size="icon" class="size-7 text-destructive" @click="deleteLog(l.id)"><Trash2 /></Button>
          </div>
        </div>
        <p v-else class="text-sm text-muted-foreground">No sessions logged yet. Use the timer (bottom-right) or “Log reading”.</p>
      </CardContent>
    </Card>
  </div>
</template>
