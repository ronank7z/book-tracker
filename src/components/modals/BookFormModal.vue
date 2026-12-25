<script setup>
import { computed, ref, watch } from 'vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Trash2 } from 'lucide-vue-next';
import { api } from '@/lib/api';
import { state, toast, refreshAll } from '@/lib/store';

const open = computed({
  get: () => state.modal.bookForm.open,
  set: (v) => { state.modal.bookForm.open = v; },
});
const isEdit = computed(() => !!form.value.id);
const error = ref('');
const coverOk = ref(true);

const blank = () => ({
  id: null, source: 'manual', title: '', author: '', genre: '', isbn: '', asin: '',
  publisher: '', publishedYear: '', pages: '', currentPage: '', language: '',
  status: 'want', rating: '0', coverUrl: '', description: '',
});
const form = ref(blank());

watch(open, (isOpen) => {
  if (!isOpen) return;
  const b = state.modal.bookForm.book || {};
  form.value = {
    ...blank(), ...b,
    id: b.id || null,
    publishedYear: b.publishedYear || '',
    pages: b.pages || '',
    currentPage: b.currentPage || '',
    rating: String(b.rating || 0),
    source: b.source || 'manual',
  };
  error.value = '';
  coverOk.value = true;
});

async function submit() {
  error.value = '';
  try {
    if (form.value.id) {
      await api(`/api/books/${form.value.id}`, { method: 'PUT', body: JSON.stringify(form.value) });
      toast('Book updated ✅');
    } else {
      await api('/api/books', { method: 'POST', body: JSON.stringify(form.value) });
      toast('Book added to your library 📚');
    }
    const editedId = form.value.id;
    open.value = false;
    await refreshAll();
    if (editedId && state.modal.detail.open && state.modal.detail.id === editedId) {
      state.detailRefreshTs = Date.now();
    }
  } catch (e) {
    error.value = e.message;
  }
}

async function remove() {
  if (!confirm(`Delete “${form.value.title || 'this book'}” and all its logs & notes?`)) return;
  await api(`/api/books/${form.value.id}`, { method: 'DELETE' });
  open.value = false;
  state.modal.detail.open = false;
  toast('Book deleted');
  refreshAll();
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="max-w-2xl">
      <DialogHeader>
        <DialogTitle>{{ isEdit ? 'Edit book metadata' : 'Add book' }}</DialogTitle>
      </DialogHeader>
      <form class="space-y-4" @submit.prevent="submit">
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div class="space-y-1.5 sm:col-span-2">
            <Label for="bf-title">Title *</Label>
            <Input id="bf-title" v-model="form.title" required />
          </div>
          <div class="space-y-1.5">
            <Label for="bf-author">Author</Label>
            <Input id="bf-author" v-model="form.author" />
          </div>
          <div class="space-y-1.5">
            <Label for="bf-genre">Genre</Label>
            <Input id="bf-genre" v-model="form.genre" placeholder="Sci-fi, Memoir…" />
          </div>
          <div class="space-y-1.5">
            <Label for="bf-isbn">ISBN</Label>
            <Input id="bf-isbn" v-model="form.isbn" placeholder="978…" />
          </div>
          <div class="space-y-1.5">
            <Label for="bf-asin">ASIN</Label>
            <Input id="bf-asin" v-model="form.asin" placeholder="B0…" />
          </div>
          <div class="space-y-1.5">
            <Label for="bf-publisher">Publisher</Label>
            <Input id="bf-publisher" v-model="form.publisher" />
          </div>
          <div class="space-y-1.5">
            <Label for="bf-year">Published year</Label>
            <Input id="bf-year" v-model="form.publishedYear" type="number" min="0" max="2100" />
          </div>
          <div class="space-y-1.5">
            <Label for="bf-pages">Pages</Label>
            <Input id="bf-pages" v-model="form.pages" type="number" min="0" />
          </div>
          <div class="space-y-1.5">
            <Label for="bf-current">Current page</Label>
            <Input id="bf-current" v-model="form.currentPage" type="number" min="0" />
          </div>
          <div class="space-y-1.5">
            <Label for="bf-language">Language</Label>
            <Input id="bf-language" v-model="form.language" placeholder="en, id…" />
          </div>
          <div class="space-y-1.5">
            <Label>Status</Label>
            <Select v-model="form.status">
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="want">Want to read</SelectItem>
                <SelectItem value="reading">Reading</SelectItem>
                <SelectItem value="finished">Finished</SelectItem>
                <SelectItem value="dropped">Dropped</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div class="space-y-1.5">
            <Label>Your rating</Label>
            <Select v-model="form.rating">
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem v-for="n in [0, 1, 2, 3, 4, 5]" :key="n" :value="String(n)">{{ n === 0 ? 'Not rated' : `${n} ★` }}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div class="space-y-1.5 sm:col-span-2">
            <Label for="bf-cover">Cover URL</Label>
            <Input id="bf-cover" v-model="form.coverUrl" placeholder="https://…" @input="coverOk = true" />
          </div>
          <div class="space-y-1.5 sm:col-span-2">
            <Label for="bf-desc">Description</Label>
            <Textarea id="bf-desc" v-model="form.description" rows="3" />
          </div>
        </div>
        <div v-if="form.coverUrl && coverOk" class="flex items-center gap-3">
          <img :src="form.coverUrl" alt="cover preview" class="h-20 w-14 rounded border object-cover" @error="coverOk = false">
          <span class="text-xs text-muted-foreground">Cover preview — hard-coded URLs and ISBN lookups fill this automatically.</span>
        </div>
        <p v-if="error" class="rounded-md bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive">{{ error }}</p>
        <DialogFooter>
          <Button v-if="isEdit" type="button" variant="destructive" class="mr-auto" @click="remove">
            <Trash2 /> Delete book
          </Button>
          <Button type="button" variant="outline" @click="open = false">Cancel</Button>
          <Button type="submit">Save book</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
