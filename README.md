# SprintSlot

**Tell it your tasks and your free hours; it builds the schedule and tells you what will be late.**

SprintSlot is a deadline-aware task scheduler. You enter tasks (duration, deadline, priority, dependencies) and your free hours per weekday. It builds an optimized plan, flags tasks that will miss their deadline and by how many hours, shows everything on a week timeline, and explains in plain sentences why each task sits where it does. Moving the weight sliders re-plans live.

There is no LLM or AI API anywhere. Every explanation comes from deterministic string templates.

**Live demo:** [https://sprintslot.vercel.app/schedule] click "Try the live demo" to get a private guest account with sample data.

![SprintSlot schedule view](docs/screenshot.png)
_Replace `docs/screenshot.png` with a GIF of your deployed demo._

---

## Architecture

```mermaid
flowchart LR
  user([Browser]) --> spa["React + MUI SPA<br/>Vercel"]
  spa -- "HTTPS · DRF token auth" --> api["Django 5.2 + DRF<br/>Cloud Run (or Render)"]
  api --> pg[("Neon Postgres")]
  api --> redis[("Upstash Redis<br/>plan cache")]
```

| Layer | What it uses |
|---|---|
| Scheduler | `backend/core/scheduler.py`: pure Python standard library (`heapq`, `dataclasses`, `datetime`), no Django imports |
| API | Django 5.2 LTS, Django REST Framework, token auth, django-cors-headers, WhiteNoise, gunicorn |
| Data | Postgres in production via `DATABASE_URL`, SQLite locally when it's unset |
| Cache | Redis via `REDIS_URL` (django-redis, `IGNORE_EXCEPTIONS=True`), LocMemCache when it's unset |
| Frontend | Vite + React + TypeScript, MUI + MUI X DataGrid (MIT), React Router, TanStack Query, dayjs, plain `fetch` |

## How the scheduler works

`plan(tasks, settings, blocked_dates, weights, now) -> PlanResult` is a pure function. `now` is always passed in, never read from the clock, so tests are deterministic. Times are naive local datetimes in the user's timezone; the API layer attaches the timezone. Time is counted in **15-minute slots of working time**, over a **90-day horizon**.

**Working time.** Each date's window is `[day_start, day_start + weekly_hours[weekday])`. Blocked dates have 0 hours. Planning starts at `now` rounded up to the next 15 minutes; if that is inside today's window, the rest of the window is usable, otherwise planning starts at the next window. Done tasks are ignored and count as satisfied dependencies.

### Step 1: Topological sort
Kahn's algorithm over the open tasks. A cycle raises `CycleError` with the ids of one actual cycle, found by walking predecessors among the stuck nodes. The API runs the same check on every dependency write and answers `400 {"dependencies": ["This would create a cycle: A → B → A"], "cycle": ["A", "B"]}`.

### Step 2: CPM slack (in working hours from the plan start)
- Forward pass: `ES(t) = max EF(pred)` (0 if none), `EF = ES + duration`.
- Backward pass: `LF(t) = min(cap(deadline), min LS(succ))`, where `cap(D)` = working hours available from the plan start to the end of date D's window. No deadline and no successors means `LF = +∞`. `LS = LF − duration`.
- `slack = LS − ES` (can be negative).

**The key idea:** LF propagates backwards, so a low-priority task that blocks an urgent one *inherits* the urgency through its tight slack, and gets scheduled before unrelated work of higher priority.

CPM assumes unlimited parallelism, so slack is optimistic. Step 4 schedules one task at a time and reveals the real lateness.

### Step 3: Priority score (0–100)
- urgency `u = 1 − clamp(calendar_days_until_deadline / 14, 0, 1)`: 0 without a deadline, 1 when overdue
- importance `i = (priority − 1) / 4`
- tightness `s = 1 − clamp(slack / 40, 0, 1)`: 0 for infinite slack, 1 for negative slack
- `W = w_u + w_i + w_s`; `W = 0` is rejected with HTTP 400
- `points = 100 × w × value / W`, `max_points = 100 × w / W`, `score = Σ points` (1 decimal)

### Step 4: Greedy list scheduling
One person, one task at a time, no task switching mid-task. The ready set is a heap of tasks whose predecessors are all scheduled. Pop the highest score; break ties by earlier deadline, then shorter duration, then id. Place the task at the cursor, splitting it across windows into blocks (`date, start, end`) if needed. The cursor only moves forward, which also guarantees predecessors have finished. A task that doesn't fit in the horizon is `unscheduled` (the cursor stays put), and so are its dependents.

### Step 5: Risk
`at_risk` = the task finishes after the end of its deadline date's window, or it is unscheduled. `lateness_hours` = working hours past the deadline.

### Step 6: Explanation
Three template lines per task: the score breakdown, exactly one "why now" line, and a deadline line.

### Worked example: the diamond
8 h/day from 09:00, weights 5/3/2, now = Mon 09:00. A → B, A → C, B → D, C → D, where D is due **today**, plus an unrelated chore E with a higher priority than A.

| Task | h | prio | ES | LS | slack | urgency | importance | tightness | **score** | placed |
|---|---|---|---|---|---|---|---|---|---|---|
| A Design schema | 2 | 2 | 0 | 2 | 2 | 0.0 | 7.5 | 19.0 | **26.5** | Mon 09–11 |
| B Build API | 3 | 3 | 2 | 4 | 2 | 0.0 | 15.0 | 19.0 | **34.0** | Mon 11–14 |
| C Build UI | 2 | 3 | 2 | 5 | 3 | 0.0 | 15.0 | 18.5 | **33.5** | Mon 14–16 |
| D Ship (due Mon) | 1 | 4 | 5 | 7 | 2 | 50.0 | 22.5 | 19.0 | **91.5** | Mon 16–17 |
| E Unrelated chore | 2 | 4 | 0 | ∞ | ∞ | 0.0 | 22.5 | 0.0 | **22.5** | Tue 09–11 |

`cap(Mon) = 8`, so `LF(D) = 8, LS(D) = 7 → LF(B) = LF(C) = 7 → LS(B) = 4, LS(C) = 5 → LF(A) = min(4, 5) = 4, LS(A) = 2`. A has priority 2 and no deadline, yet its 2 h of slack earns 19/20 tightness points, so it beats the priority-4 chore (26.5 vs 22.5). D finishes exactly at 17:00 with 0.0 h to spare. The engine's own explanation lines for this plan:

```
A  Starts Mon 2 Dec, 09:00 · Score 26.5 = urgency 0.0/50 + importance 7.5/30 + tightness 19.0/20
   Highest score among 2 ready tasks
C  Was ready earlier but ranked below 'B: Build API' (34.0)
D  Waited for 'C: Build UI' to finish
   Deadline Mon 2 Dec, 0.0 h to spare
E  Was ready earlier but ranked below 'A: Design schema' (26.5) and 'B: Build API' (34.0)
```

### Complexity and honest limits
- **O((V + E) log V):** Kahn and CPM are O(V + E), and each task is pushed and popped from the heap once. Placement walks each working window at most once, except a task that doesn't fit, which scans the remaining windows (at most 90). 500 tasks with 1,000 edges plan in about **6 ms** (the test asserts < 1 s).
- **Greedy is a heuristic, not optimal.** Single-machine scheduling to minimise total lateness is NP-hard. The list scheduler commits to the best-scoring ready task and never backtracks, so a different order can sometimes be later overall but better for one deadline.
- **CPM slack is optimistic.** It assumes unlimited parallelism. Real lateness comes from step 4.
- `shortcut:` deadlines past the 90-day horizon use the horizon's total capacity as `cap(D)`, which understates their slack (more conservative, never less).

## Performance

- **Constant queries.** The schedule view loads open tasks with `select_related("project")` and `prefetch_related("dependencies")`. A cache miss costs 5 queries (token, settings, open tasks, their dependencies, blocked dates) and a hit costs 2. `test_schedule_query_count_is_constant` asserts exactly 5 for both 5 and 100 tasks with `django_assert_num_queries`.
- **Plan cache.** The key is `sched:{user_id}:{data_version}:{sha1(sorted weights)[:12]}:{now_slot}` with a 15-minute TTL. `now_slot = ceil(epoch / 900)` matches the engine's "round now up to 15 minutes", so every request in the same slot would compute the identical plan. Responses carry `meta: {cache: "hit"|"miss", ms, count, weights, now}`, which the UI shows as a chip.
- **Invalidation without `delete_pattern`.** `data_ver:{user_id}` is a per-user counter in the cache, bumped by `post_save`/`post_delete` on Task, Project, Settings and BlockedDate, by `m2m_changed` on `Task.dependencies`, and explicitly after bulk operations (the demo seed). Old plan keys can no longer be reached and expire on their own, so this works on LocMemCache too. Tests cover hit after miss, and a miss after editing a task, a dependency, a setting, a blocked date or a project.
- **Redis is optional at runtime.** With `IGNORE_EXCEPTIONS=True` and 2 s socket timeouts, a Redis outage turns into cache misses, not errors (verified by stopping the Redis container under `docker compose`).
- **Benchmark.** `test_500_tasks_with_1000_edges_plan_under_one_second`.

## API

All endpoints are under `/api/`. Token auth (`Authorization: Token <key>`); every query is filtered to `request.user`.

| Method | Path | Notes |
|---|---|---|
| POST | `/auth/guest/` | `{timezone}` → `{token}`. Creates `guest_<random>`, seeds demo data. 10/hour per IP. |
| GET | `/health/` | `{"status": "ok"}`, no auth |
| CRUD | `/projects/` | Deleting a project that still has tasks → 400 |
| CRUD | `/tasks/` | `?project=`, `?status=`, `?search=`; 50 per page (`?page_size=` up to 500); `dependencies` is a list of ids |
| GET, PUT, PATCH | `/settings/` | timezone, day_start, weekly_hours[7], three weights |
| CRUD | `/blocked-dates/` | unique per user and date |
| GET | `/schedule/?urgency=&importance=&slack=` | Weights optional (default: saved), ints 0–10. PlanResult + `meta` |
| GET | `/schedule/today/` | Today's blocks with title, project, status, at_risk |

Validation errors use DRF's standard 400 shape (`{"field": ["message"]}`), and the frontend shows them under each field.

## Local setup

### With Docker (Postgres 16 + Redis 7 + API)
```bash
docker compose up --build        # API on http://localhost:8000
cd frontend && npm install && npm run dev    # http://localhost:5173
```

### With a venv and npm (SQLite + LocMemCache)
```bash
cd backend
python3.12 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
DEBUG=true python manage.py migrate
DEBUG=true python manage.py runserver          # http://localhost:8000
pytest                                         # 42 tests

cd ../frontend
cp .env.example .env.local                     # VITE_API_URL=http://localhost:8000
npm install && npm run dev                     # http://localhost:5173
npm run lint && npm run typecheck && npm run build
```

Management commands:
```bash
python manage.py seed_demo --username demo     # creates/resets "demo", prints its API token
python manage.py cleanup_guests --hours 24     # deletes guest users (and their data) older than 24 h
```

## Deploy

Everything is configured from environment variables; see `backend/.env.example`.

1. **Neon (Postgres).** Create a project and database, then copy the connection string. It must end with `?sslmode=require`, e.g. `postgresql://user:pass@ep-xxx.eu-central-1.aws.neon.tech/sprintslot?sslmode=require`.
2. **Upstash (Redis).** Create a Redis database and copy the TLS URL: `rediss://default:<password>@<host>.upstash.io:6379`.
3. **API on Cloud Run** (from the repo root; migrations run on container start):
   ```bash
   gcloud run deploy sprintslot-api --source backend --region europe-west1 --allow-unauthenticated \
     --set-env-vars "DEBUG=false,SECRET_KEY=$(python3 -c 'import secrets;print(secrets.token_urlsafe(50))'),ALLOWED_HOSTS=.run.app,NUM_PROXIES=1,DATABASE_URL=<neon-url>,REDIS_URL=<upstash-url>,CORS_ALLOWED_ORIGINS=https://<your-app>.vercel.app,CSRF_TRUSTED_ORIGINS=https://<your-app>.vercel.app"
   ```
   If a value needs a comma (several origins), switch the delimiter: `--set-env-vars "^@^CORS_ALLOWED_ORIGINS=https://a.app,https://b.app@DEBUG=false@..."`.

   **Or Render (no credit card):** New → Blueprint → pick this repo. `render.yaml` builds `backend/Dockerfile` on the free plan and generates `SECRET_KEY`. Fill in `DATABASE_URL`, `REDIS_URL`, `CORS_ALLOWED_ORIGINS` and `CSRF_TRUSTED_ORIGINS` when prompted.
4. **Frontend on Vercel.** Import the repo, set **Root Directory** to `frontend` (the Vite preset is detected), and add `VITE_API_URL=https://sprintslot-api-xxxx.a.run.app` (no trailing slash). `vercel.json` rewrites every path to `index.html`. On Netlify, `public/_redirects` does the same.
5. **CORS/CSRF.** Set `CORS_ALLOWED_ORIGINS` and `CSRF_TRUSTED_ORIGINS` on the API to the exact Vercel URL, then redeploy (`gcloud run services update sprintslot-api --update-env-vars ...`).
6. **Optional daily cleanup** of guest accounts with Cloud Run Jobs and Cloud Scheduler:
   ```bash
   gcloud run jobs deploy sprintslot-cleanup --source backend --region europe-west1 \
     --command python --args manage.py,cleanup_guests,--hours,24 \
     --set-env-vars "SECRET_KEY=<same>,DATABASE_URL=<neon-url>"
   gcloud scheduler jobs create http sprintslot-cleanup-daily --location europe-west1 --schedule "0 3 * * *" \
     --uri "https://run.googleapis.com/v2/projects/<project-id>/locations/europe-west1/jobs/sprintslot-cleanup:run" \
     --http-method POST --oauth-service-account-email <project-number>-compute@developer.gserviceaccount.com
   ```
   Any machine with `DATABASE_URL` and `SECRET_KEY` set can also run `python manage.py cleanup_guests --hours 24` from cron.

### `manage.py check --deploy`
With `DEBUG=false` and a dummy `SECRET_KEY`, the only remaining warning is **security.W021** (`SECURE_HSTS_PRELOAD` not set). That is deliberate: preloading is a permanent, browser-wide commitment for a domain you own, and the API lives on a shared `*.run.app` / `*.onrender.com` host. HSTS itself is on for 30 days.

## Defaults and decisions

- **One `day_start` for all days.** The data model has a single `day_start` (as specified), so the demo's weekend hours also start at 18:00: Mon–Fri 18:00–21:00, Sat 18:00–24:00, Sun 18:00–20:00, instead of Sat from 10:00 and Sun from 16:00. `day_start` must be a multiple of 15 minutes.
- **Demo data.** 20 tasks in 3 projects (2 done), a diamond (set up repo → pages / case studies → deploy), deadlines +1 to +21 days from sign-up, one blocked date 5 days out. Exactly two tasks are at risk on any sign-up day and time: a 10 h revision task due tomorrow (no two consecutive days hold more than 9 h) and the task that depends on it. A test checks all 7 weekdays.
- **Guests.** Users are named `guest_<12 hex>` with unusable passwords; the token is the only credential. The browser timezone is sent on sign-up and validated against the IANA database.
- **Frontend tooling.** The current Vite template ships **oxlint** instead of ESLint, so `npm run lint` is `oxlint --deny-warnings src vite.config.ts`. `npm run typecheck` is `tsc --noEmit -p tsconfig.app.json`, because the root `tsconfig.json` only holds project references. Icons come from `@mui/icons-material`; Inter loads from Google Fonts (no extra package).
- **Light/dark mode** uses MUI's built-in `colorSchemes` + `useColorScheme`, which persists the choice in localStorage. Project colors have a light variant (white text) and a dark variant (dark text).
- **Timezones in the UI.** The API returns ISO datetimes in the user's settings timezone; the UI reads wall-clock times straight from those strings, so the browser's own timezone never shifts a block.
- **Dependency picker.** It hides the task itself and everything downstream of it. The server still validates cycles.
- **Bundle size.** Vite warns that the single chunk is over 500 kB (about 355 kB gzipped, mostly MUI X DataGrid). Lazy-load the Tasks page if first-load time matters.

## Known limits

- **LocMemCache is per process.** Without `REDIS_URL`, each of the 2 gunicorn workers has its own cache, and a write only bumps the version in the worker that handled it, so the other worker can serve a stale plan for up to 15 minutes. Use Redis in production (the compose file and the deploy guide do).
- **During a Redis outage** writes can't bump the version. When Redis comes back, a plan cached before the outage can be served until its slot ends (≤ 15 minutes).
- **Migrations run at container start.** With many instances starting at once they race harmlessly (Postgres DDL is transactional), but a separate release step is cleaner at scale.

## Repository layout

```
backend/   config/ (settings from env), core/ (models, scheduler.py, serializers, views, urls, signals, demo.py,
           management/commands/, tests/), Dockerfile, requirements.txt, pytest.ini, .env.example
frontend/  src/ (api/, pages/, components/, theme.ts, format.ts), vercel.json, public/_redirects, .env.example
docker-compose.yml · render.yaml · .github/workflows/ci.yml
```
