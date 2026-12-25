<script setup>
import { computed, ref, watch } from 'vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { todayStr } from '@/lib/api';
import { state, addLog } from '@/lib/store';

const open = computed({
  get: () => state.modal.log.open,
  set: (v) => { state.modal.log.open = v; },
});
const error = ref('');
const form = ref({ bookId: '', date: todayStr(), minutes: '', pages: '', note: '' });

const prevBookId = ref('');
watch(open, (isOpen) => {
  if (!isOpen) return;
  const p = state.modal.log.preset || {};
  let bookId = p.bookId ? String(p.bookId) : '';
  if (!bookId) {
    const firstReading = state.books.find((b) => b.status === 'reading');
    if (firstReading) bookId = String(firstReading.id);
    else if (state.books[0]) bookId = String(state.books[0].id);
  }
  form.value = {
    bookId,
    date: p.date || todayStr(),
    minutes: p.minutes ?? '',
    pages: '',
    note: '',
  };
  error.value = '';
  prevBookId.value = bookId;
  // Pre-fill "read pages" with the book's remaining pages
  // (total pages − current progress), so the log advances progress
  // without self-counting (auto-finish happens when remaining hits 0).
  const book = state.books.find((b) => String(b.id) === bookId);
  if (book && book.pages > 0) {
    const remaining = Math.max(0, book.pages - book.currentPage);
    form.value.pages = String(remaining);
  }
});
watch(() => form.bookId, (id) => {
  if (id === prevBookId.value) return;
  const book = state.books.find((b) => String(b.id) === id);
  if (book && book.pages > 0) {
    const remaining = Math.max(0, book.pages - book.currentPage);
    if (form.value.pages === '' || form.value.pages === '0') form.value.pages = String(remaining);
  }
});

async function submit() {
  error.value = '';
  if (!form.value.bookId) { error.value = 'Add a book to your library first.'; return; }
  try {
    await addLog({
      bookId: Number(form.value.bookId),
      date: form.value.date,
      minutes: form.value.minutes,
      pages: form.value.pages,
      note: form.value.note.trim(),
    });
    open.value = false;
  } catch (e) {
    error.value = e.message;
  }
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Log a reading session</DialogTitle>
      </DialogHeader>
      <form class="space-y-4" @submit.prevent="submit">
        <div class="space-y-1.5">
          <Label>Book</Label>
          <Select v-model="form.bookId">
            <SelectTrigger><SelectValue placeholder="Pick a book" /></SelectTrigger>
            <SelectContent>
              <SelectItem v-for="b in state.books" :key="b.id" :value="String(b.id)">
                {{ b.title }}{{ b.status === 'reading' ? ' (reading)' : '' }}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div class="space-y-1.5">
            <Label for="lf-date">Date</Label>
            <Input id="lf-date" v-model="form.date" type="date" required />
          </div>
          <div class="space-y-1.5">
            <Label for="lf-note">Note (optional)</Label>
            <Input id="lf-note" v-model="form.note" placeholder="Favourite chapter…" />
          </div>
          <div class="space-y-1.5">
            <Label for="lf-minutes">Minutes read</Label>
            <Input id="lf-minutes" v-model="form.minutes" type="number" min="0" placeholder="e.g. 45" />
          </div>
          <div class="space-y-1.5">
            <Label for="lf-pages">Pages read</Label>
            <Input id="lf-pages" v-model="form.pages" type="number" min="0" placeholder="e.g. 32" />
          </div>
        </div>
        <p class="text-xs text-muted-foreground">Earns XP: 1/min + 2/page (+50 when you finish the book, plus mission &amp; badge bonuses).</p>
        <p v-if="error" class="rounded-md bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive">{{ error }}</p>
        <DialogFooter>
          <Button type="button" variant="outline" @click="open = false">Cancel</Button>
          <Button type="submit">Save session</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
