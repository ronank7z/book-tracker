/* BookTracker frontend — vanilla JS, no build step. */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const todayStr = (d = new Date()) => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10); };
const fmtMinutes = (m) => !m ? '0m' : m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60 ? (m % 60) + 'm' : ''}`.trim();
const fmtNum = (n) => Number(n || 0).toLocaleString('en-US');
const stars = (r) => '★'.repeat(r) + '☆'.repeat(5 - r);
const STATUS_LABEL = { want: 'Want to read', reading: 'Reading', finished: 'Finished', dropped: 'Dropped' };

const state = {
  user: null, books: [], logs: [], stats: null, view: 'dashboard',
  libStatus: '', libQuery: '',
  calCursor: new Date(), selectedDay: todayStr(),
  detailId: null,
  recapPeriod: 'month', recapAnchor: todayStr(), recapData: null,
  pendingTimerBook: null,
};

async function api(path, opts = {}) {
  const res = await fetch(path, { credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, ...opts });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}
function toast(msg, isErr = false) {
  const t = document.createElement('div');
  t.className = 'toast' + (isErr ? ' err' : '');
  t.textContent = msg;
  $('toasts').appendChild(t);
  setTimeout(() => t.remove(), 4200);
}
function hookCoverFallbacks(root = document) {
  root.querySelectorAll('img[data-cover]').forEach((img) => {
    img.addEventListener('error', () => {
      const letter = (img.dataset.cover || '?').trim().charAt(0).toUpperCase() || '?';
      img.parentElement.innerHTML = `<span class="initial">${esc(letter)}</span>`;
    }, { once: true });
  });
}

/* ---------------- auth ---------------- */
let authMode = 'login';
function setAuthMode(mode) {
  authMode = mode;
  $('tabLogin').classList.toggle('active', mode === 'login');
  $('tabRegister').classList.toggle('active', mode === 'register');
  $('authSubmit').textContent = mode === 'login' ? 'Log in' : 'Create account';
  $('authPassword').autocomplete = mode === 'login' ? 'current-password' : 'new-password';
  $('authSub').textContent = mode === 'login' ? 'Log in to your reading shelf.' : 'Join BookTracker — start your reading journey.';
  $('authHint').innerHTML = mode === 'login'
    ? 'New here? Switch to <b>New member</b> and create your free account — your shelf, XP and badges are saved per user.'
    : 'Create your account in seconds. Username 3–32 chars, password min. 8 characters.';
  $('authError').classList.add('hidden');
}
$('tabLogin').onclick = () => setAuthMode('login');
$('tabRegister').onclick = () => setAuthMode('register');
$('authForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const username = $('authUsername').value.trim();
  const password = $('authPassword').value;
  try {
    const r = await api(authMode === 'login' ? '/api/auth/login' : '/api/auth/register', { method: 'POST', body: JSON.stringify({ username, password }) });
    showApp(r.username);
    toast(authMode === 'login' ? `Welcome back, ${r.username}! 📚` : `Account created — happy reading, ${r.username}! 📚`);
  } catch (err) {
    $('authError').textContent = err.message;
    $('authError').classList.remove('hidden');
  }
});
$('logoutBtn').onclick = async () => {
  await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
  location.reload();
};
$('changePwBtn').onclick = () => { $('pwError').classList.add('hidden'); $('pwForm').reset(); openModal('pwModal'); };
$('pwForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/api/auth/change-password', { method: 'POST', body: JSON.stringify({ currentPassword: $('pwCurrent').value, newPassword: $('pwNew').value }) });
    closeModal('pwModal');
    toast('Password changed ✅');
  } catch (err) { $('pwError').textContent = err.message; $('pwError').classList.remove('hidden'); }
});

/* ---------------- modals ---------------- */
function openModal(id) { $(id).classList.remove('hidden'); }
function closeModal(id) { $(id).classList.add('hidden'); }
document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => closeModal(b.dataset.close)));
document.querySelectorAll('.modal').forEach((m) => m.addEventListener('click', (e) => { if (e.target === m) m.classList.add('hidden'); }));

/* ---------------- navigation ---------------- */
$('mainTabs').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-view]');
  if (!btn) return;
  state.view = btn.dataset.view;
  document.querySelectorAll('#mainTabs .tab').forEach((t) => t.classList.toggle('active', t === btn));
  ['dashboard', 'library', 'log', 'progress', 'recap'].forEach((v) => $('view-' + v).classList.toggle('hidden', v !== state.view));
  if (state.view === 'recap') loadRecap();
  if (state.view === 'log') renderCalendar();
  window.scrollTo({ top: 0 });
});
async function showApp(username) {
  state.user = username;
  $('authScreen').classList.add('hidden');
  $('appScreen').classList.remove('hidden');
  $('timerPanel').classList.remove('hidden');
  $('headerUser').textContent = '@' + username;
  await refreshAll();
  timerTickInit();
}
async function refreshAll() {
  const [stats, booksRes, logsRes] = await Promise.all([
    api(`/api/stats?today=${todayStr()}`), api('/api/books'), api('/api/logs'),
  ]);
  state.stats = stats; state.books = booksRes.books; state.logs = logsRes.logs;
  renderHeader(); renderDashboard(); renderLibrary(); renderCalendar(); renderFullLog();
  fillBookSelects(); renderTimerBooks();
  if (state.view === 'recap') loadRecap();
}
function renderHeader() {
  const lv = state.stats?.level;
  if (lv) $('headerLevel').textContent = `Lv ${lv.level} · ${lv.title}`;
}

/* ---------------- dashboard ---------------- */
function renderDashboard() {
  const s = state.stats; if (!s) return;
  const lv = s.level, t = s.totals;
  $('levelNum').textContent = 'Lv ' + lv.level;
  $('levelTitle').textContent = lv.title;
  $('levelXpText').textContent = `${fmtNum(lv.totalXp)} XP total · ${fmtNum(lv.xpToNext)} XP to Lv ${lv.level + 1}`;
  $('xpFill').style.width = Math.round(lv.progress * 100) + '%';
  $('streakNum').textContent = t.streaks.current;
  $('streakBest').textContent = `best: ${t.streaks.longest} day${t.streaks.longest === 1 ? '' : 's'}`;
  const tiles = [
    [t.finished, 'books finished'],
    [t.books, 'in library'],
    [fmtNum(t.totalPages), 'pages read'],
    [fmtMinutes(t.totalMinutes), 'time reading'],
    [t.logs, 'sessions logged'],
    [t.notes, 'notes written'],
  ];
  $('statTiles').innerHTML = tiles.map(([n, l]) => `<div class="tile"><div class="num">${esc(n)}</div><div class="lbl">${esc(l)}</div></div>`).join('');
  const earned = s.badges.filter((b) => b.earned).length;
  $('badgeCount').textContent = `(${earned}/${s.badges.length} earned)`;
  $('badgeGrid').innerHTML = s.badges.map((b) =>
    `<div class="badge ${b.earned ? 'earned' : 'locked'}" title="${esc(b.desc)} — worth ${b.xp} XP"><div class="bi">${b.icon}</div><div class="bn">${esc(b.name)}</div><div class="bd">${esc(b.desc)}</div><div class="bd" style="color:#8a5a12;font-weight:700">+${b.xp} XP${b.earned ? ' · Earned ✓' : ''}</div></div>`
  ).join('');
  renderMissions();
  renderHeroBooks();
  renderMiniPanels();
  $('currentlyReading').innerHTML = s.currentlyReading.length
    ? s.currentlyReading.map((b) => `
      <div class="log-item">
        <span class="what"><b>${esc(b.title)}</b> <span class="muted">— ${esc(b.author || 'unknown author')}${b.pages ? ` · p.${b.currentPage}/${b.pages}` : ''}</span></span>
        <button class="btn small primary" data-timer-book="${b.id}">⏱ Read</button>
        <button class="btn small ghost" data-detail="${b.id}">Details</button>
      </div>`).join('')
    : '<p class="muted">Nothing in progress. Pick a book from your library and press “Read”.</p>';
  $('currentlyReading').querySelectorAll('[data-detail]').forEach((el) => el.onclick = () => openDetail(Number(el.dataset.detail)));
  $('currentlyReading').querySelectorAll('[data-timer-book]').forEach((el) => el.onclick = () => startTimerFor(Number(el.dataset.timerBook)));
  $('recentLogs').innerHTML = s.recentLogs.length
    ? s.recentLogs.map((l) => `<div class="log-item"><span class="when">${esc(l.date)}</span><span class="what"><b>${esc(l.bookTitle)}</b> — ${l.minutes ? fmtMinutes(l.minutes) : ''}${l.minutes && l.pages ? ' · ' : ''}${l.pages ? l.pages + 'p' : ''}${l.note ? ` <span class="muted">“${esc(l.note)}”</span>` : ''}</span></div>`).join('')
    : '<p class="muted">No sessions yet — start the timer or log a session below.</p>';
  renderMiniCalendar($('dashCalendar'), new Date());
}

/* ---------------- hero books + mini panels ---------------- */
function heroBookHTML(label, icon, book, statLine) {
  const pct = book.pages > 0 ? Math.min(100, Math.round((book.currentPage / book.pages) * 100)) : 0;
  return `
    <div class="hero-label">${icon} ${label}</div>
    <div class="hero-body">
      <div class="hero-cover">${book.coverUrl ? `<img data-cover="${esc(book.title)}" src="${esc(book.coverUrl)}" alt="">` : `<span class="initial">${esc((book.title || '?').charAt(0).toUpperCase())}</span>`}</div>
      <div class="hero-info">
        <div class="hero-title">${esc(book.title)}</div>
        <div class="muted">${esc(book.author || 'Unknown author')}${book.genre ? ' · ' + esc(book.genre) : ''} <span class="status-badge st-${book.status}">${STATUS_LABEL[book.status] || book.status}</span>${book.rating ? ` <span class="stars">${stars(book.rating)}</span>` : ''}</div>
        <div class="hero-stat">${statLine}</div>
        ${book.pages > 0 ? `<div class="progress"><div style="width:${pct}%"></div></div><div class="muted small">Page ${book.currentPage} / ${book.pages} (${pct}%)</div>` : ''}
        <div class="hero-actions">
          <button class="btn small primary" data-hero-timer="${book.id}">⏱ Read</button>
          <button class="btn small" data-hero-log="${book.id}">＋ Log session</button>
          <button class="btn small ghost" data-hero-detail="${book.id}">Details</button>
        </div>
      </div>
    </div>`;
}
function wireHeroButtons(root) {
  hookCoverFallbacks(root);
  root.querySelectorAll('[data-hero-detail]').forEach((el) => el.onclick = () => openDetail(Number(el.dataset.heroDetail)));
  root.querySelectorAll('[data-hero-log]').forEach((el) => el.onclick = () => openLogForm({ bookId: Number(el.dataset.heroLog) }));
  root.querySelectorAll('[data-hero-timer]').forEach((el) => el.onclick = () => startTimerFor(Number(el.dataset.heroTimer)));
}
function renderHeroBooks() {
  const s = state.stats; if (!s) return;
  const latest = s.latestRead;
  $('latestBookCard').innerHTML = latest
    ? heroBookHTML('Latest read', '🕘', latest.book,
        `Last session: <b>${esc(latest.log.date)}</b> · ${latest.log.minutes ? fmtMinutes(latest.log.minutes) : '0m'}${latest.log.pages ? ' · ' + latest.log.pages + ' pages' : ''}`)
    : `<div class="hero-label">🕘 Latest read</div><p class="muted">No reading logged yet. Log a session or start the timer and your latest book will appear here.</p>
       <div class="hero-actions"><button class="btn small primary" id="heroEmptyLog">＋ Log session</button></div>`;
  const top = s.topBook;
  $('topBookCard').innerHTML = top
    ? heroBookHTML('Top book · all time', '🏆', top.book,
        `<b>${fmtNum(top.pages)}</b> pages read · ${fmtMinutes(top.minutes)} · ${top.sessions} session${top.sessions === 1 ? '' : 's'}`)
    : `<div class="hero-label">🏆 Top book · all time</div><p class="muted">Your most-read book will appear here once you log some pages.</p>
       <div class="hero-actions"><button class="btn small ghost" data-goto="library">📖 Go to Library</button></div>`;
  wireHeroButtons($('latestBookCard'));
  wireHeroButtons($('topBookCard'));
  const el = $('heroEmptyLog'); if (el) el.onclick = () => openLogForm({});
}
function renderMiniPanels() {
  const s = state.stats; if (!s) return;
  const daily = s.missions?.daily?.items || [];
  $('miniMissions').innerHTML = daily.length
    ? daily.map((m) => {
        const pct = Math.min(100, Math.round((m.progress / m.target) * 100));
        return `<div class="mini-mission ${m.completed ? 'completed' : ''}">
          <div class="mini-mission-row"><span class="mini-mission-desc">${esc(m.desc)}</span><span class="mission-xp">+${m.xp}</span></div>
          <div class="mission-progress"><div style="width:${pct}%"></div></div>
          <div class="mission-bar-text">${fmtNum(Math.min(m.progress, m.target))}/${fmtNum(m.target)} ${esc(m.unit)}${m.completed ? ' · Done ✓' : ''}</div>
        </div>`;
      }).join('')
      + `<p class="muted small" style="margin:8px 0 0">Weekly: ${s.missions.weekly.items.filter((m) => m.completed).length}/${s.missions.weekly.items.length} done · Monthly: ${s.missions.monthly.items.filter((m) => m.completed).length}/${s.missions.monthly.items.length} done</p>`
    : '<p class="muted">No missions today.</p>';
  const earned = s.badges.filter((b) => b.earned);
  $('badgeCountMini').textContent = `(${earned.length}/${s.badges.length})`;
  const pct = Math.round((earned.length / s.badges.length) * 100);
  $('miniBadges').innerHTML = `
    <div class="mission-progress"><div style="width:${pct}%"></div></div>
    <div class="mini-badge-row">
      ${earned.slice(0, 10).map((b) => `<span class="mini-badge" title="${esc(b.name)} — ${esc(b.desc)} (+${b.xp} XP)">${b.icon}</span>`).join('')}
      ${earned.length > 10 ? `<span class="muted small">+${earned.length - 10} more</span>` : ''}
      ${earned.length === 0 ? '<span class="muted small">No badges yet — log a session to earn your first!</span>' : ''}
    </div>`;
}

/* ---------------- missions ---------------- */
const DIFF_LABEL = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };
function renderMissions() {
  const s = state.stats; if (!s?.missions) return;
  const groups = [
    ['daily', '☀️ Daily missions'],
    ['weekly', '📅 Weekly missions'],
    ['monthly', '🗓️ Monthly missions'],
  ];
  $('missionSummary').textContent = s.missionTotals
    ? `· +${fmtNum(s.missionTotals.xp)} XP earned from missions (${s.missionTotals.completed.daily + s.missionTotals.completed.weekly + s.missionTotals.completed.monthly} completed)`
    : '';
  $('missionsWrap').innerHTML = groups.map(([key, title]) => {
    const g = s.missions[key];
    if (!g) return '';
    return `<div class="mission-group">
      <h3>${title} <span class="muted small">· ${esc(g.periodLabel || '')}</span></h3>
      <div class="mission-grid">
      ${g.items.map((m) => {
        const pct = Math.min(100, Math.round((m.progress / m.target) * 100));
        return `<div class="mission-card ${m.completed ? 'completed' : ''}">
          <div class="mission-desc">${esc(m.desc)}</div>
          <div class="mission-meta">
            <span class="diff-chip diff-${m.difficulty}">${DIFF_LABEL[m.difficulty] || m.difficulty}</span>
            <span class="mission-xp">+${m.xp} XP</span>
            ${m.completed ? '<span class="mission-done">Done ✓</span>' : ''}
          </div>
          <div class="mission-progress"><div style="width:${pct}%"></div></div>
          <div class="mission-bar-text">${fmtNum(Math.min(m.progress, m.target))} / ${fmtNum(m.target)} ${esc(m.unit)}${m.completed ? ' — XP awarded!' : ''}</div>
        </div>`;
      }).join('')}
      </div>
    </div>`;
  }).join('');
}

/* ---------------- calendar ---------------- */
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
function intensity(min) { return min <= 0 ? 0 : min < 20 ? 1 : min < 45 ? 2 : min < 90 ? 3 : min < 150 ? 4 : 5; }
function calendarHTML(cursor, { selectable = true } = {}) {
  const y = cursor.getFullYear(), m = cursor.getMonth();
  const first = new Date(y, m, 1);
  const offset = (first.getDay() + 6) % 7; // Monday first
  const daysInMonth = new Date(y, m + 1, 0).getDate();
  const daysPrev = new Date(y, m, 0).getDate();
  const cells = [];
  const today = todayStr();
  const finishedDays = new Set(state.books.filter((b) => b.finishedAt).map((b) => b.finishedAt));
  for (let i = 0; i < 42; i++) {
    let dayNum, dateObj, other = false;
    if (i < offset) { dayNum = daysPrev - offset + 1 + i; dateObj = new Date(y, m - 1, dayNum); other = true; }
    else if (i >= offset + daysInMonth) { dayNum = i - offset - daysInMonth + 1; dateObj = new Date(y, m + 1, dayNum); other = true; }
    else { dayNum = i - offset + 1; dateObj = new Date(y, m, dayNum); }
    const ds = todayStr(dateObj);
    const info = state.stats?.calendar?.[ds];
    const lv = info ? intensity(info.minutes) : 0;
    const fin = finishedDays.has(ds);
    cells.push(`<button type="button" class="cal-cell lv${lv}${other ? ' other-month' : ''}${ds === today ? ' today' : ''}${ds === state.selectedDay && selectable ? ' selected' : ''}" data-date="${ds}" ${selectable ? '' : 'tabindex="-1"'}>
      <span class="d">${dayNum}</span>${fin ? '<span class="fin" title="Finished a book">🏁</span>' : ''}${info ? `<span class="m">${fmtMinutes(info.minutes)}${info.pages ? ' · ' + info.pages + 'p' : ''}</span>` : ''}
    </button>`);
    if (offset + daysInMonth <= 35 && i === 34) break;
    if (i === 41) break;
  }
  return `<div class="cal-dow">${DOW.map((d) => `<div>${d}</div>`).join('')}</div>` + cells.join('');
}
function renderMiniCalendar(el, cursor) {
  el.innerHTML = `<div class="calendar">${calendarHTML(cursor, { selectable: false })}</div>`;
  el.querySelectorAll('.cal-cell').forEach((c) => c.onclick = () => { state.selectedDay = c.dataset.date; switchView('log'); });
}
function switchView(v) {
  const btn = document.querySelector(`#mainTabs [data-view="${v}"]`);
  if (btn) btn.click();
}
document.addEventListener('click', (e) => {
  const go = e.target.closest('[data-goto]');
  if (go) switchView(go.dataset.goto);
});
function renderCalendar() {
  const c = state.calCursor;
  $('calTitle').textContent = c.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  $('calendar').innerHTML = `<div class="calendar">${calendarHTML(c)}</div>`;
  $('calendar').querySelectorAll('.cal-cell').forEach((cell) => {
    cell.onclick = () => {
      state.selectedDay = cell.dataset.date;
      const d = new Date(cell.dataset.date + 'T12:00:00');
      if (d.getMonth() !== state.calCursor.getMonth() || d.getFullYear() !== state.calCursor.getFullYear()) {
        state.calCursor = new Date(d.getFullYear(), d.getMonth(), 1);
      }
      renderCalendar();
    };
  });
  renderDayDetail();
}
function renderDayDetail() {
  const day = state.selectedDay;
  const dayLogs = state.logs.filter((l) => l.date === day);
  const totalMin = dayLogs.reduce((a, l) => a + l.minutes, 0);
  const totalPages = dayLogs.reduce((a, l) => a + l.pages, 0);
  $('dayDetail').innerHTML = `
    <h3 style="margin-top:18px">${esc(day)} ${day === todayStr() ? '(today)' : ''}</h3>
    ${dayLogs.length
      ? dayLogs.map((l) => `<div class="log-item"><span class="what"><b>${esc(l.bookTitle)}</b> — ${l.minutes ? fmtMinutes(l.minutes) : ''}${l.minutes && l.pages ? ' · ' : ''}${l.pages ? l.pages + ' pages' : ''}${l.note ? `<br><span class="muted">“${esc(l.note)}”</span>` : ''}</span><button class="icon-btn" data-del-log="${l.id}" title="Delete session">🗑</button></div>`).join('')
      : '<p class="muted">No reading logged this day yet.</p>'}
    ${dayLogs.length ? `<p class="muted small">Day total: ${fmtMinutes(totalMin)} · ${totalPages} pages</p>` : ''}
    <button class="btn primary small" id="dayAddLog" style="margin-top:8px">➕ Log reading on this day</button>`;
  $('dayAddLog').onclick = () => openLogForm({ date: day });
  $('dayDetail').querySelectorAll('[data-del-log]').forEach((b) => b.onclick = async () => {
    if (!confirm('Delete this reading session?')) return;
    await api(`/api/logs/${b.dataset.delLog}`, { method: 'DELETE' });
    toast('Session deleted');
    refreshAll();
  });
}
$('calPrev').onclick = () => { state.calCursor = new Date(state.calCursor.getFullYear(), state.calCursor.getMonth() - 1, 1); renderCalendar(); };
$('calNext').onclick = () => { state.calCursor = new Date(state.calCursor.getFullYear(), state.calCursor.getMonth() + 1, 1); renderCalendar(); };
$('calToday').onclick = () => { state.calCursor = new Date(); state.selectedDay = todayStr(); renderCalendar(); };
function renderFullLog() {
  $('fullLogList').innerHTML = state.logs.length
    ? state.logs.slice(0, 60).map((l) => `<div class="log-item"><span class="when">${esc(l.date)}</span><span class="what"><b>${esc(l.bookTitle)}</b> — ${l.minutes ? fmtMinutes(l.minutes) : ''}${l.minutes && l.pages ? ' · ' : ''}${l.pages ? l.pages + 'p' : ''}${l.note ? ` <span class="muted">“${esc(l.note)}”</span>` : ''}</span><button class="icon-btn" data-del-log2="${l.id}" title="Delete session">🗑</button></div>`).join('')
    : '<p class="muted">No sessions logged yet. Use the timer or “Log reading”.</p>';
  $('fullLogList').querySelectorAll('[data-del-log2]').forEach((b) => b.onclick = async () => {
    if (!confirm('Delete this reading session?')) return;
    await api(`/api/logs/${b.dataset.delLog2}`, { method: 'DELETE' });
    toast('Session deleted');
    refreshAll();
  });
}
$('addLogBtn2').onclick = () => openLogForm({});

/* ---------------- library ---------------- */
$('statusChips').addEventListener('click', (e) => {
  const chip = e.target.closest('[data-status]');
  if (!chip) return;
  state.libStatus = chip.dataset.status;
  document.querySelectorAll('#statusChips .chip').forEach((c) => c.classList.toggle('active', c === chip));
  renderLibrary();
});
$('libSearch').addEventListener('input', (e) => { state.libQuery = e.target.value.toLowerCase().trim(); renderLibrary(); });
function filteredBooks() {
  return state.books.filter((b) => {
    if (state.libStatus && b.status !== state.libStatus) return false;
    if (state.libQuery && ![b.title, b.author, b.isbn, b.asin].join(' ').toLowerCase().includes(state.libQuery)) return false;
    return true;
  });
}
function bookCard(b) {
  const pct = b.pages > 0 ? Math.min(100, Math.round((b.currentPage / b.pages) * 100)) : 0;
  return `<article class="book-card">
    <div class="cover">${b.coverUrl ? `<img data-cover="${esc(b.title)}" src="${esc(b.coverUrl)}" alt="${esc(b.title)} cover">` : `<span class="initial">${esc((b.title || '?').charAt(0).toUpperCase())}</span>`}</div>
    <div class="book-body">
      <div><span class="status-badge st-${b.status}">${STATUS_LABEL[b.status] || b.status}</span></div>
      <div class="book-title">${esc(b.title)}</div>
      <div class="book-author">${esc(b.author || 'Unknown author')}${b.genre ? ' · ' + esc(b.genre) : ''}</div>
      ${b.source === 'lookup' ? '<div class="muted small">🔍 via ISBN/ASIN lookup</div>' : ''}
      ${b.isbn ? `<div class="muted small">ISBN ${esc(b.isbn)}</div>` : ''}
      ${b.asin ? `<div class="muted small">ASIN ${esc(b.asin)}</div>` : ''}
      ${b.rating ? `<div class="stars">${stars(b.rating)}</div>` : ''}
      ${b.pages > 0 ? `<div class="progress"><div style="width:${pct}%"></div></div><div class="muted small">Page ${b.currentPage} / ${b.pages} (${pct}%)</div>` : '<div class="muted small">Page count not set</div>'}
    </div>
    <div class="book-actions">
      <button class="btn small primary" data-timer-book="${b.id}">⏱ Read</button>
      <button class="btn small" data-log-book="${b.id}">＋ Log</button>
      <button class="btn small ghost" data-detail="${b.id}">Details</button>
      <button class="btn small ghost" data-edit="${b.id}">Edit</button>
    </div>
  </article>`;
}
function renderLibrary() {
  const list = filteredBooks();
  $('bookGrid').innerHTML = list.length ? list.map(bookCard).join('')
    : `<div class="empty-state">📭 No books here yet.<br>Look up a book by ISBN/ASIN above, search a title, or add one manually.</div>`;
  hookCoverFallbacks($('bookGrid'));
  $('bookGrid').querySelectorAll('[data-detail]').forEach((el) => el.onclick = () => openDetail(Number(el.dataset.detail)));
  $('bookGrid').querySelectorAll('[data-edit]').forEach((el) => el.onclick = () => {
    const b = state.books.find((x) => x.id === Number(el.dataset.edit));
    if (b) openBookForm(b);
  });
  $('bookGrid').querySelectorAll('[data-log-book]').forEach((el) => el.onclick = () => openLogForm({ bookId: Number(el.dataset.logBook) }));
  $('bookGrid').querySelectorAll('[data-timer-book]').forEach((el) => el.onclick = () => startTimerFor(Number(el.dataset.timerBook)));
}

/* ---------------- ISBN/ASIN + title lookup ---------------- */
async function doLookup() {
  const code = $('lookupCode').value.trim();
  if (!code) { toast('Enter an ISBN or ASIN first.', true); return; }
  $('lookupBtn').disabled = true;
  $('lookupBtn').textContent = 'Looking up…';
  try {
    const r = await api('/api/books/lookup', { method: 'POST', body: JSON.stringify({ code }) });
    if (r.found) {
      const SRC = { 'google-books': 'Google Books', openlibrary: 'OpenLibrary', goodreads: 'Goodreads', amazon: 'Amazon' };
      toast(`Found via ${SRC[r.source] || r.source} ✓ — check & edit, then Save`);
      openBookForm({ ...r.book, source: 'lookup' });
    } else {
      toast(r.error || 'Not found — fill the details manually.', true);
      openBookForm({ isbn: r.book?.isbn || '', asin: r.book?.asin || (r.isIsbn ? '' : r.code), source: 'manual' });
    }
  } catch (err) { toast(err.message, true); }
  finally { $('lookupBtn').disabled = false; $('lookupBtn').textContent = '🔍 Look up'; }
}
$('lookupBtn').onclick = doLookup;
$('lookupCode').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); doLookup(); } });
async function doTitleSearch() {
  const q = $('titleSearch').value.trim();
  if (q.length < 2) { toast('Type at least 2 characters to search.', true); return; }
  $('lookupResults').innerHTML = '<p class="muted">Searching OpenLibrary…</p>';
  try {
    const r = await api(`/api/books/search?q=${encodeURIComponent(q)}`);
    if (!r.results.length) { $('lookupResults').innerHTML = '<p class="muted">No matches — try different words, or add the book manually.</p>'; return; }
    $('lookupResults').innerHTML = r.results.map((b, i) => `
      <button type="button" class="lookup-hit" data-hit="${i}">
        ${b.coverUrl ? `<img data-cover="${esc(b.title)}" src="${esc(b.coverUrl)}" alt="">` : '<span style="font-size:1.6em">📕</span>'}
        <span><b>${esc(b.title)}</b><br><span class="muted">${esc(b.author || '')}${b.publishedYear ? ' · ' + b.publishedYear : ''}${b.pages ? ' · ' + b.pages + 'p' : ''}${b.isbn ? ' · ISBN ' + esc(b.isbn) : ''}</span></span>
      </button>`).join('');
    hookCoverFallbacks($('lookupResults'));
    $('lookupResults').querySelectorAll('[data-hit]').forEach((el) => el.onclick = () => {
      openBookForm({ ...r.results[Number(el.dataset.hit)], source: 'lookup' });
    });
  } catch (err) { $('lookupResults').innerHTML = `<p class="muted">${esc(err.message)}</p>`; }
}
$('titleSearchBtn').onclick = doTitleSearch;
$('titleSearch').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); doTitleSearch(); } });

/* ---------------- book form (add / manual edit metadata) ---------------- */
function setField(id, v) { $(id).value = v ?? ''; }
function updateCoverPreview() {
  const url = $('bfCover').value.trim();
  const img = $('bfCoverPreview');
  if (url) { img.src = url; img.classList.remove('hidden'); img.onerror = () => img.classList.add('hidden'); }
  else img.classList.add('hidden');
}
$('bfCover').addEventListener('input', updateCoverPreview);
function openBookForm(book = null) {
  $('bookFormError').classList.add('hidden');
  const isEdit = book && book.id;
  $('bookModalTitle').textContent = isEdit ? 'Edit book metadata' : 'Add book';
  $('bookDeleteBtn').classList.toggle('hidden', !isEdit);
  setField('bfId', book?.id || '');
  setField('bfSource', book?.source || 'manual');
  setField('bfTitle', book?.title); setField('bfAuthor', book?.author); setField('bfGenre', book?.genre);
  setField('bfIsbn', book?.isbn); setField('bfAsin', book?.asin); setField('bfPublisher', book?.publisher);
  setField('bfYear', book?.publishedYear || ''); setField('bfPages', book?.pages || '');
  setField('bfCurrentPage', book?.currentPage || ''); setField('bfLanguage', book?.language);
  setField('bfStatus', book?.status || 'want'); setField('bfRating', book?.rating || 0);
  setField('bfCover', book?.coverUrl); setField('bfDescription', book?.description);
  updateCoverPreview();
  openModal('bookModal');
  setTimeout(() => $('bfTitle').focus(), 50);
}
$('addBookBtn').onclick = () => openBookForm(null);
$('bookDeleteBtn').onclick = async () => {
  const id = $('bfId').value;
  const b = state.books.find((x) => String(x.id) === String(id));
  if (!confirm(`Delete “${b?.title || 'this book'}” and all its logs & notes?`)) return;
  await api(`/api/books/${id}`, { method: 'DELETE' });
  closeModal('bookModal');
  toast('Book deleted');
  refreshAll();
};
$('bookForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = {
    title: $('bfTitle').value.trim(), author: $('bfAuthor').value.trim(), genre: $('bfGenre').value.trim(),
    isbn: $('bfIsbn').value.trim(), asin: $('bfAsin').value.trim(), publisher: $('bfPublisher').value.trim(),
    publishedYear: $('bfYear').value, pages: $('bfPages').value, currentPage: $('bfCurrentPage').value,
    language: $('bfLanguage').value.trim(), status: $('bfStatus').value, rating: $('bfRating').value,
    coverUrl: $('bfCover').value.trim(), description: $('bfDescription').value, source: $('bfSource').value || 'manual',
  };
  const id = $('bfId').value;
  try {
    if (id) await api(`/api/books/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
    else await api('/api/books', { method: 'POST', body: JSON.stringify(payload) });
    closeModal('bookModal');
    toast(id ? 'Book updated ✅' : 'Book added to your library 📚');
    await refreshAll();
    if (id && state.detailId === Number(id)) openDetail(Number(id));
  } catch (err) { $('bookFormError').textContent = err.message; $('bookFormError').classList.remove('hidden'); }
});

/* ---------------- book detail: metadata, notes, logs ---------------- */
async function openDetail(id) {
  state.detailId = id;
  try {
    const { book, logs, notes } = await api(`/api/books/${id}`);
    $('detailTitle').textContent = book.title;
    const pct = book.pages > 0 ? Math.min(100, Math.round((book.currentPage / book.pages) * 100)) : 0;
    const meta = [
      ['Author', book.author], ['Genre', book.genre], ['Status', STATUS_LABEL[book.status] || book.status],
      ['Rating', book.rating ? `${stars(book.rating)} (${book.rating}/5)` : 'Not rated'],
      ['ISBN', book.isbn], ['ASIN', book.asin], ['Publisher', book.publisher],
      ['Published', book.publishedYear], ['Language', book.language],
      ['Pages', book.pages ? `${book.currentPage} / ${book.pages} read (${pct}%)` : ''],
      ['Started', book.startedAt], ['Finished', book.finishedAt],
      ['Added via', book.source === 'lookup' ? 'ISBN/ASIN lookup' : 'Manual'],
    ].filter(([, v]) => v !== '' && v != null);
    $('detailBody').innerHTML = `
      <div class="detail-head">
        ${book.coverUrl ? `<img data-cover="${esc(book.title)}" src="${esc(book.coverUrl)}" alt="cover">` : `<div class="detail-cover-fallback">${esc((book.title || '?').charAt(0).toUpperCase())}</div>`}
        <div style="flex:1;min-width:0">
          <div class="muted">${esc(book.author || '')}${book.genre ? ' · ' + esc(book.genre) : ''}</div>
          ${book.pages > 0 ? `<div class="progress" style="margin:8px 0"><div style="width:${pct}%"></div></div>` : ''}
          ${book.description ? `<p>${esc(book.description)}</p>` : ''}
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">
            <button class="btn small primary" id="detailTimer">⏱ Start/read timer</button>
            <button class="btn small" id="detailLog">＋ Log session</button>
            <button class="btn small ghost" id="detailEdit">✏️ Edit metadata</button>
          </div>
        </div>
      </div>
      <table class="meta-table">${meta.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</table>

      <h3>✍️ Notes about this book <span class="muted small">(${notes.length})</span></h3>
      <div id="detailNotes">
        ${notes.length ? notes.map((n) => `
          <div class="note-item">
            <div class="nh"><span>${esc(n.createdAt.slice(0, 10))}${n.page ? ' · page ' + n.page : ''}</span>
            <span><button class="icon-btn" data-note-edit="${n.id}" title="Edit note">✏️</button><button class="icon-btn" data-note-del="${n.id}" title="Delete note">🗑</button></span></div>
            <div>${esc(n.body).replace(/\n/g, '<br>')}</div>
          </div>`).join('') : '<p class="muted">No notes yet — jot down quotes, thoughts or questions while reading.</p>'}
      </div>
      <div class="note-add">
        <input id="notePage" type="number" min="0" placeholder="Page (opt.)">
        <textarea id="noteBody" rows="2" placeholder="Write a note about this book…"></textarea>
        <button class="btn primary" id="noteAdd">Add note</button>
      </div>

      <h3>🗓️ Reading log for this book <span class="muted small">(${logs.length} sessions)</span></h3>
      <div id="detailLogs">
        ${logs.length ? logs.map((l) => `<div class="log-item"><span class="when">${esc(l.date)}</span><span class="what">${l.minutes ? fmtMinutes(l.minutes) : ''}${l.minutes && l.pages ? ' · ' : ''}${l.pages ? l.pages + ' pages' : ''}${l.note ? `<br><span class="muted">“${esc(l.note)}”</span>` : ''}</span><button class="icon-btn" data-log-del="${l.id}" title="Delete session">🗑</button></div>`).join('') : '<p class="muted">No sessions logged for this book yet.</p>'}
      </div>`;
    hookCoverFallbacks($('detailBody'));
    openModal('detailModal');
    $('detailTimer').onclick = () => { closeModal('detailModal'); startTimerFor(book.id); };
    $('detailLog').onclick = () => openLogForm({ bookId: book.id });
    $('detailEdit').onclick = () => openBookForm(book);
    $('noteAdd').onclick = async () => {
      const body = $('noteBody').value.trim();
      if (!body) { toast('Write a note first.', true); return; }
      const beforeStats = state.stats;
      await api('/api/notes', { method: 'POST', body: JSON.stringify({ bookId: book.id, page: $('notePage').value, body }) });
      toast('Note saved ✍️ (+5 XP)');
      openDetail(book.id);
      await refreshAll();
      rewardToasts(beforeStats).forEach((m) => toast(m));
    };
    $('detailBody').querySelectorAll('[data-note-del]').forEach((b) => b.onclick = async () => {
      if (!confirm('Delete this note?')) return;
      await api(`/api/notes/${b.dataset.noteDel}`, { method: 'DELETE' });
      toast('Note deleted');
      openDetail(book.id); refreshAll();
    });
    $('detailBody').querySelectorAll('[data-note-edit]').forEach((b) => b.onclick = async () => {
      const note = notes.find((n) => String(n.id) === b.dataset.noteEdit);
      const body = prompt('Edit note:', note?.body || '');
      if (body == null || !body.trim()) return;
      await api(`/api/notes/${note.id}`, { method: 'PUT', body: JSON.stringify({ body: body.trim(), page: note.page }) });
      toast('Note updated');
      openDetail(book.id);
    });
    $('detailBody').querySelectorAll('[data-log-del]').forEach((b) => b.onclick = async () => {
      if (!confirm('Delete this session?')) return;
      await api(`/api/logs/${b.dataset.logDel}`, { method: 'DELETE' });
      toast('Session deleted');
      openDetail(book.id); refreshAll();
    });
  } catch (err) { toast(err.message, true); }
}

/* ---------------- log form ---------------- */
function fillBookSelects() {
  const opts = state.books.map((b) => `<option value="${b.id}">${esc(b.title)}${b.status === 'reading' ? ' (reading)' : ''}</option>`).join('');
  const keepLf = $('lfBook').value, keepTimer = $('timerBook').value;
  $('lfBook').innerHTML = opts || '<option value="">No books yet — add one first</option>';
  $('timerBook').innerHTML = opts || '<option value="">No books yet</option>';
  if (keepLf) $('lfBook').value = keepLf;
  if (keepTimer) $('timerBook').value = keepTimer;
}
function openLogForm({ bookId = null, date = '', minutes = '', pages = '' } = {}) {
  fillBookSelects();
  $('logFormError').classList.add('hidden');
  if (bookId) $('lfBook').value = String(bookId);
  else if (!bookId) {
    const firstReading = state.books.find((b) => b.status === 'reading');
    if (firstReading) $('lfBook').value = String(firstReading.id);
  }
  $('lfDate').value = date || todayStr();
  $('lfMinutes').value = minutes;
  $('lfPages').value = pages;
  $('lfNote').value = '';
  openModal('logModal');
}
function rewardToasts(before) {
  if (!before || !state.stats) return [];
  const msgs = [];
  const beforeBadges = new Set((before.badges || []).filter((b) => b.earned).map((b) => b.id));
  state.stats.badges.filter((b) => b.earned && !beforeBadges.has(b.id)).forEach((b) => msgs.push(`🏅 Badge earned: ${b.name} (+${b.xp} XP)`));
  const count = (s) => ['daily', 'weekly', 'monthly'].reduce((a, t) => a + (s.missionTotals?.completed?.[t] || 0), 0);
  const diff = count(state.stats) - count(before);
  if (diff > 0) msgs.push(`🎯 Mission${diff > 1 ? 's' : ''} completed — bonus XP awarded!`);
  if (state.stats.level.level > (before.level?.level || 1)) msgs.push(`🎉 Level up! You are now Level ${state.stats.level.level} — ${state.stats.level.title}`);
  return msgs.slice(0, 3);
}
$('logForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const bookId = Number($('lfBook').value);
  if (!bookId) { $('logFormError').textContent = 'Add a book to your library first.'; $('logFormError').classList.remove('hidden'); return; }
  const beforeStats = state.stats;
  try {
    const r = await api(`/api/books/${bookId}/logs`, {
      method: 'POST',
      body: JSON.stringify({ date: $('lfDate').value, minutes: $('lfMinutes').value, pages: $('lfPages').value, note: $('lfNote').value.trim() }),
    });
    closeModal('logModal');
    if (state.pendingTimerBook === bookId) { clearTimer(); state.pendingTimerBook = null; }
    await refreshAll();
    const rewards = rewardToasts(beforeStats);
    if (rewards.length) rewards.forEach((m) => toast(m));
    else if (r.book?.status === 'finished' && r.book?.finishedAt === $('lfDate').value) toast('🏁 Book finished! +50 XP');
    else toast('Session logged ✅ XP earned');
    if (state.detailId === bookId && !$('detailModal').classList.contains('hidden')) openDetail(bookId);
  } catch (err) { $('logFormError').textContent = err.message; $('logFormError').classList.remove('hidden'); }
});

/* ---------------- session timer ---------------- */
let timer = { bookId: '', accumulatedMs: 0, startedAt: null, goalMin: 0 };
try { const saved = JSON.parse(localStorage.getItem('bt_timer_v1') || 'null'); if (saved) timer = { ...timer, ...saved }; } catch {}
function saveTimer() { try { localStorage.setItem('bt_timer_v1', JSON.stringify(timer)); } catch {} }
function elapsedMs() { return timer.accumulatedMs + (timer.startedAt ? Date.now() - timer.startedAt : 0); }
function fmtClock(ms) {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const mm = String(m).padStart(2, '0'), ss = String(sec).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}
function renderTimerBooks() {
  const sel = $('timerBook');
  if (timer.bookId) sel.value = String(timer.bookId);
  updateTimerUI();
}
function updateTimerUI() {
  const ms = elapsedMs();
  $('timerClock').textContent = fmtClock(ms) + (timer.goalMin ? ` / ${timer.goalMin}m` : '');
  $('timerToggleTime').textContent = ms > 0 || timer.startedAt ? `Reading · ${fmtClock(ms)}` : 'Timer';
  $('timerStartPause').textContent = timer.startedAt ? '⏸ Pause' : (ms > 0 ? '▶ Resume' : '▶ Start');
  $('timerFinish').disabled = !(ms > 0 || timer.startedAt);
  $('timerDiscard').disabled = !(ms > 0 || timer.startedAt);
  document.querySelectorAll('#timerGoals .chip').forEach((c) => c.classList.toggle('active', Number(c.dataset.goal) === timer.goalMin));
}
function timerTickInit() {
  setInterval(updateTimerUI, 250);
  updateTimerUI();
}
function startTimerFor(bookId) {
  timer.bookId = String(bookId);
  saveTimer();
  renderTimerBooks();
  $('timerBody').classList.remove('hidden');
  if (!timer.startedAt) { timer.startedAt = Date.now(); saveTimer(); updateTimerUI(); }
  $('timerPanel').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
$('timerToggle').onclick = () => $('timerBody').classList.toggle('hidden');
$('timerBook').addEventListener('change', (e) => { timer.bookId = e.target.value; saveTimer(); });
$('timerGoals').addEventListener('click', (e) => {
  const chip = e.target.closest('[data-goal]');
  if (!chip) return;
  timer.goalMin = Number(chip.dataset.goal);
  saveTimer(); updateTimerUI();
});
$('timerStartPause').onclick = () => {
  if (!timer.bookId) { toast('Add or pick a book first (Library tab).', true); return; }
  if (timer.startedAt) { timer.accumulatedMs += Date.now() - timer.startedAt; timer.startedAt = null; }
  else timer.startedAt = Date.now();
  saveTimer(); updateTimerUI();
};
function clearTimer() {
  timer = { bookId: timer.bookId, accumulatedMs: 0, startedAt: null, goalMin: timer.goalMin };
  saveTimer(); updateTimerUI();
}
$('timerDiscard').onclick = () => {
  if (elapsedMs() > 0 && !confirm('Discard this timer session? It will not be logged.')) return;
  clearTimer();
  toast('Timer discarded');
};
$('timerFinish').onclick = () => {
  const ms = elapsedMs();
  if (ms <= 0) return;
  if (timer.startedAt) { timer.accumulatedMs += Date.now() - timer.startedAt; timer.startedAt = null; }
  const minutes = Math.max(1, Math.round(timer.accumulatedMs / 60000));
  state.pendingTimerBook = Number(timer.bookId);
  saveTimer(); updateTimerUI();
  openLogForm({ bookId: Number(timer.bookId), minutes });
  toast(`⏱ Session timer: ${fmtClock(ms)} — add pages & save to log it.`);
};

/* ---------------- recap card ---------------- */
$('recapPeriodChips').addEventListener('click', (e) => {
  const chip = e.target.closest('[data-period]');
  if (!chip) return;
  state.recapPeriod = chip.dataset.period;
  state.recapAnchor = todayStr();
  document.querySelectorAll('#recapPeriodChips .chip').forEach((c) => c.classList.toggle('active', c === chip));
  $('recapPrev').disabled = $('recapNext').disabled = state.recapPeriod === 'all';
  loadRecap();
});
function shiftAnchor(dir) {
  const d = new Date(state.recapAnchor + 'T12:00:00');
  if (state.recapPeriod === 'month') d.setMonth(d.getMonth() + dir);
  else if (state.recapPeriod === 'year') d.setFullYear(d.getFullYear() + dir);
  else return;
  state.recapAnchor = todayStr(d);
  loadRecap();
}
$('recapPrev').onclick = () => shiftAnchor(-1);
$('recapNext').onclick = () => shiftAnchor(1);
async function loadRecap() {
  try {
    const r = await api(`/api/recap?period=${state.recapPeriod}&date=${state.recapAnchor}`);
    state.recapData = r;
    $('recapLabel').textContent = '· ' + r.label;
    const t = r.totals;
    const tiles = [
      [t.booksFinished, 'books finished'],
      [fmtNum(t.pages), 'pages read'],
      [fmtMinutes(t.minutes), 'reading time'],
      [t.sessions, 'sessions'],
      [t.activeDays, 'active days'],
      [fmtMinutes(t.avgMinutesPerActiveDay), 'avg / active day'],
    ];
    $('recapSummary').innerHTML = tiles.map(([n, l]) => `<div class="tile"><div class="num">${esc(n)}</div><div class="lbl">${esc(l)}</div></div>`).join('')
      + (t.bestDay ? `<div class="tile"><div class="num">🏅 ${esc(t.bestDay.date)}</div><div class="lbl">best day · ${fmtMinutes(t.bestDay.minutes)}</div></div>` : '');
    drawRecapCard(r);
  } catch (err) { toast(err.message, true); }
}
function wrapText(ctx, text, x, y, maxWidth, lineHeight, maxLines = 3) {
  const words = String(text).split(/\s+/);
  let line = '', lines = 0;
  for (const w of words) {
    const test = line ? line + ' ' + w : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, y); lines++;
      if (lines >= maxLines) return y + lines * lineHeight;
      line = w; y += lineHeight;
    } else line = test;
  }
  if (line) { ctx.fillText(line, x, y); lines++; }
  return y + lines * lineHeight;
}
function trunc(ctx, text, maxWidth) {
  let t = String(text || '');
  while (t.length > 3 && ctx.measureText(t + '…').width > maxWidth) t = t.slice(0, -1);
  return ctx.measureText(t).width > maxWidth ? t : t + (String(text).length > t.length ? '…' : '');
}
function drawRecapCard(r) {
  const cv = $('recapCanvas'), ctx = cv.getContext('2d');
  const W = cv.width, H = cv.height;
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#1e3d27'); g.addColorStop(0.55, '#2f5d3a'); g.addColorStop(1, '#7a4a12');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(255,255,255,.06)';
  for (const [cx, cy, rr] of [[90, 120, 220], [980, 300, 160], [200, 1180, 260], [900, 1250, 200]]) { ctx.beginPath(); ctx.arc(cx, cy, rr, 0, 7); ctx.fill(); }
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
  const boxW = (W - 160 - 24) / 2, boxH = 150, x0 = 80, y0 = 400;
  stats.forEach(([v, l], i) => {
    const x = x0 + (i % 2) * (boxW + 24), y = y0 + Math.floor(i / 2) * (boxH + 24);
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
function recapPngBlob() {
  return new Promise((resolve) => $('recapCanvas').toBlob(resolve, 'image/png'));
}
function recapFileName() {
  const r = state.recapData;
  const safe = (r?.label || state.recapPeriod).replace(/[^a-zA-Z0-9]+/g, '-').toLowerCase();
  return `booktracker-recap-${state.recapPeriod}-${safe}.png`;
}
function downloadRecap() {
  $('recapCanvas').toBlob((blob) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = recapFileName();
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }, 'image/png');
}
$('recapDownload').onclick = () => { downloadRecap(); toast('Recap card downloaded ⬇'); };
$('recapShare').onclick = async () => {
  const r = state.recapData; if (!r) return;
  const text = recapText(r);
  const blob = await recapPngBlob();
  const file = blob ? new File([blob], recapFileName(), { type: 'image/png' }) : null;
  try {
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: 'My BookTracker reading recap', text });
      toast('Shared! 🎉');
    } else if (navigator.share) {
      await navigator.share({ title: 'My BookTracker reading recap', text });
    } else {
      downloadRecap();
      toast('Sharing not supported here — card downloaded instead ⬇');
    }
  } catch (e) { if (e.name !== 'AbortError') toast('Share failed — download the card instead.', true); }
};
function recapText(r) {
  const t = r.totals;
  const top = r.topBooks.map((b, i) => `${i + 1}. ${b.title} (${b.pages ? b.pages + ' pages' : fmtMinutes(b.minutes)})`).join('\n');
  return `📚 My BookTracker Reading Recap — ${r.label}\n` +
    `✅ ${t.booksFinished} finished · 📖 ${fmtNum(t.pages)} pages · ⏱ ${fmtMinutes(t.minutes)} read · 🗓 ${t.activeDays} active days\n` +
    (top ? `Top books:\n${top}\n` : '') +
    `Lv ${r.level.level} ${r.level.title} · 🏅 ${r.badgesEarned} badges earned`;
}
$('recapCopy').onclick = async () => {
  if (!state.recapData) return;
  try { await navigator.clipboard.writeText(recapText(state.recapData)); toast('Recap summary copied 📋'); }
  catch { toast('Clipboard blocked by browser.', true); }
};

/* ---------------- init ---------------- */
(async function init() {
  try {
    const me = await api('/api/auth/me');
    await showApp(me.username);
  } catch {
    $('authScreen').classList.remove('hidden');
  }
})();
