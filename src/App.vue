<script setup>
import { computed, onMounted, ref } from 'vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Home, BookOpen, CalendarDays, Trophy, Image as ImageIcon, Sparkles, KeyRound, LogOut } from 'lucide-vue-next';
import DashboardView from '@/views/DashboardView.vue';
import LibraryView from '@/views/LibraryView.vue';
import LogView from '@/views/LogView.vue';
import ProgressView from '@/views/ProgressView.vue';
import RecapView from '@/views/RecapView.vue';
import WrappedView from '@/views/WrappedView.vue';
import TimerPanel from '@/components/TimerPanel.vue';
import Toasts from '@/components/Toasts.vue';
import BookFormModal from '@/components/modals/BookFormModal.vue';
import BookDetailModal from '@/components/modals/BookDetailModal.vue';
import LogFormModal from '@/components/modals/LogFormModal.vue';
import PasswordModal from '@/components/modals/PasswordModal.vue';
import { api } from '@/lib/api';
import { state, toast, refreshAll } from '@/lib/store';

const authMode = ref('login');
const authUser = ref('');
const authPass = ref('');
const authError = ref('');
const checking = ref(true);

const view = computed({
  get: () => state.view,
  set: (v) => { state.view = v; },
});

async function submitAuth() {
  authError.value = '';
  try {
    const r = await api(authMode.value === 'login' ? '/api/auth/login' : '/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username: authUser.value.trim(), password: authPass.value }),
    });
    state.user = r.username;
    await refreshAll();
    toast(authMode.value === 'login' ? `Welcome back, ${r.username}! 📚` : `Account created — happy reading, ${r.username}! 📚`);
  } catch (e) {
    authError.value = e.message;
  }
}
async function logout() {
  await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
  location.reload();
}

onMounted(async () => {
  try {
    const me = await api('/api/auth/me');
    state.user = me.username;
    await refreshAll();
  } catch {
    state.user = null;
  } finally {
    checking.value = false;
  }
});
</script>

<template>
  <div v-if="checking" class="flex min-h-screen items-center justify-center text-muted-foreground">Loading BookTracker…</div>

  <!-- Auth -->
  <div v-else-if="!state.user" class="flex min-h-screen items-center justify-center bg-gradient-to-br from-primary via-green-800 to-amber-700 p-5">
    <Card class="w-full max-w-md shadow-2xl">
      <CardHeader class="items-center text-center">
        <div class="text-5xl">📚</div>
        <CardTitle class="text-2xl">BookTracker</CardTitle>
        <CardDescription>{{ authMode === 'login' ? 'Log in to your reading shelf.' : 'Join BookTracker — start your reading journey.' }}</CardDescription>
      </CardHeader>
      <CardContent>
        <Tabs v-model="authMode">
          <TabsList class="grid w-full grid-cols-2">
            <TabsTrigger value="login">Log in</TabsTrigger>
            <TabsTrigger value="register">New member</TabsTrigger>
          </TabsList>
          <form class="mt-4 space-y-3" @submit.prevent="submitAuth">
            <div class="space-y-1.5">
              <Label for="auth-user">Username</Label>
              <Input id="auth-user" v-model="authUser" required autocomplete="username" placeholder="e.g. reader_01" />
            </div>
            <div class="space-y-1.5">
              <Label for="auth-pass">Password</Label>
              <Input
                id="auth-pass" v-model="authPass" type="password" required
                :autocomplete="authMode === 'login' ? 'current-password' : 'new-password'"
                placeholder="Min. 8 characters"
              />
            </div>
            <p v-if="authError" class="rounded-md bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive">{{ authError }}</p>
            <Button type="submit" class="w-full">{{ authMode === 'login' ? 'Log in' : 'Create account' }}</Button>
          </form>
        </Tabs>
        <p class="mt-4 text-center text-xs text-muted-foreground">
          {{ authMode === 'login'
            ? 'New here? Switch to “New member” — your shelf, XP and badges are saved per user.'
            : 'Username 3–32 chars (letters, numbers, . _ -), password min. 8 characters.' }}
        </p>
      </CardContent>
    </Card>
  </div>

  <!-- App shell -->
  <div v-else class="min-h-screen overflow-x-hidden">
    <header class="sticky top-0 z-30 border-b bg-card/95 backdrop-blur">
      <div class="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-2.5">
        <div class="font-extrabold text-primary">📚 BookTracker</div>
        <Tabs v-model="view" class="max-w-full overflow-x-auto">
          <TabsList class="max-w-full">
            <TabsTrigger value="dashboard"><Home class="mr-1.5 size-4" /><span class="hidden sm:inline">Dashboard</span></TabsTrigger>
            <TabsTrigger value="library"><BookOpen class="mr-1.5 size-4" /><span class="hidden sm:inline">Library</span></TabsTrigger>
            <TabsTrigger value="log"><CalendarDays class="mr-1.5 size-4" /><span class="hidden sm:inline">Read Log</span></TabsTrigger>
            <TabsTrigger value="progress"><Trophy class="mr-1.5 size-4" /><span class="hidden sm:inline">Progress</span></TabsTrigger>
            <TabsTrigger value="recap"><ImageIcon class="mr-1.5 size-4" /><span class="hidden sm:inline">Recap</span></TabsTrigger>
            <TabsTrigger value="wrapped"><Sparkles class="mr-1.5 size-4" /><span class="hidden sm:inline">Wrapped</span></TabsTrigger>
          </TabsList>
        </Tabs>
        <div class="ml-auto flex items-center gap-2">
          <Badge v-if="state.stats" variant="outline" class="border-amber-300 bg-amber-50 text-amber-800">
            Lv {{ state.stats.level.level }} · {{ state.stats.level.title }}
          </Badge>
          <span class="hidden text-sm text-muted-foreground md:inline">@{{ state.user }}</span>
          <Button variant="ghost" size="sm" @click="state.modal.password = true"><KeyRound /><span class="hidden sm:inline">Password</span></Button>
          <Button variant="ghost" size="sm" @click="logout"><LogOut /><span class="hidden sm:inline">Log out</span></Button>
        </div>
      </div>
    </header>

    <main class="mx-auto max-w-6xl px-4 pb-28 pt-5">
      <Tabs v-model="view">
        <TabsContent value="dashboard"><DashboardView /></TabsContent>
        <TabsContent value="library"><LibraryView /></TabsContent>
        <TabsContent value="log"><LogView /></TabsContent>
        <TabsContent value="progress"><ProgressView /></TabsContent>
        <TabsContent value="recap"><RecapView /></TabsContent>
        <TabsContent value="wrapped"><WrappedView /></TabsContent>
      </Tabs>
    </main>

    <TimerPanel />
    <BookFormModal />
    <BookDetailModal />
    <LogFormModal />
    <PasswordModal />
    <Toasts />
  </div>
</template>
