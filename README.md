# Krikbuzz Live — Real-Time Cricket Match Centre with AI

Krikbuzz Live is a mobile-first, real-time cricket match centre with delivery fan-out, WebSocket reconnection replay, over-prediction leaderboards, moderated fan chat, AI-assisted commentary, and scorecard-grounded Q&A.

Preparing for a demo or interview? Start with the plain-language [walkthrough guide](WALKTHROUGH.md).

---

## 1. Quick Start (Local Single Command)

**Prerequisites:** Node.js `>= 22.0.0` (tested on Node v24.14.0). Zero external database required by default — uses Node's built-in ACID SQLite (`node:sqlite`, WAL mode) and works out-of-the-box with zero external API keys (with optional live LLM upgrade via `.env`).

```bash
# 1. Install dependencies (already installed if cloned from workspace)
npm install
npm --prefix client install

# 2. Build backend + React PWA client
npm run build

# 3. Start production server (serves API, /ws, and built PWA on http://localhost:3000)
npm start

# OR run in development mode with hot-reload (API on :3000, Vite dev UI on :5173)
npm run dev
```

### Demo Accounts
- **Fan (Demo):** `fan@krikbuzz.live` / `Fan@1234` (or sign up; public signups are always fans).
- **Admin:** configured by `ADMIN_EMAIL` and `ADMIN_PASSWORD`. Development defaults are for local use only; choose a private password for production.

### Multi-Instance Horizontal Cluster (G1: Postgres + Redis Pub/Sub + 2 Hubs + Nginx)
```bash
docker compose up --build
# Cluster exposed on http://localhost:8080 (WS requests load-balanced across hub-1 and hub-2 via Redis Pub/Sub)
```

---

## 2. Implemented Features

### Core Mandatory Requirements (M1–M7)
- **M1 Auth & Roles:** `scrypt` salted password hashing (`crypto.timingSafeEqual`), signed JWT Bearer tokens, server-enforced `fan` and `admin` roles. Public `/api/auth/signup` always assigns `fan`.
- **M2 Live Feed & Scorecard:** Every delivery gets a monotonically increasing integer `seq` (`UNIQUE(match_id, seq)`). Cricket rules engine accurately computes legal balls vs wides/no-balls/byes/leg-byes, strike rotation, overs (`0.1`..`1.0`), CRR, target, RRR, and fall of wickets. Built-in ball simulator drives `demo` continuously every `2.5s` (`<= 3s`) and loops across match cycles without resetting `seq` backwards.
- **M3 Realtime WebSocket & Reconnect Replay:** Native WebSocket server at `/ws?matchId=<id>&since=<seq>` fans out ball events. Reconnecting clients send `?since=<seq>` and get missed balls in ascending `seq` order before live frames via a `REPLAYING -> drain liveQueue -> LIVE` state machine. Public end-to-end latency still needs independent measurement.
- **M4 Over Predictions & Leaderboard:** Fans predict the next over's run bucket (`0-5`, `6-10`, `11+`). Enforces DB uniqueness `(user_id, match_id, cycle, innings, over_num)`, locks as soon as the 1st ball of that over is bowled (`HTTP 409`), scores on over completion (`+10` exact, `+3` adjacent, `0` distant), and broadcasts live leaderboard updates.
- **M5 Fan Chat:** Realtime match-scoped chat with a sliding-window rate limit (`5 messages / 10 seconds` -> `HTTP 429`) and dual-layer cricket-aware AI moderation blocking abuse (`HTTP 422`) while allowing harmless cricket idioms (`"killer yorker!"`, `"smash him for six!"`).
- **M6 Grounded AI Commentary & "Ask the Match":**
  - **M6(a):** Non-blocking two-phase ball commentary — instant play-by-play fans out first, while LLM commentary runs asynchronously from delivery data and pushes a `commentary` upgrade over WS. Model output is checked but can still contain factual mistakes.
- **M6(b):** "Ask the Match" renders answers deterministically from stored deliveries. For otherwise unrecognized questions, an optional LLM selects a supported intent; its free-form output is never displayed. Unknown topics are refused.
- **M7 Product Quality:** Mobile-first broadcast UI, responsive 3-column desktop / tabbed mobile layout, loading skeletons, offline/error banners, keyboard focus rings, and `aria-live` score announcements.

### Good-to-Have & Bonus Features
- **G1 Multi-Instance Redis Pub/Sub:** `RedisEventBus` (`ioredis`) supports fan-out across instances. The automated two-instance test uses an in-memory broker; a real Redis/Postgres deployment still needs end-to-end verification. Chat rate limits are per instance.
- **G2 AI Innings Summary:** Automatically produces and broadcasts 3 highlights when an innings finishes; model output is checked but may still contain errors.
- **Bonus 1 — Wicket Notifications:** The open application can display browser notifications when it receives a wicket (plus optional synthesized Web Audio cues). This is not background Web Push: it does not subscribe a closed app to a push service.
- **Bonus 2 — Offline PWA Scorecard:** `manifest.webmanifest`, `sw.js`, and `localStorage` scorecard caching keep the full batting/bowling scorecard readable offline, plus a **"Drop Network"** toggle in the header to demonstrate offline caching and live catch-up!
- **Bonus 3 — Voice "Ask the Match":** Web Speech API microphone input + optional `speechSynthesis` voice readout.
- **Extra Cricket Analytics:** SVG Manhattan runs-per-over bar chart, live Win Probability bar, and crowd prediction sentiment percentages.

---

## 3. API & WebSocket Contract

| Endpoint | Method | Auth | Notes |
| --- | --- | --- | --- |
| `/api/health` | `GET` | Public | `{ "status": "ok", ... }` |
| `/api/auth/signup` | `POST` | Public | `{ email, password, name }` -> `201 { token, user }` |
| `/api/auth/login` | `POST` | Public | `{ email, password }` -> `200 { token, user }` |
| `/api/matches` | `GET` | Public | `{ matches: [...] }` with live derived scorecards |
| `/api/matches/:id/balls?since=<seq>` | `GET` | Public | `{ balls: [...] }` strictly after `seq` ascending |
| `/ws?matchId=<id>&since=<seq>` | `WS` | Public | Replays missed balls then streams `{ type: "ball", seq, ... }` |
| `/api/matches/:id/predictions` | `POST` | Bearer | `{ innings, over, bucket }` (`0-5`, `6-10`, `11+`) |
| `/api/matches/:id/leaderboard` | `GET` | Public | `{ leaderboard: [...] }` |
| `/api/matches/:id/chat` | `POST` | Bearer | `{ text }` — 5/10s rate limit (`429`), AI mod (`422`) |
| `/api/matches/:id/ask` | `POST` | Public | `{ question }` -> `{ answer, grounded, refused }` |
| `/api/matches/:id/simulate` | `POST` | Admin | Triggers next ball / over / innings / reset (`403` for fans) |

---

## 4. Walkthrough Engineering Notes

### How a reconnecting fan gets missed balls without gaps or duplicates
When a client opens `/ws?matchId=demo&since=42`:
1. The server immediately registers the socket in the match room in `REPLAYING` state so any concurrent live events are buffered into a per-connection `liveQueue` instead of bypassing replay.
2. The server queries the persistent store (`WHERE match_id = ? AND seq > 42 ORDER BY seq ASC`) and streams each missed ball while advancing `session.lastSentSeq`.
3. It sorts and drains `session.liveQueue`, discarding any `seq <= session.lastSentSeq` (eliminating overlap between the DB snapshot and concurrent broadcasts) and sending newer queued balls in order.
4. Atomically within the single-threaded JS event loop, `session.state` switches to `LIVE` and a `snapshot` frame syncs scorecard/leaderboard/chat.

### How we limit invented match statistics
Scores and player figures are computed from persisted balls. Known questions are answered by deterministic templates. For other questions the model may choose from a fixed set of supported intents; the answer itself is always rendered from the scorecard and unsupported topics are refused. Intent classification and score calculation can still be wrong and should be tested. Commentary and innings-summary model output has a numeric whitelist, which does not prove that every statement is factually correct.

### What breaks first at 100,000 concurrent fans (and how to scale)
1. **Single-process WebSocket memory & event-loop saturation:** 100k TLS/WS connections on one Node process (~200–400 MB+ socket buffers and epoll/serialization overhead) hits file-descriptor limits (`ulimit -n`), GC pauses, and single-core JSON fan-out bottlenecks. **Fix:** Horizontally scale stateless WS gateway pods (e.g., 10–20 pods behind L4/L7 LB) subscribed to Redis Pub/Sub or NATS JetStream, or partition match rooms across edge WebSocket shards.
2. **Database read storms on reconnect thunders ("thundering herd"):** When a mobile tower drops and 20,000 fans reconnect at once with `?since=seq`, querying Postgres 20,000 times for `balls` + `leaderboard` + `chat` overwhelms DB connections. **Fix:** Cache the recent tail of `balls` (e.g., last 200 balls in an in-memory ring buffer / Redis Sorted Set `ZRANGEBYSCORE` by `seq`) and pre-compute leaderboard/scorecard snapshots in Redis on write rather than per-reconnect SQL queries.
3. **Write contention on `balls` & `predictions` during boundary moments:** Thousands of fans submitting predictions right before an over locks hits Postgres row locks and connection pool limits. **Fix:** Queue predictions through a fast Redis/Kafka ingestion gate or partitioned PgBouncer pool, and use Redis Lua atomic check-and-set for over lock/deduplication before async DB flush.

## 5. Deploy on Render

`render.yaml` describes a single Node web service with a persistent disk for SQLite. It uses a paid instance/disk; review Render's current prices before creating it. Render's free web service sleeps after inactivity and has an ephemeral filesystem, so it cannot guarantee an always-running match or persistent SQLite data. One instance serves the React app, API and WebSocket. Set `JWT_SECRET` (at least 32 random characters), `ADMIN_PASSWORD` (at least 12 characters), and a valid `GEMINI_API_KEY` in the Render dashboard. Additional providers can be configured using the variables in `.env.example`. The seeded admin password is applied only on first database creation; changing the environment variable later does not reset an existing account.

Connect a public GitHub repository to a new Render Blueprint, review its plan and disk, enter the environment values, deploy, and open the resulting HTTPS URL in an incognito window. Check `/api/health`, signup, chat, predictions, Q&A, reconnect replay, and WebSockets. Run `npm run test:live -- https://YOUR_DEPLOYED_HOST` and verify a restart preserves database content. The live test measures the spread between arrivals on the test machine, not absolute delivery latency; also measure the server-to-client path with synchronized clocks. This repository does not itself establish a public deployment.

For a temporary free preview, `render-preview.yaml` provisions a free web service and a free Render Postgres database. The web service sleeps after 15 minutes without inbound traffic, and the database expires after 30 days. Consequently the preview is not an always-live submission deployment. Add a runtime LLM key separately through Render's environment settings; without one, the preview uses deterministic fallback responses.

For a two-instance setup use Postgres and Redis with exactly one simulator; real Redis/Postgres integration, global rate limiting, and reconnect-load testing are required before claiming production scaling.

## 6. AI usage and feature status

This project was developed with AI assistance for implementation, UI, documentation, and tests. The owner should review the code and replace this note with an accurate account of their own tool usage before submission. Runtime AI uses a configured Gemini, Groq, OpenRouter, or OpenAI-compatible key for commentary, question intent classification, moderation, and optional innings summaries. Without a key the app uses deterministic fallbacks; this does not meet a requirement for a working LLM. External cricket fixtures are optional and subject to provider coverage and quota; they are not a substitute for the simulated `demo` match.
