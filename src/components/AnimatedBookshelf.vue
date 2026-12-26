<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Timer, Plus, Pencil } from 'lucide-vue-next';
import { STATUS_LABEL, fmtNum, stars } from '@/lib/api';

const props = defineProps({ books: { type: Array, required: true } });
const emit = defineEmits(['detail', 'edit', 'log', 'timer']);

const perShelf = ref(7);
function updatePerShelf() {
  perShelf.value = window.innerWidth < 480 ? 4 : window.innerWidth < 780 ? 5 : 7;
}
onMounted(() => { updatePerShelf(); window.addEventListener('resize', updatePerShelf); });
onUnmounted(() => window.removeEventListener('resize', updatePerShelf));

const PALETTES = [
  ['#1f4e3d', '#2e7d5b'], ['#7c2d12', '#b45309'], ['#1e3a8a', '#2563eb'],
  ['#581c87', '#7e22ce'], ['#831843', '#be185d'], ['#164e63', '#0891b2'],
  ['#3f3f46', '#71717a'], ['#713f12', '#ca8a04'], ['#14532d', '#16a34a'],
  ['#4c1d95', '#6d28d9'], ['#7f1d1d', '#dc2626'], ['#0f4c5c', '#0d9488'],
];
function hash(s) {
  let h = 2166136261;
  for (const ch of String(s || '')) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
const shelves = computed(() => {
  const rows = [];
  for (let i = 0; i < props.books.length; i += perShelf.value) {
    rows.push(props.books.slice(i, i + perShelf.value).map((book, j) => {
      const idx = i + j;
      const [dark, light] = PALETTES[hash(book.title + book.author) % PALETTES.length];
      const pages = Number(book.pages) || 0;
      const width = pages ? Math.min(66, Math.max(42, 42 + Math.round(pages / 28))) : 48;
      const height = pages ? Math.min(210, Math.max(155, 155 + Math.round(pages / 14))) : 172;
      const pct = pages > 0 ? Math.min(100, Math.round((book.currentPage / pages) * 100)) : 0;
      return {
        book, idx, width, height, pct,
        style: {
          width: `${width}px`,
          height: `${height}px`,
          background: book.coverUrl
            ? `linear-gradient(180deg, rgba(0,0,0,.35), rgba(0,0,0,.65)), url("${book.coverUrl}") center/110% auto no-repeat, linear-gradient(160deg, ${dark}, ${light})`
            : `linear-gradient(160deg, ${light} 0%, ${dark} 100%)`,
          animationDelay: `${Math.min(idx * 45, 520)}ms`,
        },
      };
    }));
  }
  return rows;
});
const statusVariant = { want: 'secondary', reading: 'default', finished: 'outline', dropped: 'destructive' };
</script>

<template>
  <div class="space-y-0">
    <div v-if="!books.length" class="rounded-xl border border-dashed py-16 text-center text-muted-foreground">
      <div class="text-5xl">📚</div>
      <p class="mt-2">Your bookshelf is empty — look up an ISBN/ASIN or add a book to fill it.</p>
    </div>

    <div v-for="(row, ri) in shelves" :key="ri" class="relative">
      <!-- shelf backdrop & books -->
      <div class="shelf-backdrop relative rounded-t-lg px-4 pt-8 shadow-inner">
        <div class="shelf-glow-layer pointer-events-none absolute inset-0 rounded-t-lg" />
        <div class="relative flex min-h-[225px] items-end justify-center gap-2 overflow-visible pb-2">
          <div
            v-for="item in row"
            :key="item.book.id"
            role="button"
            tabindex="0"
            class="shelf-book group relative flex shrink-0 cursor-pointer flex-col items-center justify-between rounded-t-[4px] rounded-b-[2px] border border-black/25 px-1.5 py-2.5 text-left text-white"
            :style="item.style"
            :title="`${item.book.title}${item.book.author ? ' — ' + item.book.author : ''}`"
            @click="emit('detail', item.book.id)"
            @keydown.enter.prevent="emit('detail', item.book.id)"
            @keydown.space.prevent="emit('detail', item.book.id)"
          >
            <!-- top band / decorative rule -->
            <span class="pointer-events-none absolute inset-x-2 top-4 h-px bg-white/35" />
            <span class="pointer-events-none absolute inset-x-2 bottom-5 h-px bg-white/25" />

            <!-- vertical title on the spine -->
            <span
              class="relative mx-auto mt-2 overflow-hidden text-center text-[12px] font-bold tracking-wide"
              style="writing-mode: vertical-rl; text-orientation: mixed; max-height: 150px; text-shadow: 0 1px 2px rgba(0,0,0,.6)"
            >
              {{ item.book.title }}
            </span>

            <!-- status / rating at base of spine -->
            <span class="relative flex w-full flex-col items-center gap-0.5">
              <span v-if="item.book.rating" class="text-[9px] text-amber-300">{{ '★'.repeat(item.book.rating) }}</span>
              <span v-if="item.book.status === 'finished'" class="text-[11px]" title="Finished">🏁</span>
              <span v-else-if="item.book.status === 'reading'" class="text-[10px]" title="Reading">📖</span>
            </span>

            <!-- reading progress along bottom edge -->
            <span
              v-if="item.pct > 0"
              class="pointer-events-none absolute inset-x-0 bottom-0 bg-amber-300/90"
              :style="`height: ${Math.max(3, Math.round(item.pct / 6))}px`"
            />

            <!-- hover popover card with quick actions -->
            <span
              :class="[
                'pointer-events-none absolute bottom-[calc(100%+14px)] z-30 w-52 max-w-[82vw] rounded-lg border bg-card p-3 text-left text-card-foreground opacity-0 shadow-xl transition-all duration-200 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-visible:pointer-events-auto group-focus-visible:opacity-100',
                j === 0 ? 'left-0' : j === row.length - 1 ? 'right-0' : 'left-1/2 -translate-x-1/2',
              ]"
              @click.stop
            >
              <span class="block truncate text-sm font-bold leading-tight">{{ item.book.title }}</span>
              <span class="block truncate text-xs text-muted-foreground">{{ item.book.author || 'Unknown author' }}</span>
              <span class="mt-1.5 flex flex-wrap items-center gap-1.5">
                <Badge :variant="statusVariant[item.book.status] || 'secondary'" class="text-[10px]">{{ STATUS_LABEL[item.book.status] || item.book.status }}</Badge>
                <span v-if="item.book.rating" class="text-xs text-amber-500">{{ stars(item.book.rating) }}</span>
                <span v-if="item.book.pages" class="text-[11px] text-muted-foreground">{{ item.book.currentPage }}/{{ item.book.pages }}p</span>
              </span>
              <span class="mt-2 flex gap-1">
                <Button size="sm" class="h-7 px-2 text-[11px]" @click.stop="emit('timer', item.book.id)"><Timer class="size-3" /> Read</Button>
                <Button size="sm" variant="outline" class="h-7 px-2 text-[11px]" @click.stop="emit('log', item.book.id)"><Plus class="size-3" /> Log</Button>
                <Button size="sm" variant="ghost" class="h-7 px-2 text-[11px]" @click.stop="emit('edit', item.book.id)"><Pencil class="size-3" /></Button>
              </span>
            </span>
          </div>
        </div>
      </div>
      <!-- wooden plank -->
      <div class="shelf-plank relative h-4 rounded-b-md">
        <span class="absolute inset-x-6 top-1 h-px bg-white/20" />
      </div>
      <div class="h-4" />
    </div>

    <p class="mt-2 text-center text-xs text-muted-foreground">
      {{ fmtNum(books.length) }} book{{ books.length === 1 ? '' : 's' }} on your shelf · hover a spine to pull it out, click to see notes &amp; log
    </p>
  </div>
</template>
