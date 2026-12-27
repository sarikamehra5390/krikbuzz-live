# Krikbuzz Live

> **Match authenticity:** the always-live India vs Australia demo is simulated. Its random generated score is not a real-world fixture. Real-world live scores from an external cricket provider are not currently supported.

Krikbuzz Live is a real-time cricket match centre built with React, Vite, Express, PostgreSQL, Prisma, WebSockets, Redis Pub/Sub and Groq. Fans can follow a live score, predict overs, chat with moderation, and ask questions against stored match facts.

## Live deployment

- Frontend: [krikbuzz-live-seven-psi.vercel.app](https://krikbuzz-live-seven-psi.vercel.app)
- API: [krikbuzz-live-api-vawa.onrender.com](https://krikbuzz-live-api-vawa.onrender.com)
- Health: [GET /api/health](https://krikbuzz-live-api-vawa.onrender.com/api/health)

The latest audit made read-only requests to the live frontend, API health, database probe and CORS preflight. They returned HTTP 200, 200, 200 and 204 respectively; the frontend's shipped bundle contained the Render API origin and no localhost API origin. No browser sign-in, mutation, load test or production deployment was performed during that audit.

## Architecture

```mermaid
flowchart LR
  Browser[React + Vite] -->|HTTPS and JWT| API[Express API]
  Browser <-->|WSS live feed| WS[Per-instance WebSocket fanout]
  API --> DB[(PostgreSQL and Prisma)]
  Simulator[Demo simulator] -->|persist first| DB
  Simulator --> WS
  WS <--> Redis[(Optional Redis Pub/Sub)]
  API --> Redis
  API --> AI[Groq and OpenAI moderation]
  Simulator --> AI
  API --> Push[Web Push with VAPID]
```

PostgreSQL is the source of truth. The simulator uses a PostgreSQL lease and transaction advisory lock. Each saved ball gets a unique, increasing match sequence before broadcast. Redis carries events between backend instances; each instance fans them out to its local sockets and ignores its own publisher echo. Clients reconnect from their last sequence and replay from PostgreSQL. Redis is transport, not persistence.

## Features

- Signup, login, session restore, logout, JWT middleware, FAN/ADMIN roles and an existing-account admin bootstrap command.
- Live demo match with legal-delivery scoring, historical sequence replay, commentary, wicket and extra handling, over predictions, leaderboard, moderated fan chat and Ask the Match.
- 20-over / 10-wicket demo innings, alternating demo batting sides, persisted summaries and three deterministic factual highlights per completed innings.
- Optional Redis cross-instance fanout and shared chat rate limits. Without `REDIS_URL`, the app uses standalone in-memory WebSocket rooms and rate limits.
- VAPID wicket notifications with per-user/device subscriptions, optional match targeting and duplicate delivery protection.
- Production service worker, install manifest, IndexedDB scorecard snapshot and browser speech input for Ask the Match.

## Local setup

Use Node 18 or later. Install backend and frontend packages independently:

```powershell
cd backend
npm install
npx prisma generate
npm test
npm run dev
```

In another terminal:

```powershell
cd frontend
npm install
npm run dev
```

Copy the names in `backend/.env.example` and `frontend/.env.example` into local environment files. Do not copy production values into Git. Use a development database for local writes. Apply additive migrations only to the intended database branch after checking the target; migration instructions and expected status are in [DOCUMENTATION.md](DOCUMENTATION.md).

Optional setup:

- **Redis:** set `REDIS_URL` to the same Redis/Upstash endpoint on each backend instance. Use TLS (`rediss://`) for hosted Redis.
- **Push:** from `backend`, run `npx web-push generate-vapid-keys`; set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` in backend secrets. The private key must never be sent to the frontend.
- **AI:** set `GROQ_API_KEY` for commentary, Ask and summaries; set `OPENAI_API_KEY` for moderation. `SUMMARY_GROQ_MODEL` selects the summary model; the example uses `qwen/qwen3.8-27b`.

## Environment variable names

Backend: `PORT`, `CLIENT_URL`, `DATABASE_URL`, `JWT_SECRET`, `GROQ_API_KEY`, `GROQ_MODEL`, `SUMMARY_GROQ_MODEL`, `OPENAI_API_KEY`, `REDIS_URL`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `COMMENTARY_DAILY_AI_BUDGET`, `ASK_MATCH_DAILY_AI_BUDGET`, `MODERATION_DAILY_AI_BUDGET`, `SUMMARY_DAILY_AI_BUDGET`, plus optional guarded reset/load-test variables documented in [DOCUMENTATION.md](DOCUMENTATION.md).

Frontend: `VITE_API_URL`. It is public configuration, not a secret. In production, the deployed bundle was verified to point at the Render API and not localhost. HTTPS API origins derive WSS automatically.

## API and realtime contract

Core routes:

| Method | Route | Access |
|---|---|---|
| POST | `/api/auth/signup` | Public; new accounts are always FAN |
| POST | `/api/auth/login` | Public |
| GET | `/api/auth/me` | Bearer token |
| POST | `/api/auth/logout` | Bearer token; client clears its token |
| GET | `/api/matches` | Public |
| GET | `/api/matches/:id/balls?since=SEQ` | Public, sequence ordered |
| GET | `/api/matches/:id/summaries` | Public |
| POST | `/api/matches/:id/predictions` | Bearer token |
| GET | `/api/matches/:id/leaderboard` | Public |
| GET/POST | `/api/matches/:id/chat` | Bearer token |
| POST | `/api/matches/:id/ask` | Bearer token |
| POST | `/api/matches/:id/simulate` | ADMIN only |
| GET | `/api/push/config` | Public VAPID public key only |
| GET/POST | `/api/push/subscriptions` | Bearer token |
| DELETE | `/api/push/subscriptions/:id` | Owning account only |

WebSocket URL: `ws://HOST/ws?matchId=demo&since=SEQ` locally; production uses `wss://`. Ball events are JSON and preserve `type: "ball"` plus increasing integer `seq`. Commentary and chat use separate event types. The server subscribes before replay, buffers during replay, sends persisted balls in order, deduplicates by sequence, then transitions to live delivery.

Prediction body is `{ "innings": 2, "over": 15, "bucket": "6-10" }`. Allowed buckets are `0-5`, `6-10`, and `11+`. The API serializes the lock check and insert with simulator ball creation. Each fan can predict once per innings/over; exact earns 10 points, adjacent 3, otherwise 0. Scores are written once after six legal deliveries.

Chat is authenticated and limited to five messages per user per ten seconds. Moderation runs before an approved message is saved or broadcast; moderation failures reject with 503 and flagged content returns 422. Redis shares limiter counters when configured; on Redis store failure, requests pass through so chat stays available.

## AI grounding and innings summaries

Score, wickets, legal balls, overs, run rate, top scorers and latest delivery are calculated from PostgreSQL and answered deterministically. Unsupported numeric/player statistics and unrelated questions are refused before sending to the model. Unsupported in-scope questions receive only verified context and strict instructions; provider output is not a substitute for stored facts. Commentary is generated asynchronously after the ball is persisted and broadcast. Fallback commentary is marked `FAILED`. Completed innings summaries are claimed through `PENDING`/`PROCESSING`; the three highlights are calculated directly from persisted deliveries. A deterministic summary is stored with `FAILED` when AI generation fails.

## Redis, push and PWA

Redis Pub/Sub shares ball, commentary and chat events across instances. PostgreSQL replay repairs missed ball events after a Redis outage; Pub/Sub does not durably queue chat/commentary. The Postgres simulator lease prevents competing drivers. A local mocked test covers two-instance fanout, origin echo suppression, reconnect, rate counters and lease election. Real Redis remains an infrastructure check.

Push permission is requested after a user selects **Enable wicket alerts**. The backend stores subscriptions by user and endpoint, optionally scopes them to a match, and records a unique `(ballId, subscriptionId)` delivery. Expired 404/410 endpoints are removed. VAPID private keys remain server-side.

The service worker caches the application shell and production assets, handles push events and notification clicks, and uses IndexedDB to retain the latest public scorecard and 12 deliveries. Offline content is labelled with its saved timestamp and is not presented as live. Browser speech input fills the Ask question field for review; sending still requires user action.

## Verification

From `backend`, run `npm test` (39 passed in the latest local run), `npx prisma validate`, and `node --check` for changed JavaScript. From `frontend`, run `npm run lint` and `npm run build` (both passed in the latest local run). See [TESTING.md](TESTING.md) for exact evidence and gaps.

The user-provided deployment evidence reports successful production migrations/deploy, live ball flow, a Redis two-instance event, Qwen summary persistence with three highlights, chat moderation/rate limiting, a received wicket push, installed/offline PWA and activated voice input. This audit independently confirmed only public health/database probes, Vercel asset availability, API origin, and the production-origin CORS preflight. It did not repeat account/device flows.

## Security and known limits

- Signup never accepts role assignment; authorization is checked in middleware. Passwords use bcrypt. JWT expiry is one day. Logout clears the browser token but cannot revoke a copied stateless JWT before expiry.
- `.env` and `.env.*` are ignored except `.env.example`; tracked files contain only examples. The repository/history secret-pattern scan found credential-shaped placeholders in vendored Prisma setup guides, not production credentials. Local environment files were not read.
- No production data was changed and no deploy/push was triggered during this audit. Do not run staging reset or load scripts against production.
- The 50-client load benchmark was not run; production Render Free was not stress-tested. There is no 100k-client claim. Render Free cold starts, per-process socket resources, fanout CPU, database connection pool and network egress are limits to measure.

## Final evaluation checklist

| Requirement | Implementation evidence |
|---|---|
| M1 Auth/roles | `backend/src/controllers/auth.controller.js`, `backend/src/middleware/auth.middleware.js`, `backend/scripts/bootstrap-admin.js`; auth middleware tests |
| M2 Feed/innings | `backend/src/services/simulator/simulator.service.js`, Prisma `Ball`/`SimulatorLease`, innings migrations; cricket and lease tests |
| M3 Realtime | `backend/src/services/websocket/fanout.js`, `websocket.service.js`, Redis adapter and load scripts; fanout/Redis tests; 50-client run outstanding |
| M4 Predictions | prediction controller/service/rules and unique migration; rules tests; database race integration outstanding |
| M5 Chat | chat controller, moderation service, Redis-backed limiter; moderation and shared-store tests |
| M6 AI | commentary, Ask Match, usage and innings-summary services; deterministic/mock tests |
| M7 Product | `frontend/src/App.jsx`, `App.css`, auth pages and API services; lint/build pass |
| G1 Redis | `backend/src/services/redis/`, `rate-limit-redis`; mocked fanout/reconnect/counter tests |
| G2 Summary | `backend/src/services/ai/innings-summary.service.js`; factual recap test and summary migration |
| B1 Push | push service/controller/routes, VAPID env names, service-worker push handlers; mocked lifecycle/delivery tests |
| B2 PWA/offline | `frontend/public/manifest.webmanifest`, `sw.js`, `offline.html`, IndexedDB service; build and user-reported offline evidence |
| B3 Voice | Ask Match speech controls in `frontend/src/App.jsx`; user-reported activation, API-send browser test outstanding |

## Scale discussion

For 100,000 connected fans, the first pressure points are socket memory/file descriptors, per-instance JSON serialization and fanout CPU, then slow-client buffers and egress. Scale horizontally behind a TLS/WSS load balancer, set connection limits and autoscaling from socket/event-loop metrics, keep Redis for transient fanout and shared limits, and retain Postgres sequence replay as the durable recovery path. Add bounded worker queues for commentary/summaries, tune the Postgres pool, partition high-volume ball/history data only after measuring, and use regional edge/CDN delivery for static assets. Redis throughput and cross-region latency become their own bottlenecks; measure publish-to-receive latency, Redis ops, queue depth, pool saturation, reconnect rates, buffer drops and provider quotas before adding shards or regional fanout. None of these scale targets are claimed as tested.
