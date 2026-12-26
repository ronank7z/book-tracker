<script setup>
import { computed, ref, watch } from 'vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Timer, Plus, Pencil, Trash2 } from 'lucide-vue-next';
import { api, fmtMinutes, stars, STATUS_LABEL } from '@/lib/api';
import { state, toast, refreshAll, rewardToasts, openBookForm, openLogForm, startTimer } from '@/lib/store';

const open = computed({
  get: () => state.modal.detail.open,
  set: (v) => { state.modal.detail.open = v; },
});
const detail = ref(null);
const loading = ref(false);
const imgOk = ref(true);
const noteBody = ref('');
const notePage = ref('');

const book = computed(() => detail.value?.book || null);

async function load() {
  const id = state.modal.detail.id;
  if (!id) return;
  loading.value = true;
  imgOk.value = true;
  try {
    detail.value = await api(`/api/books/${id}`);
  } catch (e) {
    toast(e.message, true);
    open.value = false;
  } finally {
    loading.value = false;
  }
}
watch([open, () => state.modal.detail.id], ([isOpen]) => { if (isOpen) load(); });
watch(() => state.detailRefreshTs, () => { if (open.value) load(); });

const statusVariant = { want: 'secondary', reading: 'default', finished: 'outline', dropped: 'destructive' };

async function addNote() {
  const body = noteBody.value.trim();
  if (!body) { toast('Write a note first.', true); return; }
  const beforeStats = state.stats;
  await api('/api/notes', { method: 'POST', body: JSON.stringify({ bookId: book.value.id, page: notePage.value, body }) });
  toast('Note saved ✍️ (+5 XP)');
  noteBody.value = '';
  notePage.value = '';
  await load();
  await refreshAll();
  rewardToasts(beforeStats).forEach((m) => toast(m));
}
async function deleteNote(note) {
  if (!confirm('Delete this note?')) return;
  await api(`/api/notes/${note.id}`, { method: 'DELETE' });
  toast('Note deleted');
  await load();
  refreshAll();
}
async function editNote(note) {
  const body = prompt('Edit note:', note.body || '');
  if (body == null || !body.trim()) return;
  await api(`/api/notes/${note.id}`, { method: 'PUT', body: JSON.stringify({ body: body.trim(), page: note.page }) });
  toast('Note updated');
  load();
}
async function deleteLog(log) {
  if (!confirm('Delete this session?')) return;
  await api(`/api/logs/${log.id}`, { method: 'DELETE' });
  toast('Session deleted');
  await load();
  await refreshAll();
  if (state.modal.detail.open) state.detailRefreshTs = Date.now();
}
function metaRows(b) {
  const pct = b.pages > 0 ? Math.min(100, Math.round((b.currentPage / b.pages) * 100)) : 0;
  return [
    ['Author', b.author], ['Genre', b.genre],
    ['Rating', b.rating ? `${stars(b.rating)} (${b.rating}/5)` : 'Not rated'],
    ['ISBN', b.isbn], ['ASIN', b.asin], ['Publisher', b.publisher],
    ['Published', b.publishedYear], ['Language', b.language],
    ['Pages', b.pages ? `${b.currentPage} / ${b.pages} read (${pct}%)` : ''],
    ['Started', b.startedAt], ['Finished', b.finishedAt],
    ['Added via', b.source === 'lookup' ? 'ISBN/ASIN lookup' : 'Manual'],
  ].filter(([, v]) => v !== '' && v != null);
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="max-w-3xl">
      <DialogHeader>
        <DialogTitle>{{ book?.title || 'Book' }}</DialogTitle>
      </DialogHeader>
      <p v-if="loading" class="text-sm text-muted-foreground">Loading…</p>
      <div v-else-if="book" class="space-y-6">
        <div class="flex flex-col gap-4 sm:flex-row">
          <div class="flex h-44 w-28 shrink-0 items-center justify-center overflow-hidden rounded bg-secondary">
            <img v-if="book.coverUrl && imgOk" :src="book.coverUrl" alt="cover" class="h-full w-full object-cover" @error="imgOk = false">
            <span v-else class="text-4xl font-bold text-muted-foreground/50">{{ (book.title || '?').charAt(0).toUpperCase() }}</span>
          </div>
          <div class="min-w-0 flex-1 space-y-2">
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-sm text-muted-foreground">{{ book.author || '' }}<span v-if="book.genre"> · {{ book.genre }}</span></span>
              <Badge :variant="statusVariant[book.status] || 'secondary'">{{ STATUS_LABEL[book.status] || book.status }}</Badge>
              <span v-if="book.rating" class="text-amber-500">{{ stars(book.rating) }}</span>
            </div>
            <Progress v-if="book.pages > 0" :model-value="book.currentPage" :max="book.pages" />
            <p v-if="book.description" class="break-words text-sm">{{ book.description }}</p>
            <div class="flex flex-wrap gap-2 pt-1">
              <Button size="sm" @click="open = false; startTimer(book.id)"><Timer /> Start/read timer</Button>
              <Button size="sm" variant="outline" @click="openLogForm({ bookId: book.id })"><Plus /> Log session</Button>
              <Button size="sm" variant="ghost" @click="openBookForm(book)"><Pencil /> Edit metadata</Button>
            </div>
          </div>
        </div>

        <div class="max-w-full overflow-x-auto rounded-md border">
          <table class="w-full min-w-[16rem] text-sm">
            <tbody>
              <tr v-for="[k, v] in metaRows(book)" :key="k" class="border-b last:border-0">
                <td class="w-32 shrink-0 whitespace-nowrap bg-muted/50 px-3 py-1.5 font-medium text-muted-foreground">{{ k }}</td>
                <td class="break-words px-3 py-1.5">{{ v }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <section class="space-y-3">
          <h3 class="font-semibold">✍️ Notes about this book <span class="text-sm font-normal text-muted-foreground">({{ detail.notes.length }})</span></h3>
          <div v-if="detail.notes.length" class="space-y-2">
            <div v-for="n in detail.notes" :key="n.id" class="rounded-lg border p-3">
              <div class="mb-1 flex items-center justify-between text-xs text-muted-foreground">
                <span>{{ n.createdAt.slice(0, 10) }}<span v-if="n.page"> · page {{ n.page }}</span></span>
                <span>
                  <Button variant="ghost" size="icon" class="size-7" title="Edit note" @click="editNote(n)"><Pencil /></Button>
                  <Button variant="ghost" size="icon" class="size-7 text-destructive" title="Delete note" @click="deleteNote(n)"><Trash2 /></Button>
                </span>
              </div>
              <p class="whitespace-pre-line text-sm">{{ n.body }}</p>
            </div>
          </div>
          <p v-else class="text-sm text-muted-foreground">No notes yet — jot down quotes, thoughts or questions while reading.</p>
          <div class="flex flex-wrap items-start gap-2">
            <div class="w-24 space-y-1.5">
              <Label for="note-page">Page</Label>
              <Input id="note-page" v-model="notePage" type="number" min="0" placeholder="opt." />
            </div>
            <div class="min-w-48 flex-1 space-y-1.5">
              <Label for="note-body">New note</Label>
              <Textarea id="note-body" v-model="noteBody" rows="2" placeholder="Write a note about this book…" />
            </div>
            <Button class="mt-6" @click="addNote">Add note</Button>
          </div>
        </section>

        <section class="space-y-2">
          <h3 class="font-semibold">🗓️ Reading log <span class="text-sm font-normal text-muted-foreground">({{ detail.logs.length }} sessions)</span></h3>
          <div v-if="detail.logs.length" class="divide-y rounded-lg border">
            <div v-for="l in detail.logs" :key="l.id" class="flex items-start gap-3 px-3 py-2">
              <span class="whitespace-nowrap text-sm font-semibold">{{ l.date }}</span>
              <span class="flex-1 text-sm">
                {{ l.minutes ? fmtMinutes(l.minutes) : '' }}<span v-if="l.minutes && l.pages"> · </span>{{ l.pages ? `${l.pages} pages` : '' }}
                <span v-if="l.note" class="block text-muted-foreground">“{{ l.note }}”</span>
              </span>
              <Button variant="ghost" size="icon" class="size-7 text-destructive" title="Delete session" @click="deleteLog(l)"><Trash2 /></Button>
            </div>
          </div>
          <p v-else class="text-sm text-muted-foreground">No sessions logged for this book yet.</p>
        </section>
      </div>
    </DialogContent>
  </Dialog>
</template>
