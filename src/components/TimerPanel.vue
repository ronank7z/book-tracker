<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { X } from 'lucide-vue-next';
import { state, toast, openLogForm } from '@/lib/store';
import { cn } from '@/lib/utils';

const GOALS = [
  { v: '0', label: 'None' },
  { v: '15', label: '15m' },
  { v: '25', label: '25m 🍅' },
  { v: '50', label: '50m' },
  { v: '90', label: '90m' },
];

const open = ref(false);
const bookId = ref('');
const accumulatedMs = ref(0);
const startedAt = ref(null);
const goalMin = ref(0);
const now = ref(Date.now());

try {
  const saved = JSON.parse(localStorage.getItem('bt_timer_v1') || 'null');
  if (saved) {
    bookId.value = String(saved.bookId || '');
    accumulatedMs.value = saved.accumulatedMs || 0;
    startedAt.value = saved.startedAt || null;
    goalMin.value = saved.goalMin || 0;
  }
} catch {}

const elapsedMs = computed(() => accumulatedMs.value + (startedAt.value ? now.value - startedAt.value : 0));
function fmtClock(ms) {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const sec = s % 60;
  const mm = String(m).padStart(2, '0'); const ss = String(sec).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}
const clock = computed(() => fmtClock(elapsedMs.value) + (goalMin.value ? ` / ${goalMin.value}m` : ''));
const toggleLabel = computed(() => (elapsedMs.value > 0 || startedAt.value ? `Reading · ${fmtClock(elapsedMs.value)}` : 'Timer'));
const running = computed(() => !!startedAt.value);
const hasSession = computed(() => elapsedMs.value > 0 || running.value);

function save() {
  try {
    localStorage.setItem('bt_timer_v1', JSON.stringify({
      bookId: bookId.value, accumulatedMs: accumulatedMs.value, startedAt: startedAt.value, goalMin: goalMin.value,
    }));
  } catch {}
}
function clearTimer() {
  accumulatedMs.value = 0;
  startedAt.value = null;
  save();
}

let interval = null;
onMounted(() => { interval = setInterval(() => { now.value = Date.now(); }, 250); });
onUnmounted(() => clearInterval(interval));

watch(() => state.timerStart.ts, () => {
  if (!state.timerStart.bookId) return;
  bookId.value = String(state.timerStart.bookId);
  open.value = true;
  if (!startedAt.value) startedAt.value = Date.now();
  save();
});
watch(() => state.timerClearTs, (ts) => { if (ts) clearTimer(); });
watch(bookId, save);

function toggleStartPause() {
  if (!bookId.value) { toast('Add or pick a book first (Library tab).', true); return; }
  if (startedAt.value) { accumulatedMs.value += Date.now() - startedAt.value; startedAt.value = null; }
  else startedAt.value = Date.now();
  save();
}
function finish() {
  const ms = elapsedMs.value;
  if (ms <= 0) return;
  if (startedAt.value) { accumulatedMs.value += Date.now() - startedAt.value; startedAt.value = null; }
  save();
  const minutes = Math.max(1, Math.round(accumulatedMs.value / 60000));
  state.pendingTimerBook = Number(bookId.value);
  openLogForm({ bookId: Number(bookId.value), minutes });
  toast(`⏱ Session timer: ${fmtClock(ms)} — add pages & save to log it.`);
}
function discard() {
  if (elapsedMs.value > 0 && !confirm('Discard this timer session? It will not be logged.')) return;
  clearTimer();
  toast('Timer discarded');
}
</script>

<template>
  <div class="fixed bottom-5 right-5 z-40 w-[min(330px,calc(100vw-40px))]">
    <Card v-if="open" class="mb-2 animate-in fade-in slide-in-from-bottom-2">
      <CardContent class="space-y-3 p-4">
        <div class="flex items-center justify-between">
          <span class="font-semibold">⏱ Reading session</span>
          <Button variant="ghost" size="icon" class="size-7" @click="open = false"><X /></Button>
        </div>
        <div class="space-y-1.5">
          <Label>Book</Label>
          <Select v-model="bookId">
            <SelectTrigger><SelectValue placeholder="Pick a book" /></SelectTrigger>
            <SelectContent>
              <SelectItem v-for="b in state.books" :key="b.id" :value="String(b.id)">
                {{ b.title }}{{ b.status === 'reading' ? ' (reading)' : '' }}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div class="text-center text-4xl font-extrabold tabular-nums tracking-tight">{{ clock }}</div>
        <div class="space-y-1.5">
          <Label>Goal (optional)</Label>
          <div class="flex flex-wrap gap-1.5">
            <Button
              v-for="g in GOALS"
              :key="g.v"
              size="sm"
              :variant="goalMin === Number(g.v) ? 'default' : 'outline'"
              @click="goalMin = Number(g.v); save()"
            >
              {{ g.label }}
            </Button>
          </div>
        </div>
        <div class="flex gap-2">
          <Button class="flex-1" @click="toggleStartPause">
            {{ running ? '⏸ Pause' : elapsedMs > 0 ? '▶ Resume' : '▶ Start' }}
          </Button>
          <Button class="flex-1" variant="secondary" :disabled="!hasSession" @click="finish">Finish &amp; log</Button>
          <Button variant="ghost" :disabled="!hasSession" @click="discard">Discard</Button>
        </div>
        <p class="text-xs text-muted-foreground">Finishing logs the session to your read log and awards XP. The timer survives a page refresh.</p>
      </CardContent>
    </Card>
    <Button class="w-full rounded-full shadow-lg" @click="open = !open">
      ⏱ {{ toggleLabel }}
    </Button>
  </div>
</template>
