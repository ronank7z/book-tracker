# 📚 BookTracker

Personal reading tracker with gamification: library, ISBN/ASIN lookup,
read log & calendar, a session timer, notes per book, XP levels & badges,
and a shareable reading-recap card. Sign up for a free account (open
registration) — every member gets their own shelf. **SQLite** storage
(`node:sqlite`, no npm dependencies at all).

## Features

- **Accounts** — register ("New member") / log in, HttpOnly session cookie,
  scrypt password hashing, rate-limited auth. Data isolated per user.
- **Library** — books with status (want / reading / finished / dropped),
  star rating, progress (`current_page / pages`), cover images.
- **ISBN / ASIN lookup** — server looks up Google Books, falls back to
  OpenLibrary (`POST /api/books/lookup`). Also search by title/author.
  Kindle ASINs (not ISBNs, e.g. `B07YBTCMPH` → *The Perfect Son*) resolve
  via Goodreads, then the Amazon product page, enriched from OpenLibrary;
  the ASIN is always kept on the saved book.
- **Manual metadata editing** — every field of every book is editable in the
  book form (title, author, ISBN, ASIN, publisher, year, pages, genre,
  language, cover URL, description, status, rating).
- **Reading habit** tracked: days read, current/longest streak, avg pages per active day.
- **Read log & calendar** — log sessions (date, minutes, pages, note).
  Month calendar heatmap (click a day to see/add its sessions), 🏁 marks
  finish days. Logging pages advances progress and auto-finishes a book.
- **Session timer** — floating stopwatch (optional goal 15/25/50/90 min),
  survives page refresh (`localStorage`). *Finish & log* drops the elapsed
  minutes straight into the read log.
- **Notes** — per-book notes with optional page number, editable/deletable.
- **Dashboard** — Latest Read and Top Book hero cards first, then level,
  stats, and compact missions/badges panels (full detail in the Progress tab).
- **Levels, badges & missions** — XP: 1/min read · 2/page · +50 per finished
  book · +5 per note, plus one-time **badge XP** (10–400 by difficulty) and
  **mission XP**: deterministic daily (10–50 XP), weekly (30–150 XP) and
  monthly (200–400 XP) missions at easy/normal/hard difficulty, with live
  progress bars. Completing a mission or earning a badge awards its XP
  automatically. Levels Novice Reader → Legend of the Library, 20 badges.
- **Reading Wrapped** — 7-slide year-in-review story (pages, books finished, reading habit/streak, top book, genres & authors, monthly pages chart), with year switcher, keyboard arrows and a shareable Wrapped PNG card (`GET /api/wrapped?year=YYYY`).
- **Shareable recap card** — pick month / year / all-time, get a 1080×1350
  PNG card (canvas-generated) with your stats, top books and level.
  Download it or use the native share sheet.

## Run locally

Needs Node ≥ 22.5 (built-in `node:sqlite`). Zero `npm install` needed:

```bash
node server.mjs        # http://127.0.0.1:8788  (data/books.db)
```

Env: `PORT` (8788), `HOST` (127.0.0.1), `DATA_DIR` (`./data`).

## Stack

- **Frontend:** Vue 3 + Vite + Tailwind CSS 3, shadcn-vue
  (`src/components/ui/`: Button, Card, Badge, Input, Label, Select, Tabs,
  Dialog, Textarea, Progress), lucide-vue-next.
- **Backend:** `server.mjs` — zero npm dependencies at runtime; serves the
  built `dist/` (Vite build) plus the JSON APIs.
- **Database:** **SQLite** via `node:sqlite` (Node ≥ 22.5), file
  `data/books.db`, tabel `users`, `sessions`, `books`, `logs`, `notes`.

## Run locally (frontend)

```bash
npm install
npm run dev        # Vite dev server http://localhost:5173 (API ter-proxy ke :8788)
node server.mjs    # backend di http://127.0.0.1:8788
```

Env: `PORT` (8788), `HOST` (127.0.0.1), `DATA_DIR` (`./data`).
Build: `npm run build` → `dist/` (server serves `dist/` when present).

## Docker — pull & host on your server

The image `ghcr.io/ronank7z/book-tracker:latest` is built and published to
GHCR by GitHub Actions on every push to `main`. On the server:

```bash
docker compose pull && docker compose up -d
# open http://<server>:8788
```

`docker-compose.yml` uses `pull_policy: always`, so re-running those two
commands after a new push updates the app. The SQLite database lives in
the `book-tracker-data` volume — it is **not** in the image and survives
updates (never `docker compose down -v` unless you want a fresh start).

Build locally instead: `docker compose up -d --build` (or `docker build -t book-tracker .`).

## API overview

| Endpoint | Description |
|---|---|
| `POST /api/auth/register` · `login` · `logout`, `GET /api/auth/me`, `POST /api/auth/change-password` | accounts & sessions |
| `GET/POST /api/books`, `GET/PUT/DELETE /api/books/:id` | library CRUD (manual metadata edit = PUT) |
| `POST /api/books/lookup` `{code}` | ISBN/ASIN → Google Books / OpenLibrary metadata |
| `GET /api/books/search?q=` | title/author search (OpenLibrary) |
| `POST /api/books/:id/logs`, `GET /api/logs`, `DELETE /api/logs/:id` | reading sessions |
| `POST /api/notes`, `PUT/DELETE /api/notes/:id` | per-book notes |
| `GET /api/stats` | totals, XP/level, badges, calendar, streaks |
| `GET /api/recap?period=month\|year\|all&date=YYYY-MM-DD` | aggregates for the recap card |
| `GET /api/health` | health check |

## Notes

- Behind a public domain, put it behind HTTPS (reverse proxy) so the
  session cookie travels safely; registration is open, so anyone with the
  URL can create an account.
- Lookup uses free public APIs (Google Books, OpenLibrary) — no API keys.
