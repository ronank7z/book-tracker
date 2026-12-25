import { reactive } from 'vue';
import { api, todayStr } from './api';

export const state = reactive({
  user: null,
  books: [],
  logs: [],
  stats: null,
  view: 'dashboard',
  libStatus: '',
  libQuery: '',
  logSelectedDay: todayStr(),
  toasts: [],
  modal: {
    bookForm: { open: false, book: null },
    detail: { open: false, id: null },
    log: { open: false, preset: {} },
    password: false,
  },
  timerStart: { bookId: null, ts: 0 },
  timerClearTs: 0,
  detailRefreshTs: 0,
  pendingTimerBook: null,
});

export function toast(msg, isErr = false) {
  const t = { id: Date.now() + Math.random(), msg, isErr };
  state.toasts.push(t);
  setTimeout(() => {
    const i = state.toasts.findIndex((x) => x.id === t.id);
    if (i >= 0) state.toasts.splice(i, 1);
  }, 4200);
}

export async function refreshAll() {
  const [stats, booksRes, logsRes] = await Promise.all([
    api(`/api/stats?today=${todayStr()}`),
    api('/api/books'),
    api('/api/logs'),
  ]);
  state.stats = stats;
  state.books = booksRes.books;
  state.logs = logsRes.logs;
}

export function rewardToasts(before) {
  if (!before || !state.stats) return [];
  const msgs = [];
  const beforeBadges = new Set((before.badges || []).filter((b) => b.earned).map((b) => b.id));
  state.stats.badges
    .filter((b) => b.earned && !beforeBadges.has(b.id))
    .forEach((b) => msgs.push(`🏅 Badge earned: ${b.name} (+${b.xp} XP)`));
  const count = (s) => ['daily', 'weekly', 'monthly'].reduce((a, t) => a + (s.missionTotals?.completed?.[t] || 0), 0);
  const diff = count(state.stats) - count(before);
  if (diff > 0) msgs.push(`🎯 Mission${diff > 1 ? 's' : ''} completed — bonus XP awarded!`);
  if (state.stats.level.level > (before.level?.level || 1)) {
    msgs.push(`🎉 Level up! You are now Level ${state.stats.level.level} — ${state.stats.level.title}`);
  }
  return msgs.slice(0, 3);
}

export function openBookForm(book = null) {
  state.modal.bookForm = { open: true, book };
}
export function openDetail(id) {
  state.modal.detail = { open: true, id };
}
export function openLogForm(preset = {}) {
  state.modal.log = { open: true, preset };
}
export function startTimer(bookId) {
  state.timerStart = { bookId: Number(bookId), ts: Date.now() };
}

/* Log a reading session; handles timer-clear + reward toasts. Returns API result. */
export async function addLog({ bookId, date, minutes, pages, note }) {
  const beforeStats = state.stats;
  const r = await api(`/api/books/${bookId}/logs`, {
    method: 'POST',
    body: JSON.stringify({ date, minutes, pages, note }),
  });
  if (state.pendingTimerBook === bookId) {
    state.pendingTimerBook = null;
    state.timerClearTs = Date.now();
  }
  await refreshAll();
  if (state.modal.detail.open && state.modal.detail.id === bookId) state.detailRefreshTs = Date.now();
  const rewards = rewardToasts(beforeStats);
  if (rewards.length) rewards.forEach((m) => toast(m));
  else if (r.book?.status === 'finished' && r.book?.finishedAt === date) toast('🏁 Book finished! +50 XP');
  else toast('Session logged ✅ XP earned');
  return r;
}
