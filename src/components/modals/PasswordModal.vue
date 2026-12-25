<script setup>
import { computed, ref, watch } from 'vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { api } from '@/lib/api';
import { state, toast } from '@/lib/store';

const open = computed({
  get: () => state.modal.password,
  set: (v) => { state.modal.password = v; },
});
const current = ref('');
const next = ref('');
const error = ref('');

watch(open, (v) => { if (v) { current.value = ''; next.value = ''; error.value = ''; } });

async function submit() {
  error.value = '';
  try {
    await api('/api/auth/change-password', { method: 'POST', body: JSON.stringify({ currentPassword: current.value, newPassword: next.value }) });
    open.value = false;
    toast('Password changed ✅');
  } catch (e) {
    error.value = e.message;
  }
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Change password</DialogTitle>
      </DialogHeader>
      <form class="space-y-4" @submit.prevent="submit">
        <div class="space-y-1.5">
          <Label for="pw-current">Current password</Label>
          <Input id="pw-current" v-model="current" type="password" required autocomplete="current-password" />
        </div>
        <div class="space-y-1.5">
          <Label for="pw-new">New password</Label>
          <Input id="pw-new" v-model="next" type="password" required autocomplete="new-password" />
        </div>
        <p v-if="error" class="rounded-md bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive">{{ error }}</p>
        <DialogFooter>
          <Button type="button" variant="outline" @click="open = false">Cancel</Button>
          <Button type="submit">Change password</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
