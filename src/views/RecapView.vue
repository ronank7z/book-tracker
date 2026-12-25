<script setup>
import { onMounted, ref, watch } from 'vue';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ChevronLeft, ChevronRight, Download, Share2, Copy } from 'lucide-vue-next';
import { api, fmtMinutes, fmtNum, todayStr } from '@/lib/api';
import { toast } from '@/lib/store';
import { cn } from '@/lib/utils';

const PERIODS = [
  ['month', 'This month'],
  ['year', 'This year'],
  ['all', 'All time'],
];
const period = ref('month');
const anchor = ref(todayStr());
const recap = ref(null);
const canvas = ref(null);

const tiles = (r) => [
  [r.totals.booksFinished, 'books finished'],
  [fmtNum(r.totals.pages), 'pages read'],
  [fmtMinutes(r.totals.minutes), 'reading time'],
  [r.totals.sessions, 'sessions'],
  [r.totals.activeDays, 'active days'],
  [fmtMinutes(r.totals.avgMinutesPerActiveDay), 'avg / active day'],
];

async function load() {
  try {
    const r = await api(`/api/recap?period=${period.value}&date=${anchor.value}`);
    recap.value = r;
    draw(r);
  } catch (e) {
    toast(e.message, true);
  }
}
function shift(dir) {
  if (period.value === 'all') return;
  const d = new Date(anchor.value + 'T12:00:00');
  if (period.value === 'month') d.setMonth(d.getMonth() + dir);
  else d.setFullYear(d.getFullYear() + dir);
  anchor.value = todayStr(d);
}
watch([period, anchor], load);
onMounted(load);

function trunc(ctx, text, maxWidth) {
  let t = String(text || '');
  while (t.length > 3 && ctx.measureText(t + '…').width > maxWidth) t = t.slice(0, -1);
  return ctx.measureText(t).width > maxWidth ? t : t + (String(text).length > t.length ? '…' : '');
}
function draw(r) {
  const cv = canvas.value;
  if (!cv) return;
  const ctx = cv.getContext('2d');
  const W = cv.width; const H = cv.height;
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#1e3d27'); g.addColorStop(0.55, '#2f5d3a'); g.addColorStop(1, '#7a4a12');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(255,255,255,.06)';
  for (const [cx, cy, rr] of [[90, 120, 220], [980, 300, 160], [200, 1180, 260], [900, 1250, 200]]) {
    ctx.beginPath(); ctx.arc(cx, cy, rr, 0, 7); ctx.fill();
  }
  ctx.strokeStyle = '#f5b84c'; ctx.lineWidth = 6; ctx.strokeRect(36, 36, W - 72, H - 72);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#f5b84c'; ctx.font = '700 34px Georgia, serif';
  ctx.fillText('📚  B O O K T R A C K E R', W / 2, 120);
  ctx.fillStyle = '#ffffff'; ctx.font = '700 92px Georgia, serif';
  ctx.fillText('Reading Recap', W / 2, 225);
  ctx.font = 'italic 44px Georgia, serif'; ctx.fillStyle = '#ffe9bd';
  ctx.fillText(r.label, W / 2, 295);
  ctx.font = '36px Georgia, serif'; ctx.fillStyle = '#d9ead9';
  ctx.fillText('@' + r.username, W / 2, 350);

  const t = r.totals;
  const stats = [
    [String(t.booksFinished), 'Books finished'],
    [fmtNum(t.pages), 'Pages read'],
    [fmtMinutes(t.minutes), 'Reading time'],
    [String(t.activeDays), 'Active days'],
  ];
  const boxW = (W - 160 - 24) / 2; const boxH = 150; const x0 = 80; const y0 = 400;
  stats.forEach(([v, l], i) => {
    const x = x0 + (i % 2) * (boxW + 24); const y = y0 + Math.floor(i / 2) * (boxH + 24);
    ctx.fillStyle = 'rgba(255,255,255,.12)';
    ctx.beginPath(); ctx.roundRect(x, y, boxW, boxH, 20); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.font = '800 58px Verdana, sans-serif';
    ctx.fillText(v, x + boxW / 2, y + 78);
    ctx.font = '30px Verdana, sans-serif'; ctx.fillStyle = '#ffe9bd';
    ctx.fillText(l, x + boxW / 2, y + 122);
  });

  let y = y0 + 2 * (boxH + 24) + 36;
  ctx.fillStyle = '#f5b84c'; ctx.font = '700 36px Georgia, serif'; ctx.textAlign = 'left';
  ctx.fillText('Top books this period', 80, y); y += 52;
  ctx.font = '34px Georgia, serif';
  if (r.topBooks.length) {
    r.topBooks.forEach((b, i) => {
      ctx.fillStyle = '#ffffff';
      ctx.fillText(`${i + 1}. ${trunc(ctx, b.title, W - 160 - 150)}`, 80, y);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#ffe9bd';
      ctx.fillText(b.pages ? `${b.pages}p` : fmtMinutes(b.minutes), W - 80, y);
      ctx.textAlign = 'left';
      y += 46;
    });
  } else {
    ctx.fillStyle = '#d9ead9'; ctx.fillText('No books logged in this period — yet!', 80, y); y += 46;
  }
  if (t.finishedTitles?.length) {
    y += 10;
    ctx.fillStyle = '#f5b84c'; ctx.font = '700 34px Georgia, serif';
    ctx.fillText('🏁 Finished', 80, y); y += 42;
    ctx.font = '32px Georgia, serif'; ctx.fillStyle = '#ffffff';
    for (const ft of t.finishedTitles.slice(0, 3)) { ctx.fillText('• ' + trunc(ctx, ft, W - 160), 80, y); y += 42; }
  }
  y += 16;
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255,255,255,.14)';
  ctx.beginPath(); ctx.roundRect(W / 2 - 340, y, 680, 84, 42); ctx.fill();
  ctx.fillStyle = '#ffffff'; ctx.font = '700 38px Verdana, sans-serif';
  ctx.fillText(`Lv ${r.level.level} · ${r.level.title} · 🏅 ${r.badgesEarned} badges`, W / 2, y + 56);
  y += 150;
  if (t.bestDay) {
    ctx.font = '32px Georgia, serif'; ctx.fillStyle = '#ffe9bd';
    ctx.fillText(`Best day: ${t.bestDay.date} — ${fmtMinutes(t.bestDay.minutes)} read`, W / 2, y);
  }
  ctx.font = '28px Georgia, serif'; ctx.fillStyle = 'rgba(255,255,255,.75)';
  ctx.fillText(`Generated ${new Date(r.generatedAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })} with BookTracker`, W / 2, H - 70);
}

function fileName() {
  const safe = (recap.value?.label || period.value).replace(/[^a-zA-Z0-9]+/g, '-').toLowerCase();
  return `booktracker-recap-${period.value}-${safe}.png`;
}
function download() {
  canvas.value.toBlob((blob) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = fileName();
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }, 'image/png');
}
function recapText(r) {
  const t = r.totals;
  const top = r.topBooks.map((b, i) => `${i + 1}. ${b.title} (${b.pages ? b.pages + ' pages' : fmtMinutes(b.minutes)})`).join('\n');
  return `📚 My BookTracker Reading Recap — ${r.label}\n` +
    `✅ ${t.booksFinished} finished · 📖 ${fmtNum(t.pages)} pages · ⏱ ${fmtMinutes(t.minutes)} read · 🗓 ${t.activeDays} active days\n` +
    (top ? `Top books:\n${top}\n` : '') +
    `Lv ${r.level.level} ${r.level.title} · 🏅 ${r.badgesEarned} badges earned`;
}
async function share() {
  const r = recap.value; if (!r) return;
  const text = recapText(r);
  const blob = await new Promise((res) => canvas.value.toBlob(res, 'image/png'));
  const file = blob ? new File([blob], fileName(), { type: 'image/png' }) : null;
  try {
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: 'My BookTracker reading recap', text });
      toast('Shared! 🎉');
    } else if (navigator.share) {
      await navigator.share({ title: 'My BookTracker reading recap', text });
    } else {
      download();
      toast('Sharing not supported here — card downloaded instead ⬇');
    }
  } catch (e) {
    if (e.name !== 'AbortError') toast('Share failed — download the card instead.', true);
  }
}
async function copyText() {
  if (!recap.value) return;
  try {
    await navigator.clipboard.writeText(recapText(recap.value));
    toast('Recap summary copied 📋');
  } catch {
    toast('Clipboard blocked by browser.', true);
  }
}
</script>

<template>
  <Card>
    <CardHeader>
      <CardTitle>🎴 Your reading recap — shareable card</CardTitle>
    </CardHeader>
    <CardContent class="space-y-4">
      <div class="flex flex-wrap items-center gap-2">
        <Button
          v-for="[val, label] in PERIODS"
          :key="val"
          size="sm"
          :variant="period === val ? 'default' : 'outline'"
          @click="period = val; anchor = todayStr()"
        >
          {{ label }}
        </Button>
        <span class="mx-1 h-5 w-px bg-border" />
        <Button size="sm" variant="ghost" :disabled="period === 'all'" @click="shift(-1)"><ChevronLeft /> Earlier</Button>
        <Button size="sm" variant="ghost" :disabled="period === 'all'" @click="shift(1)">Later <ChevronRight /></Button>
        <span v-if="recap" class="text-sm text-muted-foreground">· {{ recap.label }}</span>
      </div>

      <div v-if="recap" class="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-7">
        <Card v-for="[n, l] in tiles(recap)" :key="l">
          <CardContent class="p-3.5 text-center">
            <div class="text-xl font-extrabold">{{ n }}</div>
            <div class="text-xs text-muted-foreground">{{ l }}</div>
          </CardContent>
        </Card>
        <Card v-if="recap.totals.bestDay">
          <CardContent class="p-3.5 text-center">
            <div class="text-xl font-extrabold">🏅 {{ recap.totals.bestDay.date }}</div>
            <div class="text-xs text-muted-foreground">best day · {{ fmtMinutes(recap.totals.bestDay.minutes) }}</div>
          </CardContent>
        </Card>
      </div>

      <div class="flex flex-wrap gap-2">
        <Button @click="download()"><Download /> Download PNG card</Button>
        <Button variant="outline" @click="share"><Share2 /> Share card</Button>
        <Button variant="ghost" @click="copyText"><Copy /> Copy summary text</Button>
      </div>

      <div class="flex justify-center rounded-xl border bg-[repeating-conic-gradient(#f3ecdd_0%_25%,#fffdf8_0%_50%)] bg-[length:22px_22px] p-5">
        <canvas ref="canvas" width="1080" height="1350" class="h-auto max-w-[420px] rounded-lg shadow-xl" />
      </div>
      <p class="text-xs text-muted-foreground">The card is generated from your stats for the selected period — download it as a PNG or share it straight to social apps.</p>
    </CardContent>
  </Card>
</template>
