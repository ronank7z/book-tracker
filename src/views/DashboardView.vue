<script setup>
import { computed, ref, watch } from 'vue';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Clock3, Trophy, Flame, Timer, Plus, ArrowRight, BookPlus } from 'lucide-vue-next';
import CalendarGrid from '@/components/CalendarGrid.vue';
import { state, openDetail, openLogForm, startTimer, openBookForm } from '@/lib/store';
import { fmtMinutes, fmtNum, stars, STATUS_LABEL } from '@/lib/api';

const s = computed(() => state.stats);
const statusVariant = { want: 'secondary', reading: 'default', finished: 'outline', dropped: 'destructive' };

const tiles = computed(() => {
  if (!s.value) return [];
  const t = s.value.totals;
  return [
    [t.finished, 'books finished'],
    [t.books, 'in library'],
    [fmtNum(t.totalPages), 'pages read'],
    [fmtMinutes(t.totalMinutes), 'time reading'],
    [t.logs, 'sessions logged'],
    [t.notes, 'notes written'],
  ];
});

const earnedBadges = computed(() => (s.value?.badges || []).filter((b) => b.earned));
const finishedDays = computed(() => state.books.filter((b) => b.finishedAt).map((b) => b.finishedAt));
const imgErr = ref({});
function onCoverErr(book) { imgErr.value = { ...imgErr.value, [book.id]: true }; }
watch(() => state.books.length, () => { imgErr.value = {}; });
function goToDay(ds) {
  state.logSelectedDay = ds;
  state.view = 'log';
}
</script>

<template>
  <div v-if="s" class="space-y-6">
    <!-- Hero: latest read + top book -->
    <div class="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader class="pb-3">
          <CardTitle class="flex items-center gap-2 text-sm uppercase tracking-wide text-amber-700">
            <Clock3 class="size-4" /> Latest read
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div v-if="s.latestRead" class="flex gap-4">
            <div class="flex h-40 w-28 shrink-0 items-center justify-center overflow-hidden rounded bg-secondary">
              <img
                v-if="s.latestRead.book.coverUrl && !imgErr[s.latestRead.book.id]"
                :src="s.latestRead.book.coverUrl" alt="" class="h-full w-full object-cover"
                @error="onCoverErr(s.latestRead.book)"
              >
              <span v-else class="text-4xl font-bold text-muted-foreground/50">{{ s.latestRead.book.title.charAt(0).toUpperCase() }}</span>
            </div>
            <div class="min-w-0 flex-1 space-y-1.5">
              <div class="text-xl font-extrabold leading-tight">{{ s.latestRead.book.title }}</div>
              <div class="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                <span>{{ s.latestRead.book.author || 'Unknown author' }}</span>
                <Badge :variant="statusVariant[s.latestRead.book.status]">{{ STATUS_LABEL[s.latestRead.book.status] }}</Badge>
                <span v-if="s.latestRead.book.rating" class="text-amber-500">{{ stars(s.latestRead.book.rating) }}</span>
              </div>
              <p class="text-sm">
                Last session: <b>{{ s.latestRead.log.date }}</b> · {{ fmtMinutes(s.latestRead.log.minutes) }}<span v-if="s.latestRead.log.pages"> · {{ s.latestRead.log.pages }} pages</span>
              </p>
              <Progress v-if="s.latestRead.book.pages > 0" :model-value="s.latestRead.book.currentPage" :max="s.latestRead.book.pages" />
              <div v-if="s.latestRead.book.pages > 0" class="text-xs text-muted-foreground">Page {{ s.latestRead.book.currentPage }} / {{ s.latestRead.book.pages }}</div>
              <div class="flex flex-wrap gap-2 pt-1">
                <Button size="sm" @click="startTimer(s.latestRead.book.id)"><Timer /> Read</Button>
                <Button size="sm" variant="outline" @click="openLogForm({ bookId: s.latestRead.book.id })"><Plus /> Log session</Button>
                <Button size="sm" variant="ghost" @click="openDetail(s.latestRead.book.id)">Details</Button>
              </div>
            </div>
          </div>
          <div v-else class="space-y-3">
            <p class="text-sm text-muted-foreground">No reading logged yet. Log a session or start the timer and your latest book will appear here.</p>
            <div class="flex flex-wrap gap-2">
              <Button size="sm" @click="openLogForm({})"><Plus /> Log session</Button>
              <Button size="sm" variant="outline" @click="openBookForm(null)"><BookPlus /> Add book</Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader class="pb-3">
          <CardTitle class="flex items-center gap-2 text-sm uppercase tracking-wide text-amber-700">
            <Trophy class="size-4" /> Top book · all time
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div v-if="s.topBook" class="flex gap-4">
            <div class="flex h-40 w-28 shrink-0 items-center justify-center overflow-hidden rounded bg-secondary">
              <img
                v-if="s.topBook.book.coverUrl && !imgErr[s.topBook.book.id]"
                :src="s.topBook.book.coverUrl" alt="" class="h-full w-full object-cover"
                @error="onCoverErr(s.topBook.book)"
              >
              <span v-else class="text-4xl font-bold text-muted-foreground/50">{{ s.topBook.book.title.charAt(0).toUpperCase() }}</span>
            </div>
            <div class="min-w-0 flex-1 space-y-1.5">
              <div class="text-xl font-extrabold leading-tight">{{ s.topBook.book.title }}</div>
              <div class="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                <span>{{ s.topBook.book.author || 'Unknown author' }}</span>
                <Badge :variant="statusVariant[s.topBook.book.status]">{{ STATUS_LABEL[s.topBook.book.status] }}</Badge>
              </div>
              <p class="text-sm"><b>{{ fmtNum(s.topBook.pages) }}</b> pages read · {{ fmtMinutes(s.topBook.minutes) }} · {{ s.topBook.sessions }} session{{ s.topBook.sessions === 1 ? '' : 's' }}</p>
              <Progress v-if="s.topBook.book.pages > 0" :model-value="s.topBook.book.currentPage" :max="s.topBook.book.pages" />
              <div v-if="s.topBook.book.pages > 0" class="text-xs text-muted-foreground">Page {{ s.topBook.book.currentPage }} / {{ s.topBook.book.pages }}</div>
              <div class="flex flex-wrap gap-2 pt-1">
                <Button size="sm" variant="outline" @click="openLogForm({ bookId: s.topBook.book.id })"><Plus /> Log session</Button>
                <Button size="sm" variant="ghost" @click="openDetail(s.topBook.book.id)">Details</Button>
              </div>
            </div>
          </div>
          <div v-else class="space-y-3">
            <p class="text-sm text-muted-foreground">Your most-read book will appear here once you log some pages.</p>
            <div class="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" @click="state.view = 'library'">📖 Go to Library</Button>
              <Button size="sm" variant="outline" @click="openBookForm(null)"><BookPlus /> Add book</Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>

    <!-- Level banner -->
    <Card class="border-none bg-primary text-primary-foreground">
      <CardContent class="flex flex-wrap items-center gap-5 p-5">
        <div class="rounded-xl bg-white px-4 py-3 text-center text-2xl font-extrabold text-primary">Lv {{ s.level.level }}</div>
        <div class="min-w-56 flex-1">
          <div class="text-lg font-bold">{{ s.level.title }}</div>
          <div class="text-sm opacity-80">{{ fmtNum(s.level.totalXp) }} XP total · {{ fmtNum(s.level.xpToNext) }} XP to Lv {{ s.level.level + 1 }}</div>
          <Progress :model-value="Math.round(s.level.progress * 100)" class="mt-2 bg-white/25 [&>div]:bg-amber-400" />
          <div class="mt-1.5 text-xs opacity-70">XP: 1/min · 2/page · +50 finish · +5/note · badge &amp; mission bonuses</div>
        </div>
        <div class="text-center">
          <div class="flex items-center gap-1 text-3xl font-extrabold"><Flame class="size-7" /> {{ s.totals.streaks.current }}</div>
          <div class="text-xs opacity-80">day streak · best {{ s.totals.streaks.longest }}</div>
        </div>
        <div class="min-w-56 rounded-xl bg-black/20 p-4 text-center">
          <div class="text-2xl font-extrabold">📖 {{ s.totals.habit.days }}</div>
          <div class="text-xs opacity-80">days read · avg {{ s.totals.habit.avgPagesPerDay }}p/day</div>
        </div>
      </CardContent>
    </Card>

    <!-- Stat tiles -->
    <div class="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
      <Card v-for="[n, l] in tiles" :key="l">
        <CardContent class="p-4 text-center">
          <div class="text-2xl font-extrabold">{{ n }}</div>
          <div class="text-xs text-muted-foreground">{{ l }}</div>
        </CardContent>
      </Card>
    </div>

    <div class="grid gap-6 lg:grid-cols-2">
      <!-- Compact missions + badges -->
      <Card>
        <CardContent class="space-y-5 p-5">
          <div>
            <div class="mb-2 flex items-center justify-between">
              <h3 class="font-bold">🎯 Missions</h3>
              <Button variant="ghost" size="sm" @click="state.view = 'progress'">Details <ArrowRight /></Button>
            </div>
            <div class="space-y-2.5">
              <div
                v-for="m in s.missions.daily.items"
                :key="m.id"
                class="rounded-lg border p-3"
                :class="m.completed && 'border-amber-400 bg-amber-50'"
              >
                <div class="flex items-baseline justify-between gap-2">
                  <span class="text-sm font-semibold">{{ m.desc }}</span>
                  <Badge variant="outline" class="border-amber-300 bg-amber-50 text-amber-800">+{{ m.xp }} XP</Badge>
                </div>
                <Progress :model-value="Math.min(m.progress, m.target)" :max="m.target" class="mt-2" />
                <div class="mt-1 text-xs text-muted-foreground">{{ fmtNum(Math.min(m.progress, m.target)) }}/{{ fmtNum(m.target) }} {{ m.unit }}<span v-if="m.completed"> · Done ✓</span></div>
              </div>
            </div>
            <p class="mt-2 text-xs text-muted-foreground">
              Weekly: {{ s.missions.weekly.items.filter((m) => m.completed).length }}/{{ s.missions.weekly.items.length }} done ·
              Monthly: {{ s.missions.monthly.items.filter((m) => m.completed).length }}/{{ s.missions.monthly.items.length }} done
            </p>
          </div>
          <div>
            <div class="mb-2 flex items-center justify-between">
              <h3 class="font-bold">🏅 Badges <span class="text-sm font-normal text-muted-foreground">({{ earnedBadges.length }}/{{ s.badges.length }})</span></h3>
              <Button variant="ghost" size="sm" @click="state.view = 'progress'">Details <ArrowRight /></Button>
            </div>
            <Progress :model-value="earnedBadges.length" :max="s.badges.length" />
            <div class="mt-2.5 flex flex-wrap items-center gap-2">
              <span
                v-for="b in earnedBadges.slice(0, 10)"
                :key="b.id"
                :title="`${b.name} — ${b.desc} (+${b.xp} XP)`"
                class="rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-xl leading-none"
              >{{ b.icon }}</span>
              <span v-if="earnedBadges.length > 10" class="text-xs text-muted-foreground">+{{ earnedBadges.length - 10 }} more</span>
              <span v-if="!earnedBadges.length" class="text-xs text-muted-foreground">No badges yet — log a session to earn your first!</span>
            </div>
          </div>
        </CardContent>
      </Card>

      <!-- Currently reading + recent -->
      <div class="space-y-6">
        <Card>
          <CardHeader class="pb-3"><CardTitle>📕 Currently Reading</CardTitle></CardHeader>
          <CardContent>
            <div v-if="s.currentlyReading.length" class="divide-y">
              <div v-for="b in s.currentlyReading" :key="b.id" class="flex items-center gap-3 py-2.5">
                <div class="min-w-0 flex-1">
                  <div class="truncate font-semibold">{{ b.title }}</div>
                  <div class="text-xs text-muted-foreground">{{ b.author || 'unknown author' }}<span v-if="b.pages"> · p.{{ b.currentPage }}/{{ b.pages }}</span></div>
                </div>
                <Button size="sm" @click="startTimer(b.id)"><Timer /> Read</Button>
                <Button size="sm" variant="outline" @click="openDetail(b.id)">Details</Button>
              </div>
            </div>
            <p v-else class="text-sm text-muted-foreground">Nothing in progress. Pick a book from your library and press “Read”.</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader class="pb-3"><CardTitle>🕘 Recent activity</CardTitle></CardHeader>
          <CardContent>
            <div v-if="s.recentLogs.length" class="divide-y">
              <div v-for="l in s.recentLogs" :key="l.id" class="flex items-baseline gap-3 py-2">
                <span class="whitespace-nowrap text-sm font-semibold">{{ l.date }}</span>
                <span class="min-w-0 break-words text-sm"><b>{{ l.bookTitle }}</b> — {{ l.minutes ? fmtMinutes(l.minutes) : '' }}<span v-if="l.minutes && l.pages"> · </span>{{ l.pages ? `${l.pages}p` : '' }}<span v-if="l.note" class="text-muted-foreground"> “{{ l.note }}”</span></span>
              </div>
            </div>
            <p v-else class="text-sm text-muted-foreground">No sessions yet — start the timer or log a session.</p>
          </CardContent>
        </Card>
      </div>
    </div>

    <!-- This month -->
    <Card>
      <CardHeader class="pb-3"><CardTitle>🗓️ This month</CardTitle></CardHeader>
      <CardContent>
        <CalendarGrid
          :cursor="new Date()"
          :calendar="s.calendar"
          :finished-days="finishedDays"
          :selectable="false"
          @select="goToDay"
        />
        <p class="mt-2 text-xs text-muted-foreground">Darker green = more minutes read that day. Click a day to open it in the Read Log.</p>
      </CardContent>
    </Card>
  </div>
</template>
