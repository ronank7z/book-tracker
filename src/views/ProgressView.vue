<script setup>
import { computed } from 'vue';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Check } from 'lucide-vue-next';
import { state } from '@/lib/store';
import { fmtNum } from '@/lib/api';
import { cn } from '@/lib/utils';

const s = computed(() => state.stats);
const earnedCount = computed(() => (s.value?.badges || []).filter((b) => b.earned).length);

const GROUPS = [
  ['daily', '☀️ Daily missions'],
  ['weekly', '📅 Weekly missions'],
  ['monthly', '🗓️ Monthly missions'],
];
const DIFF = {
  easy: { label: 'Easy', variant: 'secondary' },
  normal: { label: 'Normal', variant: 'outline' },
  hard: { label: 'Hard', variant: 'destructive' },
};
function missionBar(m) {
  return Math.min(100, Math.round((m.progress / m.target) * 100));
}
</script>

<template>
  <div v-if="s" class="space-y-6">
    <Card>
      <CardHeader>
        <CardTitle>
          📊 Reading habit
          <span class="text-sm font-normal text-muted-foreground">
            · {{ s.totals.habit.days }} days read · longest streak {{ s.totals.habit.longest }} · avg {{ s.totals.habit.avgPagesPerDay }}p/day
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <Progress :model-value="s.totals.habit.days" :max="Math.max(1, s.totals.habit.longest > 0 ? s.totals.habit.longest : s.totals.habit.days)" />
        <p class="mt-2 text-xs text-muted-foreground">Days with at least one reading log ({{ s.totals.habit.days }} total) · current streak {{ s.totals.habit.current }} · longest streak {{ s.totals.habit.longest }} · avg pages per active day {{ s.totals.habit.avgPagesPerDay }}.</p>
      </CardContent>
    </Card>

    <Card>
      <CardHeader>
        <CardTitle>
          🎯 Missions
          <span class="text-sm font-normal text-muted-foreground">
            · +{{ fmtNum(s.missionTotals?.xp || 0) }} XP earned from missions
            ({{ (s.missionTotals?.completed?.daily || 0) + (s.missionTotals?.completed?.weekly || 0) + (s.missionTotals?.completed?.monthly || 0) }} completed)
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent class="space-y-6">
        <div v-for="[key, title] in GROUPS" :key="key">
          <h3 class="mb-2.5 font-semibold">{{ title }} <span class="text-sm font-normal text-muted-foreground">· {{ s.missions[key].periodLabel }}</span></h3>
          <div class="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            <div
              v-for="m in s.missions[key].items"
              :key="m.id"
              class="rounded-lg border p-4"
              :class="m.completed && 'border-amber-400 bg-amber-50'"
            >
              <div class="break-words font-semibold leading-snug">{{ m.desc }}</div>
              <div class="mt-2 flex flex-wrap items-center gap-1.5">
                <Badge :variant="DIFF[m.difficulty]?.variant || 'secondary'">{{ DIFF[m.difficulty]?.label || m.difficulty }}</Badge>
                <Badge variant="outline" class="border-amber-300 bg-amber-50 text-amber-800">+{{ m.xp }} XP</Badge>
                <span v-if="m.completed" class="ml-auto flex items-center gap-1 text-sm font-semibold text-primary"><Check class="size-4" /> Done</span>
              </div>
              <Progress :model-value="missionBar(m)" class="mt-3" />
              <div class="mt-1.5 text-xs text-muted-foreground">
                {{ fmtNum(Math.min(m.progress, m.target)) }} / {{ fmtNum(m.target) }} {{ m.unit }}
                <span v-if="m.completed">— XP awarded!</span>
              </div>
            </div>
          </div>
        </div>
        <p class="text-xs text-muted-foreground">Missions complete automatically when progress reaches the target. Harder missions pay more: Daily easy/normal/hard = 10/25/50 XP · Weekly = 30/75/150 XP · Monthly normal/hard = 200/400 XP. Missions are deterministic per period, and completed missions from past periods keep counting toward your XP.</p>
      </CardContent>
    </Card>

    <Card>
      <CardHeader>
        <CardTitle>🏅 Badges <span class="text-sm font-normal text-muted-foreground">({{ earnedCount }}/{{ s.badges.length }} earned · +{{ fmtNum(s.xp.badgeXp || 0) }} XP)</span></CardTitle>
      </CardHeader>
      <CardContent>
        <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          <div
            v-for="b in s.badges"
            :key="b.id"
            :class="cn(
              'rounded-lg border p-4 text-center',
              b.earned ? 'border-amber-400 bg-amber-50' : 'border-dashed opacity-60 grayscale',
            )"
          >
            <div class="text-3xl">{{ b.icon }}</div>
            <div class="mt-1 font-bold">{{ b.name }}</div>
            <div class="text-xs text-muted-foreground">{{ b.desc }}</div>
            <div class="mt-1.5 text-xs font-bold text-amber-700">+{{ b.xp }} XP<span v-if="b.earned"> · Earned ✓</span></div>
          </div>
        </div>
      </CardContent>
    </Card>
  </div>
</template>
