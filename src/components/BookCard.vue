<script setup>
import { ref, watch } from 'vue';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Timer, Plus, Pencil, Search } from 'lucide-vue-next';
import { STATUS_LABEL, stars } from '@/lib/api';

const props = defineProps({ book: { type: Object, required: true } });
const emit = defineEmits(['detail', 'edit', 'log', 'timer']);

const imgOk = ref(true);
watch(() => props.book.id, () => { imgOk.value = true; });

const statusVariant = { want: 'secondary', reading: 'default', finished: 'outline', dropped: 'destructive' };
</script>

<template>
  <Card class="flex flex-col overflow-hidden">
    <div class="flex h-44 items-center justify-center overflow-hidden bg-secondary">
      <img
        v-if="book.coverUrl && imgOk"
        :src="book.coverUrl"
        :alt="`${book.title} cover`"
        class="h-full w-full object-cover"
        @error="imgOk = false"
      >
      <span v-else class="text-5xl font-bold text-muted-foreground/50">{{ (book.title || '?').charAt(0).toUpperCase() }}</span>
    </div>
    <CardContent class="flex flex-1 flex-col gap-1.5 p-4">
      <div>
        <Badge :variant="statusVariant[book.status] || 'secondary'">{{ STATUS_LABEL[book.status] || book.status }}</Badge>
      </div>
      <div class="leading-tight font-bold">{{ book.title }}</div>
      <div class="text-sm text-muted-foreground">{{ book.author || 'Unknown author' }}<span v-if="book.genre"> · {{ book.genre }}</span></div>
      <div v-if="book.source === 'lookup'" class="flex items-center gap-1 text-xs text-muted-foreground">
        <Search class="size-3.5" /> via ISBN/ASIN lookup
      </div>
      <div v-if="book.isbn" class="text-xs text-muted-foreground">ISBN {{ book.isbn }}</div>
      <div v-if="book.asin" class="text-xs text-muted-foreground">ASIN {{ book.asin }}</div>
      <div v-if="book.rating" class="text-amber-500">{{ stars(book.rating) }}</div>
      <template v-if="book.pages > 0">
        <Progress :model-value="book.currentPage" :max="book.pages" class="mt-1" />
        <div class="text-xs text-muted-foreground">Page {{ book.currentPage }} / {{ book.pages }}</div>
      </template>
      <div v-else class="text-xs text-muted-foreground">Page count not set</div>
    </CardContent>
    <div class="flex flex-wrap gap-1.5 px-4 pb-4">
      <Button size="sm" @click="emit('timer', book.id)"><Timer /> Read</Button>
      <Button size="sm" variant="outline" @click="emit('log', book.id)"><Plus /> Log</Button>
      <Button size="sm" variant="ghost" @click="emit('detail', book.id)">Details</Button>
      <Button size="sm" variant="ghost" @click="emit('edit', book.id)"><Pencil /></Button>
    </div>
  </Card>
</template>
