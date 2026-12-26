<script setup>
import { computed, ref } from 'vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Search, Plus, BookPlus, LayoutGrid, Library } from 'lucide-vue-next';
import BookCard from '@/components/BookCard.vue';
import AnimatedBookshelf from '@/components/AnimatedBookshelf.vue';
import { api, SRC_LABELS } from '@/lib/api';
import { state, toast, openBookForm, openDetail, openLogForm, startTimer } from '@/lib/store';

const displayMode = ref('shelf');
const code = ref('');
const titleQuery = ref('');
const looking = ref(false);
const searching = ref(false);
const hits = ref([]);

const STATUSES = [
  ['', 'All'],
  ['want', 'Want to read'],
  ['reading', 'Reading'],
  ['finished', 'Finished'],
  ['dropped', 'Dropped'],
];

const filtered = computed(() => state.books.filter((b) => {
  if (state.libStatus && b.status !== state.libStatus) return false;
  if (state.libQuery && ![b.title, b.author, b.isbn, b.asin].join(' ').toLowerCase().includes(state.libQuery)) return false;
  return true;
}));

async function doLookup() {
  if (!code.value.trim()) { toast('Enter an ISBN or ASIN first.', true); return; }
  looking.value = true;
  try {
    const r = await api('/api/books/lookup', { method: 'POST', body: JSON.stringify({ code: code.value.trim() }) });
    if (r.found) {
      toast(`Found via ${SRC_LABELS[r.source] || r.source} ✓ — check & edit, then Save`);
      openBookForm({ ...r.book, source: 'lookup' });
    } else {
      toast(r.error || 'Not found — fill the details manually.', true);
      openBookForm({ isbn: r.book?.isbn || '', asin: r.book?.asin || (r.isIsbn ? '' : r.code), source: 'manual' });
    }
  } catch (e) {
    toast(e.message, true);
  } finally {
    looking.value = false;
  }
}

async function doTitleSearch() {
  const q = titleQuery.value.trim();
  if (q.length < 2) { toast('Type at least 2 characters to search.', true); return; }
  searching.value = true;
  hits.value = [];
  try {
    const r = await api(`/api/books/search?q=${encodeURIComponent(q)}`);
    hits.value = r.results;
    if (!r.results.length) toast('No matches — try different words, or add the book manually.');
  } catch (e) {
    toast(e.message, true);
  } finally {
    searching.value = false;
  }
}
</script>

<template>
  <div class="space-y-6">
    <Card>
      <CardHeader>
        <CardTitle>Add a book — by ISBN / ASIN lookup, or manually</CardTitle>
      </CardHeader>
      <CardContent class="space-y-3">
        <div class="flex gap-2">
          <Input v-model="code" placeholder="ISBN (978…) or ASIN (B0…) — e.g. 9780132350884 or B07YBTCMPH" @keyup.enter="doLookup" />
          <Button :disabled="looking" @click="doLookup"><Search /> {{ looking ? 'Looking up…' : 'Look up' }}</Button>
        </div>
        <div class="flex gap-2">
          <Input v-model="titleQuery" placeholder="Search by title or author…" @keyup.enter="doTitleSearch" />
          <Button variant="outline" :disabled="searching" @click="doTitleSearch">{{ searching ? 'Searching…' : 'Search title' }}</Button>
        </div>
        <div v-if="hits.length" class="space-y-2">
          <button
            v-for="(h, i) in hits"
            :key="i"
            type="button"
            class="flex w-full items-center gap-3 rounded-lg border p-3 text-left transition hover:border-amber-400 hover:bg-accent/50"
            @click="openBookForm({ ...h, source: 'lookup' })"
          >
            <span class="text-2xl">📕</span>
            <span>
              <b>{{ h.title }}</b><br>
              <span class="text-sm text-muted-foreground">
                {{ h.author }}<span v-if="h.publishedYear"> · {{ h.publishedYear }}</span><span v-if="h.pages"> · {{ h.pages }}p</span><span v-if="h.isbn"> · ISBN {{ h.isbn }}</span>
              </span>
            </span>
          </button>
        </div>
        <p class="text-xs text-muted-foreground">
          Lookup fills title, author, cover, pages &amp; publisher automatically — everything stays editable before saving.
          ASIN-only codes (e.g. Kindle <span class="font-mono">B07YBTCMPH</span> → <i>The Perfect Son</i>) resolve via Goodreads/Amazon.
          No match? Just add it manually below.
        </p>
        <Button @click="openBookForm(null)"><BookPlus /> Add book manually</Button>
      </CardContent>
    </Card>

    <Card>
      <CardContent class="space-y-4 p-5">
        <div class="flex flex-wrap items-center gap-2">
          <Input v-model="state.libQuery" placeholder="Filter your shelf by title, author, ISBN, ASIN…" class="min-w-52 flex-1" />
          <div class="flex flex-wrap gap-1.5">
            <Button
              v-for="[val, label] in STATUSES"
              :key="label"
              size="sm"
              :variant="state.libStatus === val ? 'default' : 'outline'"
              @click="state.libStatus = val"
            >
              {{ label }}
            </Button>
          </div>
          <div class="flex gap-1 rounded-md border p-0.5">
            <Button size="sm" :variant="displayMode === 'shelf' ? 'secondary' : 'ghost'" class="h-7 px-2" @click="displayMode = 'shelf'">
              <Library class="size-4" /> Shelf
            </Button>
            <Button size="sm" :variant="displayMode === 'cards' ? 'secondary' : 'ghost'" class="h-7 px-2" @click="displayMode = 'cards'">
              <LayoutGrid class="size-4" /> Cards
            </Button>
          </div>
        </div>
        <AnimatedBookshelf
          v-if="filtered.length && displayMode === 'shelf'"
          :books="filtered"
          @detail="openDetail"
          @edit="(id) => openBookForm(state.books.find((x) => x.id === id))"
          @log="(id) => openLogForm({ bookId: id })"
          @timer="startTimer"
        />
        <div v-else-if="filtered.length" class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          <BookCard
            v-for="b in filtered"
            :key="b.id"
            :book="b"
            @detail="openDetail"
            @edit="(id) => openBookForm(state.books.find((x) => x.id === id))"
            @log="(id) => openLogForm({ bookId: id })"
            @timer="startTimer"
          />
        </div>
        <div v-else class="rounded-lg border border-dashed p-10 text-center text-muted-foreground">
          📭 No books here yet.<br>Look up a book by ISBN/ASIN above, search a title, or add one manually.
        </div>
      </CardContent>
    </Card>
  </div>
</template>
