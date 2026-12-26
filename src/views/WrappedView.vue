<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { ChevronLeft, ChevronRight, Download, Share2, Sparkles } from 'lucide-vue-next';
import { api, fmtMinutes, fmtNum, todayStr } from '@/lib/api';
import { toast } from '@/lib/store';

const year = ref(new Date().getFullYear());
const data = ref(null);
const slide = ref(0);
const canvas = ref(null);
const dataUrl = ref('');
const loading = ref(false);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const YEARS = Array.from({ length: 6 }, (_, i) => new Date().getFullYear() - i);

const SLIDES = ['Cover', 'Pages & time', 'Books finished', 'Reading habit', 'Top book', 'Genres & authors', 'Your year in bars'];

async function load() {
  loading.value = true;
  try {
    data.value = await api(`/api/wrapped?year=${year.value}&today=${todayStr()}`);
    slide.value = 0;
    await draw();
  } catch (e) {
    toast(e.message, true);
  } finally {
    loading.value = false;
  }
}
watch(year, load);
onMounted(load);

function next() { if (data.value && slide.value < SLIDES.length - 1) { slide.value++; if (slide.value === SLIDES.length - 1) draw(); } }
function prev() { if (slide.value > 0) slide.value--; }
function onKey(e) {
  if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
  if (e.key === 'ArrowRight') next();
  if (e.key === 'ArrowLeft') prev();
}
onMounted(() => window.addEventListener('keydown', onKey));
onUnmounted(() => window.removeEventListener('keydown', onKey));

const t = computed(() => data.value?.totals || {});
const maxMonthPages = computed(() => Math.max(1, ...data.value.byMonth.map((m) => m.pages)));

/* Shareable 1080x1350 Wrapped card */
function trunc(ctx, text, maxWidth) {
  let s = String(text || '');
  while (s.length > 3 && ctx.measureText(s + '…').width > maxWidth) s = s.slice(0, -1);
  return ctx.measureText(s).width > maxWidth ? s : s + (String(text).length > s.length ? '…' : '');
}
async function draw() {
  const r = data.value;
  if (!r) return;
  await nextTick();
  const cv = canvas.value;
  if (!cv) return;
  const ctx = cv.getContext('2d');
  const W = cv.width; const H = cv.height;
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#0f2a1d'); g.addColorStop(0.55, '#235436'); g.addColorStop(1, '#b5651d');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(255,255,255,.06)';
  for (const [cx, cy, rr] of [[100, 140, 240], [980, 350, 180], [180, 1150, 280], [920, 1220, 210]]) {
    ctx.beginPath(); ctx.arc(cx, cy, rr, 0, 7); ctx.fill();
  }
  ctx.strokeStyle = '#f5b84c'; ctx.lineWidth = 6; ctx.strokeRect(36, 36, W - 72, H - 72);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#f5b84c'; ctx.font = '700 32px Georgia, serif';
  ctx.fillText('📚  B O O K T R A C K E R   W R A P P E D', W / 2, 110);
  ctx.fillStyle = '#ffffff'; ctx.font = '800 132px Georgia, serif';
  ctx.fillText(String(r.year), W / 2, 245);
  ctx.font = 'italic 42px Georgia, serif'; ctx.fillStyle = '#ffe9bd';
  ctx.fillText('My Year in Reading', W / 2, 310);
  ctx.font = '32px Georgia, serif'; ctx.fillStyle = '#d9ead9';
  ctx.fillText('@' + r.username, W / 2, 360);

  const stats = [
    [fmtNum(r.totals.pages), 'Pages read'],
    [fmtMinutes(r.totals.minutes), 'Time reading'],
    [String(r.totals.booksFinished), 'Books finished'],
    [String(r.totals.activeDays), 'Days read'],
  ];
  const boxW = (W - 160 - 24) / 2; const boxH = 150; const x0 = 80; const y0 = 410;
  stats.forEach(([v, l], i) => {
    const x = x0 + (i % 2) * (boxW + 24); const y = y0 + Math.floor(i / 2) * (boxH + 24);
    ctx.fillStyle = 'rgba(255,255,255,.12)';
    ctx.beginPath(); ctx.roundRect(x, y, boxW, boxH, 20); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.font = '800 58px Verdana, sans-serif';
    ctx.fillText(v, x + boxW / 2, y + 78);
    ctx.font = '28px Verdana, sans-serif'; ctx.fillStyle = '#ffe9bd';
    ctx.fillText(l, x + boxW / 2, y + 122);
  });

  let y = y0 + 2 * (boxH + 24) + 40;
  ctx.textAlign = 'left'; ctx.fillStyle = '#f5b84c'; ctx.font = '700 34px Georgia, serif';
  ctx.fillText('Most-read books', 80, y); y += 50;
  ctx.font = '34px Georgia, serif';
  if (r.topBooks.length) {
    r.topBooks.slice(0, 4).forEach((b, i) => {
      ctx.fillStyle = '#ffffff';
      ctx.fillText(`${i + 1}. ${trunc(ctx, b.title, W - 160 - 140)}`, 80, y);
      ctx.textAlign = 'right'; ctx.fillStyle = '#ffe9bd';
      ctx.fillText(b.pages ? `${b.pages}p` : fmtMinutes(b.minutes), W - 80, y);
      ctx.textAlign = 'left'; y += 46;
    });
  } else {
    ctx.fillStyle = '#d9ead9'; ctx.fillText('No logs this year — your story starts now!', 80, y); y += 46;
  }
  y += 20;
  ctx.fillStyle = 'rgba(255,255,255,.14)';
  ctx.beginPath(); ctx.roundRect(W / 2 - 370, y, 740, 84, 42); ctx.fill();
  ctx.textAlign = 'center'; ctx.fillStyle = '#ffffff'; ctx.font = '700 36px Verdana, sans-serif';
  ctx.fillText(`🔥 ${r.streaks.longest}-day streak · Lv ${r.level.level} ${r.level.title}`, W / 2, y + 56);
  ctx.font = '28px Georgia, serif'; ctx.fillStyle = 'rgba(255,255,255,.75)';
  ctx.fillText(`Wrapped ${r.year} · made with BookTracker`, W / 2, H - 70);
  dataUrl.value = cv.toDataURL('image/png');
}
function fileName() {
  return `booktracker-wrapped-${data.value?.year || year.value}.png`;
}
function download() {
  canvas.value?.toBlob((blob) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = fileName();
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }, 'image/png');
}
function wrappedText() {
  const r = data.value;
  const top = r.topBooks.slice(0, 3).map((b, i) => `${i + 1}. ${b.title} (${b.pages}p)`).join('\n');
  return `📚 My ${r.year} Reading Wrapped — @${r.username}\n` +
    `📖 ${fmtNum(r.totals.pages)} pages · ⏱ ${fmtMinutes(r.totals.minutes)} · ✅ ${r.totals.booksFinished} books finished · 🗓 ${r.totals.activeDays} days read · 🔥 ${r.streaks.longest}-day streak\n` +
    (top ? `Top books:\n${top}\n` : '') +
    `Lv ${r.level.level} ${r.level.title}`;
}
async function share() {
  const r = data.value; if (!r) return;
  const blob = await new Promise((res) => canvas.value.toBlob(res, 'image/png'));
  const file = blob ? new File([blob], fileName(), { type: 'image/png' }) : null;
  try {
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: `My ${r.year} Reading Wrapped`, text: wrappedText() });
      toast('Shared! 🎉');
    } else if (navigator.share) {
      await navigator.share({ title: `My ${r.year} Reading Wrapped`, text: wrappedText() });
    } else {
      download();
      toast('Sharing not supported here — card downloaded instead ⬇');
    }
  } catch (e) { if (e.name !== 'AbortError') toast('Share failed — download the card instead.', true); }
}
</script>

<template>
  <div class="mx-auto max-w-3xl space-y-4">
    <div class="flex flex-wrap items-center gap-2">
      <h2 class="font-bold text-xl">✨ Reading Wrapped</h2>
      <span class="text-sm text-muted-foreground">Your year in story cards</span>
      <div class="ml-auto flex gap-1.5">
        <Button v-for="y in YEARS" :key="y" size="sm" :variant="year === y ? 'default' : 'outline'" @click="year = y">{{ y }}</Button>
      </div>
    </div>

    <p v-if="loading" class="text-sm text-muted-foreground">Building your story…</p>

    <template v-else-if="data">
      <!-- story progress dots -->
      <div class="flex items-center gap-1.5">
        <button
          v-for="(_, i) in SLIDES"
          :key="i"
          type="button"
          :title="SLIDES[i]"
          class="h-2 flex-1 rounded-full transition"
          :class="i <= slide ? 'bg-primary' : 'bg-secondary'"
          @click="slide = i; if (i === SLIDES.length - 1) draw()"
        />
      </div>

      <!-- Slide 1: cover -->
      <Card v-if="slide === 0" class="border-none bg-gradient-to-br from-primary via-green-800 to-amber-700 text-primary-foreground">
        <CardContent class="flex min-h-[380px] flex-col items-center justify-center space-y-3 p-10 text-center">
          <div class="text-5xl">📚✨</div>
          <div class="text-lg uppercase tracking-[0.3em] text-amber-300">BookTracker Wrapped</div>
          <div class="text-8xl font-black">{{ data.year }}</div>
          <div class="text-2xl font-semibold">My Year in Reading</div>
          <div class="text-sm opacity-80">@{{ data.username }}</div>
          <Badge variant="outline" class="mt-3 border-amber-300/60 bg-white/10 text-amber-100">
            <Sparkles class="mr-1 size-3.5" /> {{ SLIDES.length }} story cards
          </Badge>
        </CardContent>
      </Card>

      <!-- Slide 2: pages & time -->
      <Card v-else-if="slide === 1" class="border-none bg-gradient-to-br from-[#1e3d27] to-[#2f5d3a] text-white">
        <CardContent class="flex min-h-[380px] flex-col items-center justify-center space-y-4 p-10 text-center">
          <div class="text-sm uppercase tracking-widest text-amber-300">The numbers</div>
          <div class="text-7xl font-black text-amber-300">{{ fmtNum(t.pages) }}</div>
          <div class="text-2xl">pages read in {{ data.year }}</div>
          <div class="mt-4 grid w-full max-w-md grid-cols-3 gap-3">
            <div class="rounded-xl bg-white/10 p-3"><div class="text-xl font-bold">{{ fmtMinutes(t.minutes) }}</div><div class="text-xs opacity-80">reading time</div></div>
            <div class="rounded-xl bg-white/10 p-3"><div class="text-xl font-bold">{{ t.sessions }}</div><div class="text-xs opacity-80">sessions</div></div>
            <div class="rounded-xl bg-white/10 p-3"><div class="text-xl font-bold">+{{ fmtNum(t.xp) }}</div><div class="text-xs opacity-80">XP earned</div></div>
          </div>
        </CardContent>
      </Card>

      <!-- Slide 3: books finished -->
      <Card v-else-if="slide === 2" class="border-none bg-gradient-to-br from-[#7a4a12] to-[#b5651d] text-white">
        <CardContent class="flex min-h-[380px] flex-col items-center justify-center space-y-4 p-10 text-center">
          <div class="text-sm uppercase tracking-widest text-amber-200">Books completed</div>
          <div class="text-7xl font-black">{{ t.booksFinished }}</div>
          <div class="text-xl">{{ t.booksFinished === 1 ? 'book finished' : 'books finished' }}</div>
          <div v-if="data.finishedTitles.length" class="mt-3 w-full max-w-lg space-y-1.5 text-left">
            <div v-for="(title, i) in data.finishedTitles.slice(0, 6)" :key="i" class="rounded-lg bg-white/10 px-4 py-2 text-sm">
              🏁 {{ title }}
            </div>
            <div v-if="data.finishedTitles.length > 6" class="text-center text-xs opacity-80">+{{ data.finishedTitles.length - 6 }} more</div>
          </div>
          <p v-else class="text-sm opacity-80">No finished books this year yet — there's still time!</p>
        </CardContent>
      </Card>

      <!-- Slide 4: reading habit -->
      <Card v-else-if="slide === 3" class="border-none bg-gradient-to-br from-[#3b2b4a] to-[#6d3b5e] text-white">
        <CardContent class="flex min-h-[380px] flex-col items-center justify-center space-y-4 p-10 text-center">
          <div class="text-sm uppercase tracking-widest text-amber-200">Your reading habit</div>
          <div class="text-6xl font-black">🔥 {{ data.streaks.longest }}</div>
          <div class="text-xl">day longest streak</div>
          <div class="mt-4 grid w-full max-w-md grid-cols-3 gap-3">
            <div class="rounded-xl bg-white/10 p-3"><div class="text-xl font-bold">{{ t.activeDays }}</div><div class="text-xs opacity-80">days read</div></div>
            <div class="rounded-xl bg-white/10 p-3"><div class="text-xl font-bold">{{ t.avgPagesPerActiveDay }}p</div><div class="text-xs opacity-80">avg / active day</div></div>
            <div class="rounded-xl bg-white/10 p-3"><div class="text-xl font-bold">{{ t.notes }}</div><div class="text-xs opacity-80">notes written</div></div>
          </div>
          <p v-if="t.bestDay" class="text-sm opacity-90">🏅 Best day: {{ t.bestDay.date }} — {{ fmtNum(t.bestDay.pages) }} pages · {{ fmtMinutes(t.bestDay.minutes) }}</p>
        </CardContent>
      </Card>

      <!-- Slide 5: top book -->
      <Card v-else-if="slide === 4" class="border-none bg-gradient-to-br from-[#164e63] to-[#0e7490] text-white">
        <CardContent class="flex min-h-[380px] flex-col items-center justify-center space-y-3 p-10 text-center">
          <div class="text-sm uppercase tracking-widest text-amber-200">Most-read book</div>
          <template v-if="data.topBooks[0]">
            <div class="text-6xl">📖</div>
            <div class="max-w-xl text-3xl font-extrabold leading-tight">{{ data.topBooks[0].title }}</div>
            <div class="text-base opacity-90">{{ data.topBooks[0].author || 'Unknown author' }}</div>
            <Badge variant="outline" class="mt-2 border-white/40 bg-white/10 text-white">
              {{ fmtNum(data.topBooks[0].pages) }} pages · {{ fmtMinutes(data.topBooks[0].minutes) }}
            </Badge>
            <div v-if="data.topBooks.length > 1" class="mt-4 w-full max-w-md space-y-1 text-left text-sm">
              <div v-for="(b, i) in data.topBooks.slice(1, 4)" :key="i" class="flex justify-between rounded bg-white/10 px-3 py-1.5">
                <span class="truncate">{{ i + 2 }}. {{ b.title }}</span>
                <span class="ml-2 whitespace-nowrap opacity-80">{{ b.pages }}p</span>
              </div>
            </div>
          </template>
          <p v-else class="text-sm opacity-80">No books logged this year yet.</p>
        </CardContent>
      </Card>

      <!-- Slide 6: genres & authors -->
      <Card v-else-if="slide === 5" class="border-none bg-gradient-to-br from-[#5b1d1d] to-[#9a3412] text-white">
        <CardContent class="flex min-h-[380px] flex-col items-center justify-center space-y-5 p-10 text-center">
          <div class="text-sm uppercase tracking-widest text-amber-200">Your taste</div>
          <div class="text-3xl font-bold">Genres &amp; authors</div>
          <div v-if="data.genres.length" class="flex flex-wrap justify-center gap-2">
            <Badge v-for="g in data.genres" :key="g.name" variant="outline" class="border-white/40 bg-white/10 px-3 py-1 text-sm text-white">
              {{ g.name }} · {{ g.count }}
            </Badge>
          </div>
          <p v-else class="text-sm opacity-80">Add genres to your books to see your favourite themes here.</p>
          <div v-if="data.topAuthors.length" class="w-full max-w-md space-y-1 text-left text-sm">
            <div v-for="(a, i) in data.topAuthors" :key="i" class="flex justify-between rounded bg-white/10 px-3 py-1.5">
              <span class="truncate">✍️ {{ a.name }}</span><span class="ml-2 whitespace-nowrap opacity-80">{{ a.count }} book{{ a.count === 1 ? '' : 's' }}</span>
            </div>
          </div>
        </CardContent>
      </Card>

      <!-- Slide 7: month bars + share card -->
      <Card v-else class="border-none bg-gradient-to-br from-[#1e3d27] via-[#2f5d3a] to-[#7a4a12] text-white">
        <CardContent class="min-h-[380px] space-y-5 p-8">
          <div class="text-center">
            <div class="text-sm uppercase tracking-widest text-amber-300">Your year in bars</div>
            <div class="text-2xl font-bold">Pages per month</div>
          </div>
          <div class="flex h-44 items-end gap-2">
            <div v-for="m in data.byMonth" :key="m.month" class="flex flex-1 flex-col items-center gap-1">
              <div class="text-[10px] opacity-80">{{ m.pages || '' }}</div>
              <div class="w-full rounded-t bg-amber-300/90 transition-all" :style="`height: ${Math.max(2, (m.pages / maxMonthPages) * 120)}px`" :title="`${MONTHS[m.month - 1]}: ${m.pages} pages`" />
              <div class="text-xs opacity-90">{{ MONTHS[m.month - 1] }}</div>
            </div>
          </div>
          <div class="flex flex-wrap justify-center gap-2 pt-2">
            <Button variant="secondary" @click="download()"><Download /> Download Wrapped PNG</Button>
            <Button variant="outline" class="border-white/40 bg-white/10 text-white hover:bg-white/20" @click="share"><Share2 /> Share</Button>
          </div>
          <div class="flex justify-center pt-3">
            <canvas ref="canvas" width="1080" height="1350" class="hidden" />
            <img :src="dataUrl" v-if="dataUrl" alt="Reading Wrapped card" class="max-h-72 rounded-lg shadow-xl">
          </div>
        </CardContent>
      </Card>

      <!-- navigation -->
      <div class="flex items-center justify-between gap-3">
        <Button variant="outline" :disabled="slide === 0" @click="prev"><ChevronLeft /> Back</Button>
        <span class="text-sm text-muted-foreground">{{ slide + 1 }} / {{ SLIDES.length }} · {{ SLIDES[slide] }}</span>
        <Button :disabled="slide === SLIDES.length - 1" @click="next">Next <ChevronRight /></Button>
      </div>
    </template>

    <Card v-else>
      <CardHeader><CardTitle>No data yet</CardTitle></CardHeader>
      <CardContent class="text-sm text-muted-foreground">Log a reading session to start building your {{ year }} Wrapped story.</CardContent>
    </Card>
  </div>
</template>
