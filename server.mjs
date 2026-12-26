#!/usr/bin/env node
/* BookTracker server — zero npm dependencies.
 * Storage : SQLite via Node builtin node:sqlite (Node >= 22.5), file data/books.db
 * Auth    : open registration (new members sign up), username+password (scrypt),
 *           HttpOnly session cookie. All data isolated per user.
 * Lookup  : ISBN/ASIN -> Google Books API, fallback OpenLibrary; title search via OpenLibrary.
 * Run     : node server.mjs   (PORT/HOST/DATA_DIR env; default 127.0.0.1:8788)
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8788);
const HOST = process.env.HOST || '127.0.0.1';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const PUBLIC_DIR = fs.existsSync(path.join(__dirname, 'dist', 'index.html'))
  ? path.join(__dirname, 'dist')
  : path.join(__dirname, 'public');
const MAX_BODY = 2 * 1024 * 1024;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
};

fs.mkdirSync(DATA_DIR, { recursive: true });
const startedAt = Date.now();
const nowISO = () => new Date().toISOString();
const todayStr = (d = new Date()) => d.toISOString().slice(0, 10);
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const normalizeUser = (u) => String(u || '').trim().toLowerCase();
const validUsername = (u) => /^[a-z0-9_.-]{3,32}$/.test(u);
const hashPassword = (pw, salt) => crypto.scryptSync(String(pw), salt, 64).toString('hex');
const newSalt = () => crypto.randomBytes(16).toString('hex');
function verifyPassword(pw, salt, expectedHex) {
  try {
    const got = crypto.scryptSync(String(pw), salt, 64);
    const exp = Buffer.from(expectedHex, 'hex');
    return got.length === exp.length && crypto.timingSafeEqual(got, exp);
  } catch { return false; }
}

/* ---------------- SQLite ---------------- */
let db;
try {
  const { DatabaseSync } = await import('node:sqlite');
  db = new DatabaseSync(path.join(DATA_DIR, 'books.db'));
} catch (e) {
  console.error(`[book-tracker] node:sqlite tidak tersedia (${e.message}). Butuh Node >= 22.5.`);
  process.exit(1);
}
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  username TEXT PRIMARY KEY,
  pass_hash TEXT NOT NULL, salt TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, username TEXT NOT NULL, expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS books (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL,
  title TEXT NOT NULL, author TEXT DEFAULT '', genre TEXT DEFAULT '', language TEXT DEFAULT '',
  isbn TEXT DEFAULT '', asin TEXT DEFAULT '',
  publisher TEXT DEFAULT '', published_year INTEGER,
  pages INTEGER NOT NULL DEFAULT 0, current_page INTEGER NOT NULL DEFAULT 0,
  cover_url TEXT DEFAULT '', description TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'want' CHECK (status IN ('want','reading','finished','dropped')),
  rating INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'manual',
  started_at TEXT, finished_at TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_books_user ON books(username);
CREATE TABLE IF NOT EXISTS logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL, book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  date TEXT NOT NULL, minutes INTEGER NOT NULL DEFAULT 0, pages INTEGER NOT NULL DEFAULT 0,
  note TEXT DEFAULT '', created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_logs_user_date ON logs(username, date);
CREATE TABLE IF NOT EXISTS notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL, book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  page INTEGER, body TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notes_book ON notes(book_id);
`);
try { db.exec('PRAGMA foreign_keys = ON;'); } catch {}

const q = {
  getUser: db.prepare('SELECT * FROM users WHERE username = ?'),
  createUser: db.prepare('INSERT INTO users (username, pass_hash, salt, created_at) VALUES (?, ?, ?, ?)'),
  setPassword: db.prepare('UPDATE users SET pass_hash = ?, salt = ? WHERE username = ?'),
  createSession: db.prepare('INSERT OR REPLACE INTO sessions (token_hash, username, expires_at) VALUES (?, ?, ?)'),
  getSessionRow: db.prepare('SELECT * FROM sessions WHERE token_hash = ?'),
  deleteSession: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),
  deleteUserSessions: db.prepare('DELETE FROM sessions WHERE username = ?'),
  listBooks: db.prepare('SELECT * FROM books WHERE username = ? ORDER BY updated_at DESC, id DESC'),
  getBook: db.prepare('SELECT * FROM books WHERE id = ? AND username = ?'),
  listLogs: db.prepare(`SELECT l.*, b.title AS book_title, b.author AS book_author
                        FROM logs l JOIN books b ON b.id = l.book_id
                        WHERE l.username = ? ORDER BY l.date DESC, l.id DESC`),
  getBookLogs: db.prepare('SELECT * FROM logs WHERE book_id = ? AND username = ? ORDER BY date DESC, id DESC'),
  getBookNotes: db.prepare('SELECT * FROM notes WHERE book_id = ? AND username = ? ORDER BY created_at DESC, id DESC'),
  allNotes: db.prepare('SELECT * FROM notes WHERE username = ? ORDER BY created_at DESC'),
};

/* ---------------- http helpers ---------------- */
function sendJson(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > MAX_BODY) req.destroy(); else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}
function sessionToken(req) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const [k, v] = part.trim().split('=');
    if (k === 'bt_session' && v) return v;
  }
  return null;
}
function authedUser(req) {
  const t = sessionToken(req);
  if (!t) return null;
  const r = q.getSessionRow.get(sha256(t));
  if (!r) return null;
  if (new Date(r.expires_at).getTime() < Date.now()) { q.deleteSession.run(sha256(t)); return null; }
  return r.username;
}
function setSessionCookie(res, username) {
  q.deleteUserSessions.run(username);
  const token = crypto.randomBytes(32).toString('hex');
  q.createSession.run(sha256(token), username, new Date(Date.now() + SESSION_TTL_MS).toISOString());
  res.setHeader('Set-Cookie', `bt_session=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${Math.round(SESSION_TTL_MS / 1000)}`);
}
const loginFailures = new Map(), registerAttempts = new Map();
function _recent(map, req, windowMs) {
  const ip = req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const arr = (map.get(ip) || []).filter((t) => now - t < windowMs);
  map.set(ip, arr);
  return { ip, arr, now };
}
const loginRateLimited = (req) => _recent(loginFailures, req, 600000).arr.length >= 10;
function recordLoginFailure(req) { const r = _recent(loginFailures, req, 600000); r.arr.push(r.now); loginFailures.set(r.ip, r.arr); }
function registerRateLimited(req) { const r = _recent(registerAttempts, req, 600000); r.arr.push(r.now); registerAttempts.set(r.ip, r.arr); return r.arr.length > 20; }

/* ---------------- domain: mapping / validation ---------------- */
const STATUSES = ['want', 'reading', 'finished', 'dropped'];
const intOr = (v, def = 0) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : def; };
const str = (v, max = 2000) => String(v ?? '').trim().slice(0, max);

function bookOut(r) {
  if (!r) return null;
  return {
    id: r.id, title: r.title, author: r.author, genre: r.genre, language: r.language,
    isbn: r.isbn, asin: r.asin, publisher: r.publisher,
    publishedYear: r.published_year, pages: r.pages, currentPage: r.current_page,
    coverUrl: r.cover_url, description: r.description, status: r.status, rating: r.rating,
    source: r.source, startedAt: r.started_at, finishedAt: r.finished_at,
    createdAt: r.created_at, updatedAt: r.updated_at,
  };
}
function logOut(r) {
  return { id: r.id, bookId: r.book_id, bookTitle: r.book_title || '', date: r.date, minutes: r.minutes, pages: r.pages, note: r.note, createdAt: r.created_at };
}
function noteOut(r) {
  return { id: r.id, bookId: r.book_id, page: r.page, body: r.body, createdAt: r.created_at, updatedAt: r.updated_at };
}
/* Returns {error} or normalized fields. `existing` = current row (for PUT) or null. */
function normalizeBook(body, existing = null) {
  const title = str(body.title, 300);
  if (!title) return { error: 'Judul buku wajib diisi.' };
  const status = STATUSES.includes(body.status) ? body.status : (existing?.status || 'want');
  const pages = Math.max(0, intOr(body.pages, existing?.pages || 0));
  let currentPage = Math.max(0, intOr(body.currentPage, existing?.current_page || 0));
  if (pages > 0) currentPage = Math.min(currentPage, pages);
  if (status !== 'reading' && body.currentPage === undefined && existing) currentPage = existing.current_page;
  const year = intOr(body.publishedYear, existing?.published_year || 0);
  const now = nowISO();
  let startedAt = existing?.started_at || null;
  let finishedAt = existing?.finished_at || null;
  if (status === 'reading' && !startedAt) startedAt = todayStr();
  if (status === 'finished') { if (!finishedAt) finishedAt = todayStr(); if (pages > 0 && currentPage < pages && body.currentPage === undefined) currentPage = pages; }
  if (status !== 'finished') finishedAt = null;
  return {
    fields: {
      title, author: str(body.author, 200), genre: str(body.genre, 80), language: str(body.language, 40),
      isbn: str(body.isbn, 30).replace(/[\s-]/g, '').toUpperCase(),
      asin: str(body.asin, 30).replace(/[\s-]/g, '').toUpperCase(),
      publisher: str(body.publisher, 200),
      published_year: year > 0 ? year : null,
      pages, current_page: currentPage,
      cover_url: str(body.coverUrl, 1000), description: str(body.description),
      status, rating: Math.min(5, Math.max(0, intOr(body.rating, existing?.rating || 0))),
      source: body.source === 'lookup' ? 'lookup' : (existing?.source || 'manual'),
      started_at: startedAt, finished_at: finishedAt, updated_at: now,
    },
  };
}
const BOOK_COLS = ['title','author','genre','language','isbn','asin','publisher','published_year','pages','current_page','cover_url','description','status','rating','source','started_at','finished_at','updated_at'];
function saveBook(username, fields, id = null) {
  if (id) {
    db.prepare(`UPDATE books SET ${BOOK_COLS.map((c) => `${c} = ?`).join(', ')} WHERE id = ? AND username = ?`)
      .run(...BOOK_COLS.map((c) => fields[c]), id, username);
    return id;
  }
  const info = db.prepare(`INSERT INTO books (username, created_at, ${BOOK_COLS.join(', ')}) VALUES (?, ?, ${BOOK_COLS.map(() => '?').join(', ')})`)
    .run(username, fields.updated_at, ...BOOK_COLS.map((c) => fields[c]));
  return Number(info.lastInsertRowid);
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function validDate(s) { return DATE_RE.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z')); }

/* ---------------- gamification: XP, levels, badges ---------------- */
/* XP rules: 1 XP per reading minute, 2 XP per page logged, +50 XP per finished book, +5 XP per note,
 * plus one-time badge XP (10–400 by difficulty) and mission XP (daily 10–50, weekly 30–150, monthly 200–400). */
function xpBreakdown(books, logs, notes) {
  const minutes = logs.reduce((a, l) => a + l.minutes, 0);
  const pages = logs.reduce((a, l) => a + l.pages, 0);
  const finished = books.filter((b) => b.status === 'finished').length;
  return { minutes, pages, finished, notes: notes.length, total: minutes + pages * 2 + finished * 50 + notes.length * 5 };
}
/* Cumulative XP needed to reach `level` (level 1 = 0). */
const xpForLevel = (level) => (level <= 1 ? 0 : Math.round(150 * Math.pow(level - 1, 1.7)));
function levelInfo(totalXp) {
  let level = 1;
  while (xpForLevel(level + 1) <= totalXp) level++;
  const into = totalXp - xpForLevel(level);
  const span = xpForLevel(level + 1) - xpForLevel(level);
  const titles = [[1,'Novice Reader'],[2,'Page Turner'],[3,'Bookworm'],[4,'Chapter Chaser'],[5,'Story Seeker'],[6,'Literary Explorer'],[8,'Master Reader'],[10,'Grand Bibliophile'],[13,'Legend of the Library']];
  let title = titles[0][1];
  for (const [min, t] of titles) if (level >= min) title = t;
  return { level, title, totalXp, xpIntoLevel: into, xpToNext: span - into, xpForNext: span, progress: span ? into / span : 0 };
}
function dateStreaks(uniqueDatesAsc) {
  const set = new Set(uniqueDatesAsc);
  let longest = 0, run = 0, prev = null;
  for (const d of uniqueDatesAsc) {
    if (prev) {
      const expected = new Date(Date.parse(prev + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
      run = d === expected ? run + 1 : 1;
    } else run = 1;
    longest = Math.max(longest, run);
    prev = d;
  }
  let current = 0;
  const cursor = new Date();
  const today = todayStr(cursor);
  if (!set.has(today)) cursor.setUTCDate(cursor.getUTCDate() - 1); // streak may end yesterday
  while (set.has(todayStr(cursor))) { current++; cursor.setUTCDate(cursor.getUTCDate() - 1); }
  return { current, longest };
}

/* xp = bonus XP awarded once when the badge is earned (harder badge = more XP). */
const BADGES = [
  { id: 'first-steps',   icon: '🌱', name: 'First Steps',       desc: 'Log your first reading session', xp: 10 },
  { id: 'lookup-hunter', icon: '🔍', name: 'Lookup Hunter',     desc: 'Add a book via ISBN/ASIN lookup', xp: 10 },
  { id: 'reviewer',      icon: '⭐', name: 'Reviewer',          desc: 'Give a book a star rating', xp: 15 },
  { id: 'weekend',       icon: '🌴', name: 'Weekend Warrior',   desc: 'Read on a Saturday or Sunday', xp: 20 },
  { id: 'finisher-1',    icon: '✅', name: 'First Finish',      desc: 'Finish your first book', xp: 25 },
  { id: 'library-10',    icon: '📚', name: 'Collector',         desc: 'Have 10 books in your library', xp: 25 },
  { id: 'note-taker',    icon: '✍️',  name: 'Note Taker',        desc: 'Write 5 notes about your books', xp: 25 },
  { id: 'explorer',      icon: '🧭', name: 'Genre Explorer',    desc: 'Read books from 3 different genres', xp: 30 },
  { id: 'streak-3',      icon: '🔥', name: 'On Fire',           desc: 'Read 3 days in a row', xp: 30 },
  { id: 'night-owl',     icon: '🦉', name: 'Night Owl',         desc: 'Log a session late at night (22:00–04:00)', xp: 30 },
  { id: 'hour-reader',   icon: '⏱️',  name: 'Hour Reader',       desc: 'Read 60+ minutes in one session', xp: 40 },
  { id: 'pages-100',     icon: '📖', name: 'Page Turner',       desc: 'Read 100 pages in total', xp: 40 },
  { id: 'marathon',      icon: '🏃', name: 'Marathon',          desc: '120+ minutes or 100+ pages in one day', xp: 75 },
  { id: 'streak-7',      icon: '🔥', name: 'Week Warrior',      desc: 'Read 7 days in a row', xp: 75 },
  { id: 'pages-500',     icon: '📚', name: 'Bookworm',          desc: 'Read 500 pages in total', xp: 100 },
  { id: 'finisher-5',    icon: '🎓', name: 'Quintet',           desc: 'Finish 5 books', xp: 100 },
  { id: 'pages-1000',    icon: '🏆', name: 'Thousand Pages',    desc: 'Read 1,000 pages in total', xp: 200 },
  { id: 'finisher-10',   icon: '🦉', name: 'Decade Reader',     desc: 'Finish 10 books', xp: 200 },
  { id: 'streak-30',     icon: '🌟', name: 'Unstoppable',       desc: 'Read 30 days in a row', xp: 200 },
  { id: 'finisher-25',   icon: '👑', name: 'Library Royalty',   desc: 'Finish 25 books', xp: 400 },
];
function earnedBadges(ctx) {
  const c = ctx;
  const checks = {
    'first-steps': c.logs >= 1,
    'lookup-hunter': c.lookupBooks >= 1,
    'hour-reader': c.maxSessionMinutes >= 60,
    'marathon': c.maxDayMinutes >= 120 || c.maxDayPages >= 100,
    'pages-100': c.totalPages >= 100,
    'pages-500': c.totalPages >= 500,
    'pages-1000': c.totalPages >= 1000,
    'finisher-1': c.finished >= 1,
    'finisher-5': c.finished >= 5,
    'finisher-10': c.finished >= 10,
    'finisher-25': c.finished >= 25,
    'streak-3': c.streaks.longest >= 3,
    'streak-7': c.streaks.longest >= 7,
    'streak-30': c.streaks.longest >= 30,
    'weekend': c.hasWeekend,
    'night-owl': c.hasNight,
    'note-taker': c.notes >= 5,
    'explorer': c.genres >= 3,
    'reviewer': c.rated >= 1,
    'library-10': c.books >= 10,
  };
  return BADGES.map((b) => ({ ...b, earned: !!checks[b.id] }));
}
/* ---------------- missions: daily / weekly / monthly ----------------
 * Deterministic per period (seeded by username+period): everyone sees the
 * same missions for a given day/week/month. Progress comes from actual
 * logs/notes/books in the period; completing a mission awards its XP once.
 * XP by period × difficulty:
 *   daily   easy 10 · normal 25 · hard 50
 *   weekly  easy 30 · normal 75 · hard 150
 *   monthly normal 200 · hard 400
 */
const MISSION_XP = {
  daily: { easy: 10, normal: 25, hard: 50 },
  weekly: { easy: 30, normal: 75, hard: 150 },
  monthly: { normal: 200, hard: 400 },
};
const MISSION_SLOTS = { daily: ['easy', 'normal', 'hard'], weekly: ['easy', 'normal', 'hard'], monthly: ['normal', 'hard'] };
const METRIC_UNIT = { minutes: 'min', pages: 'pages', sessions: 'sessions', notes: 'notes', finished: 'books finished', added: 'books added', activeDays: 'active days' };
const MISSION_TEMPLATES = {
  daily: [
    { difficulty: 'easy', metric: 'minutes', target: 10, text: (t) => `Read ${t} minutes today` },
    { difficulty: 'easy', metric: 'pages', target: 5, text: (t) => `Read ${t} pages today` },
    { difficulty: 'easy', metric: 'sessions', target: 1, text: () => 'Log a reading session today' },
    { difficulty: 'easy', metric: 'notes', target: 1, text: () => 'Write a note about a book today' },
    { difficulty: 'normal', metric: 'minutes', target: 30, text: (t) => `Read ${t} minutes today` },
    { difficulty: 'normal', metric: 'pages', target: 20, text: (t) => `Read ${t} pages today` },
    { difficulty: 'normal', metric: 'sessions', target: 2, text: (t) => `Log ${t} reading sessions today` },
    { difficulty: 'hard', metric: 'minutes', target: 60, text: (t) => `Read ${t} minutes today` },
    { difficulty: 'hard', metric: 'pages', target: 40, text: (t) => `Read ${t} pages today` },
    { difficulty: 'hard', metric: 'notes', target: 2, text: (t) => `Write ${t} notes about your books today` },
  ],
  weekly: [
    { difficulty: 'easy', metric: 'minutes', target: 60, text: (t) => `Read ${t} minutes this week` },
    { difficulty: 'easy', metric: 'pages', target: 50, text: (t) => `Read ${t} pages this week` },
    { difficulty: 'easy', metric: 'sessions', target: 3, text: (t) => `Log ${t} reading sessions this week` },
    { difficulty: 'normal', metric: 'minutes', target: 180, text: (t) => `Read ${t} minutes this week` },
    { difficulty: 'normal', metric: 'pages', target: 100, text: (t) => `Read ${t} pages this week` },
    { difficulty: 'normal', metric: 'notes', target: 3, text: (t) => `Write ${t} notes this week` },
    { difficulty: 'normal', metric: 'added', target: 1, text: () => 'Add a new book to your library this week' },
    { difficulty: 'hard', metric: 'minutes', target: 300, text: (t) => `Read ${t} minutes this week` },
    { difficulty: 'hard', metric: 'pages', target: 200, text: (t) => `Read ${t} pages this week` },
    { difficulty: 'hard', metric: 'finished', target: 1, text: () => 'Finish a book this week' },
    { difficulty: 'hard', metric: 'activeDays', target: 5, text: (t) => `Read on ${t} different days this week` },
  ],
  monthly: [
    { difficulty: 'normal', metric: 'minutes', target: 600, text: (t) => `Read ${t} minutes this month` },
    { difficulty: 'normal', metric: 'pages', target: 300, text: (t) => `Read ${t} pages this month` },
    { difficulty: 'normal', metric: 'sessions', target: 12, text: (t) => `Log ${t} reading sessions this month` },
    { difficulty: 'normal', metric: 'finished', target: 1, text: () => 'Finish a book this month' },
    { difficulty: 'normal', metric: 'activeDays', target: 12, text: (t) => `Read on ${t} different days this month` },
    { difficulty: 'normal', metric: 'notes', target: 5, text: (t) => `Write ${t} notes this month` },
    { difficulty: 'hard', metric: 'minutes', target: 1200, text: (t) => `Read ${t} minutes this month` },
    { difficulty: 'hard', metric: 'pages', target: 500, text: (t) => `Read ${t} pages this month` },
    { difficulty: 'hard', metric: 'finished', target: 3, text: (t) => `Finish ${t} books this month` },
    { difficulty: 'hard', metric: 'activeDays', target: 20, text: (t) => `Read on ${t} different days this month` },
  ],
};
function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const parseDS = (ds) => new Date(ds + 'T12:00:00Z');
const fmtDS = (d) => d.toISOString().slice(0, 10);
const addDaysDS = (ds, n) => { const d = parseDS(ds); d.setUTCDate(d.getUTCDate() + n); return fmtDS(d); };
const mondayOf = (ds) => { const d = parseDS(ds); return addDaysDS(ds, -((d.getUTCDay() + 6) % 7)); };
function genMissions(periodType, periodKey, periodLabel, from, to, username, agg) {
  const rng = mulberry32(hashSeed(`${username}|${periodType}|${periodKey}`));
  const slots = MISSION_SLOTS[periodType];
  return slots.map((difficulty) => {
    const pool = MISSION_TEMPLATES[periodType].filter((t) => t.difficulty === difficulty);
    const shuffled = [...pool];
    for (let i = shuffled.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]; }
    const tpl = shuffled[0];
    const progress = agg[tpl.metric] || 0;
    return {
      id: `${periodType}:${periodKey}:${difficulty}:${tpl.metric}:${tpl.target}`,
      period: periodType, periodKey, periodLabel, from, to,
      difficulty, xp: MISSION_XP[periodType][difficulty],
      desc: tpl.text(tpl.target), metric: tpl.metric, unit: METRIC_UNIT[tpl.metric],
      target: tpl.target, progress, completed: progress >= tpl.target,
    };
  });
}
function computeMissions(username, { books, logs, notes }, clientToday) {
  const today = validDate(clientToday || '') ? clientToday : todayStr();
  const dayAgg = new Map();
  const day = (ds) => { let e = dayAgg.get(ds); if (!e) { e = { minutes: 0, pages: 0, sessions: 0, notes: 0, finished: 0, added: 0 }; dayAgg.set(ds, e); } return e; };
  for (const l of logs) { const e = day(l.date); e.minutes += l.minutes; e.pages += l.pages; e.sessions += 1; }
  for (const n of notes) day(n.created_at.slice(0, 10)).notes += 1;
  for (const b of books) {
    if (b.finished_at) day(b.finished_at).finished += 1;
    day(b.created_at.slice(0, 10)).added += 1;
  }
  const aggRange = (from, to) => {
    const agg = { minutes: 0, pages: 0, sessions: 0, notes: 0, finished: 0, added: 0, activeDays: 0 };
    for (let ds = from; ds <= to; ds = addDaysDS(ds, 1)) {
      const e = dayAgg.get(ds);
      if (!e) continue;
      agg.minutes += e.minutes; agg.pages += e.pages; agg.sessions += e.sessions;
      agg.notes += e.notes; agg.finished += e.finished; agg.added += e.added;
      if (e.sessions > 0) agg.activeDays += 1;
      if (ds === to) break; // guard against malformed loops
    }
    return agg;
  };
  const monday = mondayOf(today);
  const monthKey = today.slice(0, 7);
  const monthFirst = monthKey + '-01';
  const monthLast = fmtDS(new Date(Date.UTC(Number(monthKey.slice(0, 4)), Number(monthKey.slice(5, 7)), 0)));
  const current = {
    daily: { periodLabel: parseDS(today).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }), items: genMissions('daily', today, '', today, today, username, aggRange(today, today)) },
    weekly: { periodLabel: `Week of ${parseDS(monday).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}`, items: genMissions('weekly', monday, '', monday, addDaysDS(monday, 6), username, aggRange(monday, addDaysDS(monday, 6))) },
    monthly: { periodLabel: parseDS(monthFirst).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }), items: genMissions('monthly', monthKey, '', monthFirst, monthLast, username, aggRange(monthFirst, monthLast)) },
  };
  /* Historical mission XP: replay every period from first activity to today. */
  let xp = 0;
  const completed = { daily: 0, weekly: 0, monthly: 0 };
  const firstDates = [...dayAgg.keys()].sort();
  if (firstDates.length) {
    const first = firstDates[0];
    for (let ds = first; ds <= today; ds = addDaysDS(ds, 1)) {
      for (const m of genMissions('daily', ds, '', ds, ds, username, dayAgg.get(ds) || { minutes: 0, pages: 0, sessions: 0, notes: 0, finished: 0, added: 0, activeDays: 0 })) {
        if (m.completed) { xp += m.xp; completed.daily += 1; }
      }
      if (ds >= today) break;
    }
    for (let wk = mondayOf(first); wk <= monday; wk = addDaysDS(wk, 7)) {
      for (const m of genMissions('weekly', wk, '', wk, addDaysDS(wk, 6), username, aggRange(wk, addDaysDS(wk, 6)))) {
        if (m.completed) { xp += m.xp; completed.weekly += 1; }
      }
      if (wk >= monday) break;
    }
    const startMonth = first.slice(0, 7);
    let y = Number(startMonth.slice(0, 4)), mo = Number(startMonth.slice(5, 7));
    while (true) {
      const key = `${y}-${String(mo).padStart(2, '0')}`;
      const f = key + '-01';
      const l = fmtDS(new Date(Date.UTC(y, mo, 0)));
      for (const m of genMissions('monthly', key, '', f, l, username, aggRange(f, l))) {
        if (m.completed) { xp += m.xp; completed.monthly += 1; }
      }
      if (key >= monthKey) break;
      mo++; if (mo > 12) { mo = 1; y++; }
    }
  }
  return { current, xp, completed };
}

function computeStats(username, clientToday = '') {
  const books = q.listBooks.all(username);
  const logs = q.listLogs.all(username);
  const notes = q.allNotes.all(username);
  const xp = xpBreakdown(books, logs, notes);
  const byDate = {};
  for (const l of logs) {
    const d = (byDate[l.date] ||= { minutes: 0, pages: 0, sessions: 0 });
    d.minutes += l.minutes; d.pages += l.pages; d.sessions += 1;
  }
  const datesAsc = Object.keys(byDate).sort();
  const streaks = dateStreaks(datesAsc);
  /* Reading habit: number of days with at least one log, current & longest
   * streak, average pages per active day. */
  const activeDays = datesAsc.length;
  const avgPagesPerDay = activeDays ? Math.round(xp.pages / activeDays) : 0;
  const ctx = {
    habit: { days: activeDays, current: streaks.current, longest: streaks.longest, avgPagesPerDay },
    books: books.length,
    finished: books.filter((b) => b.status === 'finished').length,
    reading: books.filter((b) => b.status === 'reading').length,
    want: books.filter((b) => b.status === 'want').length,
    dropped: books.filter((b) => b.status === 'dropped').length,
    logs: logs.length,
    notes: notes.length,
    totalPages: xp.pages,
    totalMinutes: xp.minutes,
    maxSessionMinutes: logs.reduce((m, l) => Math.max(m, l.minutes), 0),
    maxDayMinutes: Object.values(byDate).reduce((m, d) => Math.max(m, d.minutes), 0),
    maxDayPages: Object.values(byDate).reduce((m, d) => Math.max(m, d.pages), 0),
    hasWeekend: logs.some((l) => { const day = new Date(l.date + 'T00:00:00Z').getUTCDay(); return day === 0 || day === 6; }),
    hasNight: logs.some((l) => { const h = new Date(l.created_at).getUTCHours(); return h >= 22 || h < 4; }),
    genres: new Set(books.map((b) => (b.genre || '').trim().toLowerCase()).filter(Boolean)).size,
    rated: books.filter((b) => b.rating > 0).length,
    lookupBooks: books.filter((b) => b.source === 'lookup').length,
    streaks,
  };
  const byMonth = {};
  for (const l of logs) {
    const m = l.date.slice(0, 7);
    const e = (byMonth[m] ||= { minutes: 0, pages: 0, sessions: 0 });
    e.minutes += l.minutes; e.pages += l.pages; e.sessions += 1;
  }
  /* hero books: latest read (most recent log) + top book (most pages logged) */
  const bookById = new Map(books.map((b) => [b.id, b]));
  const perBook = new Map();
  for (const l of logs) {
    const e = perBook.get(l.book_id) || { pages: 0, minutes: 0, sessions: 0 };
    e.pages += l.pages; e.minutes += l.minutes; e.sessions += 1;
    perBook.set(l.book_id, e);
  }
  let topEntry = null;
  for (const [bid, agg] of perBook) {
    if (!topEntry || agg.pages > topEntry.agg.pages || (agg.pages === topEntry.agg.pages && agg.minutes > topEntry.agg.minutes)) topEntry = { bid, agg };
  }
  const latestRead = logs.length && bookById.get(logs[0].book_id)
    ? { book: bookOut(bookById.get(logs[0].book_id)), log: logOut(logs[0]) }
    : null;
  const topBook = topEntry && bookById.get(topEntry.bid)
    ? { book: bookOut(bookById.get(topEntry.bid)), ...topEntry.agg }
    : null;
  const genreCounts = {};
  for (const b of books) if (b.genre) genreCounts[b.genre] = (genreCounts[b.genre] || 0) + 1;
  const authorCounts = {};
  for (const b of books) if (b.author) authorCounts[b.author] = (authorCounts[b.author] || 0) + 1;
  const badges = earnedBadges(ctx);
  const badgeXp = badges.filter((b) => b.earned).reduce((a, b) => a + (b.xp || 0), 0);
  const missionData = computeMissions(username, { books, logs, notes }, clientToday);
  const totalXp = xp.total + badgeXp + missionData.xp;
  return {
    totals: ctx,
    xp: { ...xp, total: totalXp, badgeXp, missionXp: missionData.xp },
    level: levelInfo(totalXp),
    badges,
    missions: missionData.current,
    missionTotals: { xp: missionData.xp, completed: missionData.completed },
    calendar: byDate,
    byMonth,
    genres: Object.entries(genreCounts).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
    topAuthors: Object.entries(authorCounts).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 5),
    recentLogs: logs.slice(0, 8).map(logOut),
    currentlyReading: books.filter((b) => b.status === 'reading').map(bookOut),
    latestRead,
    topBook,
  };
}

/* ---------------- ISBN / ASIN / title lookup ----------------
 * ISBN codes:        Google Books -> OpenLibrary /isbn
 * ASIN-only codes    (e.g. Kindle B07YBTCMPH, not an ISBN):
 *                    Goodreads (best effort — often bot-blocked)
 *                    -> Amazon product page scrape (title/author/cover/pages)
 *                    -> OpenLibrary title+author enrichment (ISBN/publisher/pages)
 */
async function fetchJson(url) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'BookTracker/1.0' } });
    if (!r.ok) return null;
    return await r.json();
  } catch { return null; }
}
const BROWSER_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
};
async function fetchText(url, timeoutMs = 12000) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), headers: BROWSER_HEADERS, redirect: 'follow' });
    if (!r.ok) return null;
    return await r.text();
  } catch { return null; }
}
const decodeEntities = (s) => String(s || '')
  .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
const stripTags = (s) => decodeEntities(String(s || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
async function lookupGoodreads(code) {
  const html = await fetchText(`https://www.goodreads.com/book/lookup/asin/${encodeURIComponent(code)}`);
  if (!html) return null;
  let title = decodeEntities((html.match(/property="og:title" content="([^"]+)"/) || [])[1] || '');
  title = title.replace(/\s*\|\s*Goodreads\s*$/, '').trim();
  if (!title || /page not found/i.test(title)) return null;
  let author = decodeEntities((html.match(/class="authorName"[^>]*>(?:<[^>]+>)*([^<]+)/) || [])[1] || '').trim();
  if (!author) {
    const by = title.match(/^(.+?)\s+by\s+(.+)$/);
    if (by) { title = by[1].trim(); author = by[2].trim(); }
  }
  if (/page not found/i.test(html.slice(0, 2000))) return null;
  return { title, author, genre: '', language: '', isbn: '', asin: code, publisher: '', publishedYear: 0, pages: 0, coverUrl: (html.match(/property="og:image" content="([^"]+)"/) || [])[1] || '', description: decodeEntities((html.match(/property="og:description" content="([^"]+)"/) || [])[1] || '') };
}
async function lookupAmazon(code) {
  for (const domain of ['www.amazon.co.uk', 'www.amazon.com', 'www.amazon.de', 'www.amazon.com.au', 'www.amazon.ca']) {
    const html = await fetchText(`https://${domain}/dp/${encodeURIComponent(code)}`);
    if (!html) continue;
    const rawTitle = (html.match(/id="productTitle"[^>]*>([^<]+)</) || [])[1] || '';
    const title = decodeEntities(rawTitle).trim();
    if (!title || title.length < 2 || /robot|type the characters/i.test(html.slice(0, 3000))) continue;
    const bylineIdx = html.indexOf('id="bylineInfo"');
    const bylineGt = bylineIdx >= 0 ? html.indexOf('>', bylineIdx) : -1;
    const bylineText = bylineGt >= 0 ? stripTags(html.slice(bylineGt, bylineGt + 1200)) : '';
    const authorMatch = bylineText.match(/^by\s+(.+?)(?:\s*\(Author\)|\s*,|\s*$)/i);
    const author = authorMatch ? authorMatch[1].replace(/\s*\(Author\)\s*$/, '').trim() : '';
    const coverUrl = (html.match(/"large":\s*"(https:[^"]+)"/) || html.match(/data-old-hires="([^"]+)"/) || [])[1] || '';
    const afterLabel = (label, len) => {
      const i = html.search(new RegExp(`>\\s*${label}\\s*<`));
      return i >= 0 ? stripTags(html.slice(i, i + len)) : '';
    };
    const pagesMatch = afterLabel('Print length', 2500).match(/([\d,]+)\s*pages/);
    const yearMatch = afterLabel('Publication date', 600).match(/\b(19|20)\d\d\b/);
    const langText = afterLabel('Language', 300);
    const pubText = afterLabel('Publisher', 900);
    const pubMatch = pubText.match(/^Publisher\s*:?\s*(.+?)(?:Publication date|ISBN|Language|Print length|$)/i);
    return {
      title, author, genre: '',
      language: /^([A-Za-z ]{2,25})/.test(langText) ? langText.match(/^([A-Za-z ]{2,25})/)[1].trim() : '',
      isbn: '', asin: code,
      publisher: pubMatch ? decodeEntities(pubMatch[1]).replace(/;$/, '').trim() : '',
      publishedYear: yearMatch ? parseInt(yearMatch[0], 10) : 0,
      pages: pagesMatch ? parseInt(pagesMatch[1].replace(/,/g, ''), 10) : 0,
      coverUrl: decodeEntities(coverUrl),
      description: decodeEntities((html.match(/property="og:description" content="([^"]+)"/) || [])[1] || ''),
    };
  }
  return null;
}
/* Fill missing ISBN/publisher/pages/genre from OpenLibrary title+author search. Never overwrites ASIN/title. */
async function enrichFromOpenLibrary(book) {
  if (book.isbn && book.pages && book.publisher) return book;
  try {
    const results = await searchByTitle(`${book.title} ${book.author || ''}`.trim());
    const hit = results.find((r) => r.title.toLowerCase() === book.title.toLowerCase()) || results[0];
    if (!hit) return book;
    if (!book.author && hit.author) book.author = hit.author;
    if (!book.isbn && hit.isbn) book.isbn = hit.isbn;
    if (!book.pages && hit.pages) book.pages = hit.pages;
    if (!book.publisher && hit.publisher) book.publisher = hit.publisher;
    if (!book.publishedYear && hit.publishedYear) book.publishedYear = hit.publishedYear;
    if (!book.genre && hit.genre && hit.genre.length < 40 && !hit.genre.includes('=')) book.genre = hit.genre;
    if (!book.coverUrl && hit.coverUrl) book.coverUrl = hit.coverUrl;
  } catch {}
  return book;
}
function normCode(code) { return String(code || '').toUpperCase().replace(/[^A-Z0-9X]/g, ''); }
async function lookupByCode(rawCode) {
  const code = normCode(rawCode);
  if (!code) return { found: false, code, error: 'Kode kosong.' };
  const isIsbn = /^\d{13}$/.test(code) || /^\d{9}[\dX]$/.test(code);
  const queries = [];
  if (isIsbn) queries.push(`isbn:${code}`);
  for (const qstr of queries) {
    const gb = await fetchJson(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(qstr)}`);
    const item = gb?.items?.[0];
    if (item?.volumeInfo) {
      const v = item.volumeInfo;
      const ids = Object.fromEntries((v.industryIdentifiers || []).map((i) => [i.type, i.identifier]));
      return {
        found: true, source: 'google-books', code,
        book: {
          title: v.title || '', author: (v.authors || []).join(', '), genre: (v.categories || [])[0] || '',
          language: v.language || '', isbn: ids.ISBN_13 || ids.ISBN_10 || (isIsbn ? code : ''),
          asin: /^\d{9}[\dX]$|^\d{13}$/.test(code) ? '' : code,
          publisher: v.publisher || '', publishedYear: parseInt((String(v.publishedDate || '').match(/\d{4}/) || [''])[0], 10) || 0,
          pages: v.pageCount || 0, coverUrl: (v.imageLinks?.thumbnail || '').replace('http://', 'https://'),
          description: v.description || '',
        },
      };
    }
  }
  /* ASIN-only codes (e.g. Kindle B07YBTCMPH): Goodreads -> Amazon -> plain Google Books */
  if (!isIsbn) {
    const gr = await lookupGoodreads(code);
    if (gr?.title) return { found: true, source: 'goodreads', code, book: await enrichFromOpenLibrary(gr) };
    const amz = await lookupAmazon(code);
    if (amz?.title) return { found: true, source: 'amazon', code, book: await enrichFromOpenLibrary(amz) };
    const gbPlain = await fetchJson(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(code)}`);
    const item = gbPlain?.items?.[0];
    if (item?.volumeInfo) {
      const v = item.volumeInfo;
      return {
        found: true, source: 'google-books', code,
        book: {
          title: v.title || '', author: (v.authors || []).join(', '), genre: (v.categories || [])[0] || '',
          language: v.language || '', isbn: '', asin: code,
          publisher: v.publisher || '', publishedYear: parseInt((String(v.publishedDate || '').match(/\d{4}/) || [''])[0], 10) || 0,
          pages: v.pageCount || 0, coverUrl: (v.imageLinks?.thumbnail || '').replace('http://', 'https://'),
          description: v.description || '',
        },
      };
    }
  }
  const ol = await fetchJson(`https://openlibrary.org/isbn/${encodeURIComponent(code)}.json`);
  if (ol?.title) {
    let author = '';
    let authorKey = Array.isArray(ol.authors) && ol.authors[0]?.key ? ol.authors[0].key : null;
    if (!authorKey && Array.isArray(ol.works) && ol.works[0]?.key) {
      const work = await fetchJson(`https://openlibrary.org${ol.works[0].key}.json`);
      authorKey = work?.authors?.[0]?.author?.key || null;
    }
    if (authorKey) {
      const a = await fetchJson(`https://openlibrary.org${authorKey}.json`);
      author = a?.name || '';
    }
    return {
      found: true, source: 'openlibrary', code,
      book: {
        title: ol.title, author, genre: (ol.subjects || [])[0] || '', language: '',
        isbn: (ol.isbn_13 || ol.isbn_10 || [])[0] || (isIsbn ? code : ''),
        asin: isIsbn ? '' : code,
        publisher: (ol.publishers || [])[0] || '', publishedYear: parseInt((String(ol.publish_date || '').match(/\d{4}/) || [''])[0], 10) || 0,
        pages: ol.number_of_pages || 0,
        coverUrl: (ol.covers && ol.covers[0]) ? `https://covers.openlibrary.org/b/id/${ol.covers[0]}-L.jpg` : `https://covers.openlibrary.org/b/isbn/${code}-L.jpg`,
        description: typeof ol.description === 'string' ? ol.description : (ol.description?.value || ''),
      },
    };
  }
  return { found: false, code, isIsbn, error: `Tidak ditemukan metadata untuk "${code}". Isi manual — kode tetap disimpan sebagai ${isIsbn ? 'ISBN' : 'ASIN'}.`, book: { isbn: isIsbn ? code : '', asin: isIsbn ? '' : code } };
}
async function searchByTitle(title) {
  const res = await fetchJson(`https://openlibrary.org/search.json?q=${encodeURIComponent(title)}&limit=6&fields=title,author_name,first_publish_year,isbn,cover_i,publisher,subject,number_of_pages_median,language`);
  if (!res?.docs) return [];
  return res.docs.map((d) => ({
    title: d.title || '', author: (d.author_name || []).join(', '),
    isbn: (d.isbn || [])[0] || '', publishedYear: d.first_publish_year || 0,
    pages: d.number_of_pages_median || 0, publisher: (d.publisher || [])[0] || '',
    genre: (d.subject || [])[0] || '', language: (d.language || [])[0] || '',
    coverUrl: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg` : '',
  }));
}

/* ---------------- recap ---------------- */
function computeRecap(username, period, anchorDateStr) {
  const anchor = validDate(anchorDateStr || '') ? new Date(anchorDateStr + 'T00:00:00Z') : new Date();
  let from = null, to = null, label = '';
  if (period === 'month') {
    from = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth(), 1));
    to = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() + 1, 0));
    label = anchor.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  } else if (period === 'year') {
    from = new Date(Date.UTC(anchor.getUTCFullYear(), 0, 1));
    to = new Date(Date.UTC(anchor.getUTCFullYear(), 11, 31));
    label = String(anchor.getUTCFullYear());
  } else {
    label = 'All Time';
  }
  const fromS = from ? from.toISOString().slice(0, 10) : '0000-01-01';
  const toS = to ? to.toISOString().slice(0, 10) : '9999-12-31';
  const logs = q.listLogs.all(username).filter((l) => l.date >= fromS && l.date <= toS);
  const books = q.listBooks.all(username);
  const finishedInPeriod = books.filter((b) => b.status === 'finished' && b.finished_at && b.finished_at >= fromS && b.finished_at <= toS);
  const byBook = new Map();
  const byDate = new Map();
  for (const l of logs) {
    const e = byBook.get(l.book_id) || { title: l.book_title, author: l.book_author, pages: 0, minutes: 0, sessions: 0 };
    e.pages += l.pages; e.minutes += l.minutes; e.sessions += 1; byBook.set(l.book_id, e);
    const d = byDate.get(l.date) || { minutes: 0, pages: 0 };
    d.minutes += l.minutes; d.pages += l.pages; byDate.set(l.date, d);
  }
  let bestDay = null;
  for (const [date, v] of byDate) if (!bestDay || v.minutes > bestDay.minutes) bestDay = { date, ...v };
  const minutes = logs.reduce((a, l) => a + l.minutes, 0);
  const pages = logs.reduce((a, l) => a + l.pages, 0);
  const stats = computeStats(username);
  return {
    period, label, from: fromS === '0000-01-01' ? null : fromS, to: toS === '9999-12-31' ? null : toS,
    username,
    totals: {
      minutes, pages, sessions: logs.length,
      activeDays: byDate.size,
      booksFinished: finishedInPeriod.length,
      finishedTitles: finishedInPeriod.map((b) => b.title),
      avgMinutesPerActiveDay: byDate.size ? Math.round(minutes / byDate.size) : 0,
      bestDay,
    },
    topBooks: [...byBook.values()].sort((a, b) => (b.pages - a.pages) || (b.minutes - a.minutes)).slice(0, 5),
    level: stats.level,
    badgesEarned: stats.badges.filter((b) => b.earned).length,
    streak: stats.totals.streaks,
    genres: stats.genres.slice(0, 4),
    generatedAt: nowISO(),
  };
}

/* ---------------- reading wrapped (year in review story) ---------------- */
function computeWrapped(username, rawYear, clientToday = '') {
  const today = validDate(clientToday || '') ? clientToday : todayStr();
  const year = Math.min(2100, Math.max(1900, intOr(rawYear, Number(today.slice(0, 4)))));
  const fromS = `${year}-01-01`;
  const toS = `${year}-12-31`;
  const logs = q.listLogs.all(username).filter((l) => l.date >= fromS && l.date <= toS);
  const allBooks = q.listBooks.all(username);
  const booksById = new Map(allBooks.map((b) => [b.id, b]));
  const allNotes = q.allNotes.all(username);
  const notes = allNotes.filter((n) => n.created_at.slice(0, 10) >= fromS && n.created_at.slice(0, 10) <= toS);
  const finished = allBooks.filter((b) => b.status === 'finished' && b.finished_at && b.finished_at >= fromS && b.finished_at <= toS);
  const byBook = new Map();
  const byDate = new Map();
  const byMonth = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, pages: 0, minutes: 0, sessions: 0 }));
  for (const l of logs) {
    const e = byBook.get(l.book_id) || { title: l.book_title, author: l.book_author, pages: 0, minutes: 0, sessions: 0 };
    e.pages += l.pages; e.minutes += l.minutes; e.sessions += 1;
    byBook.set(l.book_id, e);
    const d = byDate.get(l.date) || { minutes: 0, pages: 0, sessions: 0 };
    d.minutes += l.minutes; d.pages += l.pages; d.sessions += 1;
    byDate.set(l.date, d);
    const mo = byMonth[Number(l.date.slice(5, 7)) - 1];
    mo.pages += l.pages; mo.minutes += l.minutes; mo.sessions += 1;
  }
  const datesAsc = [...byDate.keys()].sort();
  const streaks = dateStreaks(datesAsc);
  let bestDay = null;
  for (const [date, v] of byDate) if (!bestDay || v.pages > bestDay.pages || (v.pages === bestDay.pages && v.minutes > bestDay.minutes)) bestDay = { date, ...v };
  const minutes = logs.reduce((a, l) => a + l.minutes, 0);
  const pages = logs.reduce((a, l) => a + l.pages, 0);
  const level = computeStats(username, toS <= today ? toS : today).level;
  const genreCounts = {};
  for (const b of finished) if (b.genre) genreCounts[b.genre] = (genreCounts[b.genre] || 0) + 1;
  const authorCounts = {};
  for (const b of finished) if (b.author) authorCounts[b.author] = (authorCounts[b.author] || 0) + 1;
  return {
    year, username, from: fromS, to: toS, generatedAt: nowISO(),
    totals: {
      pages, minutes, sessions: logs.length, notes: notes.length,
      activeDays: datesAsc.length, booksFinished: finished.length,
      booksAdded: allBooks.filter((b) => b.created_at.slice(0, 10) >= fromS && b.created_at.slice(0, 10) <= toS).length,
      avgPagesPerActiveDay: datesAsc.length ? Math.round(pages / datesAsc.length) : 0,
      xp: minutes + pages * 2 + finished.length * 50 + notes.length * 5,
      bestDay,
      firstDay: datesAsc[0] || null,
      lastDay: datesAsc[datesAsc.length - 1] || null,
    },
    streaks,
    level,
    finishedTitles: finished.map((b) => b.title),
    topBooks: [...byBook.values()].sort((a, b) => (b.pages - a.pages) || (b.minutes - a.minutes)).slice(0, 5),
    genres: Object.entries(genreCounts).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 5),
    topAuthors: Object.entries(authorCounts).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 5),
    byMonth,
  };
}

/* ---------------- static files ---------------- */
function serveFile(res, urlPath) {
  const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const abs = path.normalize(path.join(PUBLIC_DIR, rel));
  const blocked = !abs.startsWith(PUBLIC_DIR) || rel.includes('..');
  const fallback = path.join(PUBLIC_DIR, 'index.html');
  const target = (!blocked && fs.existsSync(abs) && fs.statSync(abs).isFile()) ? abs : fallback;
  fs.readFile(target, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Not Found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(target)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}

/* ---------------- server ---------------- */
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const p = url.pathname;
  try {
    if (p === '/api/health' && req.method === 'GET') {
      return sendJson(res, 200, { ok: true, app: 'book-tracker', version: '1.0.0', storage: 'sqlite', dbPath: path.join(DATA_DIR, 'books.db'), uptimeSec: Math.round((Date.now() - startedAt) / 1000) });
    }
    /* auth */
    if (p === '/api/auth/register' && req.method === 'POST') {
      if (registerRateLimited(req)) return sendJson(res, 429, { error: 'Terlalu banyak percobaan. Coba lagi nanti.' });
      const body = await readBody(req).catch(() => ({}));
      const username = normalizeUser(body.username);
      const password = String(body.password || '');
      if (!validUsername(username)) return sendJson(res, 400, { error: 'Username 3–32 karakter: huruf/angka/titik/strip/underscore.' });
      if (password.length < 8) return sendJson(res, 400, { error: 'Password minimal 8 karakter.' });
      if (q.getUser.get(username)) return sendJson(res, 409, { error: 'Username sudah terdaftar.' });
      const salt = newSalt();
      q.createUser.run(username, hashPassword(password, salt), salt, nowISO());
      setSessionCookie(res, username);
      return sendJson(res, 200, { ok: true, username });
    }
    if (p === '/api/auth/login' && req.method === 'POST') {
      if (loginRateLimited(req)) return sendJson(res, 429, { error: 'Terlalu banyak percobaan gagal. Coba lagi dalam beberapa menit.' });
      const body = await readBody(req).catch(() => ({}));
      const username = normalizeUser(body.username);
      const user = q.getUser.get(username);
      if (!user || !verifyPassword(body.password || '', user.salt, user.pass_hash)) {
        recordLoginFailure(req);
        return sendJson(res, 401, { error: 'Username atau password salah.' });
      }
      loginFailures.delete(req.socket.remoteAddress || 'unknown');
      setSessionCookie(res, username);
      return sendJson(res, 200, { ok: true, username });
    }
    if (p === '/api/auth/logout' && req.method === 'POST') {
      const t = sessionToken(req);
      if (t) q.deleteSession.run(sha256(t));
      res.setHeader('Set-Cookie', 'bt_session=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0');
      return sendJson(res, 200, { ok: true });
    }
    if (p === '/api/auth/me' && req.method === 'GET') {
      const username = authedUser(req);
      if (!username) return sendJson(res, 401, { error: 'unauthorized' });
      return sendJson(res, 200, { username });
    }
    if (p === '/api/auth/change-password' && req.method === 'POST') {
      const username = authedUser(req);
      if (!username) return sendJson(res, 401, { error: 'unauthorized' });
      const body = await readBody(req).catch(() => ({}));
      const user = q.getUser.get(username);
      if (!user || !verifyPassword(body.currentPassword || '', user.salt, user.pass_hash)) return sendJson(res, 401, { error: 'Password saat ini salah.' });
      const np = String(body.newPassword || '');
      if (np.length < 8) return sendJson(res, 400, { error: 'Password baru minimal 8 karakter.' });
      const salt = newSalt();
      q.setPassword.run(hashPassword(np, salt), salt, username);
      setSessionCookie(res, username);
      return sendJson(res, 200, { ok: true, username });
    }

    /* everything below requires auth */
    if (p.startsWith('/api/')) {
      const username = authedUser(req);
      if (!username) return sendJson(res, 401, { error: 'unauthorized' });

      if (p === '/api/books/lookup' && req.method === 'POST') {
        const body = await readBody(req).catch(() => ({}));
        const result = await lookupByCode(body.code);
        return sendJson(res, 200, result);
      }
      if (p === '/api/books/search' && req.method === 'GET') {
        const titleQ = url.searchParams.get('q') || '';
        if (titleQ.trim().length < 2) return sendJson(res, 400, { error: 'Query minimal 2 karakter.' });
        return sendJson(res, 200, { results: await searchByTitle(titleQ.trim()) });
      }
      if (p === '/api/stats' && req.method === 'GET') return sendJson(res, 200, computeStats(username, url.searchParams.get('today') || ''));
      if (p === '/api/recap' && req.method === 'GET') {
        const period = ['month', 'year', 'all'].includes(url.searchParams.get('period')) ? url.searchParams.get('period') : 'month';
        return sendJson(res, 200, computeRecap(username, period, url.searchParams.get('date') || ''));
      }
      if (p === '/api/wrapped' && req.method === 'GET') {
        return sendJson(res, 200, computeWrapped(username, url.searchParams.get('year') || '', url.searchParams.get('today') || ''));
      }
      if (p === '/api/logs' && req.method === 'GET') {
        return sendJson(res, 200, { logs: q.listLogs.all(username).map(logOut) });
      }
      const logDel = p.match(/^\/api\/logs\/(\d+)$/);
      if (logDel && req.method === 'DELETE') {
        const delId = logDel[1];
        const del = db.prepare('SELECT * FROM logs WHERE id = ? AND username = ?').get(delId, username);
        if (!del) return sendJson(res, 404, { error: 'Sesi tidak ditemukan.' });
        db.prepare('DELETE FROM logs WHERE id = ? AND username = ?').run(delId, username);
        // Recompute the book's progress from the remaining logs so the
        // book no longer counts pages from the deleted session.
        if (del.book_id) {
          const sumRow = db.prepare('SELECT COALESCE(SUM(pages), 0) AS s FROM logs WHERE book_id = ?').get(del.book_id);
          const book = q.getBook.get(del.book_id, username);
          if (book) {
            let currentPage = Math.min(Number(sumRow ? sumRow.s : 0) || 0, book.pages > 0 ? book.pages : Infinity);
            let status = book.status;
            let finishedAt = book.finished_at;
            if (book.pages > 0 && currentPage >= book.pages) {
              if (status !== 'finished') { status = 'finished'; finishedAt = book.finished_at || todayStr(); }
            } else if (status === 'finished') {
              status = 'reading';
              finishedAt = null;
            }
            db.prepare('UPDATE books SET current_page = ?, status = ?, finished_at = ?, updated_at = ? WHERE id = ?')
              .run(currentPage, status, finishedAt, nowISO(), del.book_id);
          }
        }
        return sendJson(res, 200, { ok: true });
      }
      if (p === '/api/notes' && req.method === 'POST') {
        const body = await readBody(req).catch(() => ({}));
        const bookId = intOr(body.bookId, 0);
        const book = q.getBook.get(bookId, username);
        if (!book) return sendJson(res, 404, { error: 'Buku tidak ditemukan.' });
        const bodyText = str(body.body, 5000);
        if (!bodyText) return sendJson(res, 400, { error: 'Isi catatan wajib diisi.' });
        const info = db.prepare('INSERT INTO notes (username, book_id, page, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
          .run(username, bookId, body.page ? Math.max(0, intOr(body.page, 0)) : null, bodyText, nowISO(), nowISO());
        return sendJson(res, 200, { ok: true, id: Number(info.lastInsertRowid) });
      }
      const noteMatch = p.match(/^\/api\/notes\/(\d+)$/);
      if (noteMatch && req.method === 'PUT') {
        const body = await readBody(req).catch(() => ({}));
        const bodyText = str(body.body, 5000);
        if (!bodyText) return sendJson(res, 400, { error: 'Isi catatan wajib diisi.' });
        db.prepare('UPDATE notes SET body = ?, page = ?, updated_at = ? WHERE id = ? AND username = ?')
          .run(bodyText, body.page ? Math.max(0, intOr(body.page, 0)) : null, nowISO(), noteMatch[1], username);
        return sendJson(res, 200, { ok: true });
      }
      if (noteMatch && req.method === 'DELETE') {
        db.prepare('DELETE FROM notes WHERE id = ? AND username = ?').run(noteMatch[1], username);
        return sendJson(res, 200, { ok: true });
      }

      if (p === '/api/books' && req.method === 'GET') {
        const status = url.searchParams.get('status') || '';
        const query = (url.searchParams.get('q') || '').toLowerCase();
        let books = q.listBooks.all(username);
        if (STATUSES.includes(status)) books = books.filter((b) => b.status === status);
        if (query) books = books.filter((b) => [b.title, b.author, b.isbn, b.asin].join(' ').toLowerCase().includes(query));
        return sendJson(res, 200, { books: books.map(bookOut) });
      }
      if (p === '/api/books' && req.method === 'POST') {
        const body = await readBody(req).catch(() => null);
        if (!body) return sendJson(res, 400, { error: 'Body JSON tidak valid.' });
        const { error, fields } = normalizeBook(body);
        if (error) return sendJson(res, 400, { error });
        // auto fill ASIN/ISBN from lookup passthrough fields the client may send combined
        const id = saveBook(username, fields);
        return sendJson(res, 200, { ok: true, book: bookOut(q.getBook.get(id, username)) });
      }
      const bookMatch = p.match(/^\/api\/books\/(\d+)(\/logs)?$/);
      if (bookMatch) {
        const id = Number(bookMatch[1]);
        const book = q.getBook.get(id, username);
        if (!book) return sendJson(res, 404, { error: 'Buku tidak ditemukan.' });
        if (bookMatch[2] === '/logs' && req.method === 'POST') {
          const body = await readBody(req).catch(() => null);
          if (!body) return sendJson(res, 400, { error: 'Body JSON tidak valid.' });
          const date = str(body.date, 10) || todayStr();
          if (!validDate(date)) return sendJson(res, 400, { error: 'Tanggal tidak valid (YYYY-MM-DD).' });
          const minutes = Math.max(0, intOr(body.minutes, 0));
          const pages = Math.max(0, intOr(body.pages, 0));
          if (minutes === 0 && pages === 0) return sendJson(res, 400, { error: 'Isi menit atau halaman yang dibaca.' });
          // Never let a log push progress past the book's total pages
          // (read progress counts only remaining pages).
          const remaining = book.pages > 0 ? Math.max(0, book.pages - book.current_page) : pages;
          const clampedPages = Math.min(pages, remaining);
          const info = db.prepare('INSERT INTO logs (username, book_id, date, minutes, pages, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
            .run(username, id, date, minutes, clampedPages, str(body.note, 1000), nowISO());
          // advance reading progress + auto-finish
          let newPage = book.current_page + clampedPages;
          let status = book.status;
          let finishedAt = book.finished_at;
          if (book.pages > 0 && newPage >= book.pages) { newPage = book.pages; if (status === 'reading' || status === 'want') { status = 'finished'; finishedAt = date; } }
          if (status === 'want' && clampedPages > 0) status = 'reading';
          db.prepare('UPDATE books SET current_page = ?, status = ?, started_at = COALESCE(started_at, ?), finished_at = ?, updated_at = ? WHERE id = ?')
            .run(newPage, status, date, finishedAt, nowISO(), id);
          const stats = computeStats(username);
          return sendJson(res, 200, { ok: true, id: Number(info.lastInsertRowid), level: stats.level, xp: stats.xp, book: bookOut(q.getBook.get(id, username)) });
        }
        if (req.method === 'GET' && !bookMatch[2]) {
          return sendJson(res, 200, {
            book: bookOut(book),
            logs: q.getBookLogs.all(id, username).map(logOut),
            notes: q.getBookNotes.all(id, username).map(noteOut),
          });
        }
        if (req.method === 'PUT' && !bookMatch[2]) {
          const body = await readBody(req).catch(() => null);
          if (!body) return sendJson(res, 400, { error: 'Body JSON tidak valid.' });
          const { error, fields } = normalizeBook(body, book);
          if (error) return sendJson(res, 400, { error });
          saveBook(username, fields, id);
          return sendJson(res, 200, { ok: true, book: bookOut(q.getBook.get(id, username)) });
        }
        if (req.method === 'DELETE' && !bookMatch[2]) {
          db.prepare('DELETE FROM logs WHERE book_id = ? AND username = ?').run(id, username);
          db.prepare('DELETE FROM notes WHERE book_id = ? AND username = ?').run(id, username);
          db.prepare('DELETE FROM books WHERE id = ? AND username = ?').run(id, username);
          return sendJson(res, 200, { ok: true });
        }
        return sendJson(res, 405, { error: 'method tidak diizinkan' });
      }
      return sendJson(res, 404, { error: 'endpoint tidak ditemukan' });
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end('Method Not Allowed'); }
    return serveFile(res, p);
  } catch (e) {
    console.error('[book-tracker] error:', e);
    return sendJson(res, 500, { error: 'internal error' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`BookTracker jalan di http://${HOST}:${PORT}`);
  console.log(`Storage: ${path.join(DATA_DIR, 'books.db')} (sqlite)`);
  console.log(`Static : ${PUBLIC_DIR}`);
});
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => server.close(() => process.exit(0)));
