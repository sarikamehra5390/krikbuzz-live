# Operations and deployment preparation

## Environment

Copy `backend/.env.example` to `backend/.env` and fill values locally. Copy `frontend/.env.example` to `frontend/.env.local` and set the public API origin. The frontend file must contain no secrets.

| Variable | Used by | Purpose |
|---|---|---|
| `PORT` | Backend | HTTP/WebSocket listen port |
| `CLIENT_URL` | Backend | Exact browser origin allowed by CORS |
| `DATABASE_URL` | Backend/Prisma | PostgreSQL connection string |
| `JWT_SECRET` | Backend | JWT signing and verification secret |
| `OPENAI_API_KEY` | Backend only | Chat moderation |
| `GROQ_API_KEY` | Backend only | Commentary and unsupported Ask Match requests |
| `GROQ_MODEL` | Backend only | Hosted Groq model selection |
| `SUMMARY_GROQ_MODEL` | Backend only | Model used for completed innings summaries; the example selects Qwen 3.8 27B |
| `COMMENTARY_DAILY_AI_BUDGET` | Backend | Maximum commentary provider calls per UTC day (one call can cover up to three balls) |
| `ASK_MATCH_DAILY_AI_BUDGET` | Backend | Maximum Ask Match provider calls per UTC day |
| `MODERATION_DAILY_AI_BUDGET` | Backend | Maximum moderation provider calls per UTC day |
| `SUMMARY_DAILY_AI_BUDGET` | Backend | Maximum innings summary provider calls per UTC day |
| `REDIS_URL` | Backend only | Optional shared Redis Pub/Sub and chat rate-limit store; unset selects standalone in-memory mode |
| `VAPID_PUBLIC_KEY` | Backend and public API response | Public Web Push application server key |
| `VAPID_PRIVATE_KEY` | Backend only | Private Web Push signing key; never expose to the frontend |
| `VAPID_SUBJECT` | Backend only | VAPID contact URI, usually `mailto:ops@example.com` |
| `VITE_API_URL` | Frontend | Public HTTP API origin; WSS origin is derived |

## Deployment preparation

- Host the Vite production build on static hosting with `VITE_API_URL` set to the HTTPS API origin.
- Host Express on a service that supports persistent WebSocket upgrades. Set `CLIENT_URL` to the exact frontend origin and provide HTTPS/WSS at the edge.
- Use managed PostgreSQL, deploy the additive Prisma migration before app rollout, and keep automated backups.
- Put `DATABASE_URL`, `JWT_SECRET`, `OPENAI_API_KEY` and `GROQ_API_KEY` in the backend secret manager only.
- Generate VAPID keys with `npx web-push generate-vapid-keys`; store the private key and subject only in backend secrets. Push requires HTTPS (localhost is allowed for development), browser permission and service-worker support.
- Configure health probes against `GET /api/health`; this route is process health and does not verify DB readiness. `/api/db-check` is available for an explicit DB probe.
- The demo simulator uses a PostgreSQL lease and transaction advisory lock to elect one active driver across backend instances. Apply all pending additive migrations before rollout.
- Set the same `REDIS_URL` for all backend instances to enable cross-instance WebSocket events and shared chat limits. Without Redis, use one backend instance. Redis outage falls back to local fanout and the rate limiter passes requests through; Postgres remains the source of truth.
- Stateless JWT logout clears only the client copy; use short expiry and a revocation/session store if immediate invalidation is required.
- Hosted AI services need valid provider keys and available quota. Budgets are persisted by UTC day in PostgreSQL; provider availability is not guaranteed.

## Current known limitations

- No Redis adapter/shared Redis rate limiter.
- Redis-backed multi-instance runtime and push provider delivery have mocked unit tests only; real Redis/VAPID delivery is not verified in this workspace.
- Apply `20261225124500_innings_lifecycle`, `20261225130000_summary_ai_budget`, and `20261225140000_push_subscriptions` on staging before rollout. The previous AI usage migration is expected to be already applied.
- No production deployment has been performed or tested.

## Admin bootstrap

Promote an existing, verified account from the backend directory with `npm run bootstrap:admin -- user@example.com --confirm`. The command refuses to create accounts and prints only the target email and result. Treat this command as privileged access and run it only with the intended database configured.

`backend/scripts/reset-demo-staging.js` is destructive by design and is not part of normal setup. It requires a Neon host, `DEMO_RESET_BRANCH=krikbuzz-staging`, and the interactive phrase `RESET DEMO STAGING`. Verify the Neon branch in its dashboard before invoking it; never set this guard for production.

## Offline and voice features

The frontend registers a service worker in production builds, caches the app shell and built assets, and stores the latest public scorecard and 12 deliveries in IndexedDB. Ask Match voice input uses browser Web Speech recognition when available; it fills the question field for review and requires the user to submit it.

## Staging migration procedure

Confirm in the database provider dashboard that the connection configured for this command targets the `krikbuzz-staging` branch. Keep the connection string in the local backend environment or secret manager; do not paste it into chat or switch it to production. From PowerShell:

```powershell
Set-Location "$HOME\Desktop\krikbuzz-live\backend"
npx prisma migrate status
if ($LASTEXITCODE -ne 0) { throw "Migration status failed; stop here." }
npx prisma migrate deploy
if ($LASTEXITCODE -ne 0) { throw "Staging migration deployment failed." }
npx prisma migrate status
```

Expected: the already-applied AI usage migration remains recorded, and the innings lifecycle, summary-budget and push-subscription migrations are reported applied. Do not run `prisma db push`, `migrate reset`, or these commands unless the configured database was confirmed as staging.
# Match authenticity and future provider boundary

The current `demo` match is a simulation. Startup creates or updates the match with preconfigured India and Australia labels, the simulator generates random delivery outcomes every three seconds, and generated deliveries are persisted in PostgreSQL before WebSocket broadcast. Its scores do not describe a real-world fixture. No external cricket data provider is connected, so real-world live scores are not currently supported.

The frontend calls this match **DEMO SIMULATION** in the onboarding preview and scoreboard. Network connection state describes the WebSocket only; it does not mean the cricket data is real. Any non-demo `LIVE` row is shown as data-source unverified because the current schema has no provider/source marker.

`backend/src/services/providers/cricket-provider.js` defines the provider boundary without connecting a vendor or writing provider data. It covers provider adapter methods, provider-to-local match mapping, team/player mapping, canonical delivery normalization, stable provider event dedupe keys, provider timestamps, and retry with optional cancellation. Provider event IDs and timestamps are not persisted today; a real integration must add durable mapping/idempotency storage through a reviewed additive migration before ingesting provider deliveries.

Delivery writers must use `withMatchDeliveryWriteLock(matchId, operation)` in `backend/src/services/match-write-lock.js`. The simulator uses this PostgreSQL transaction advisory lock. A future provider writer must use the same lock and durable dedupe record in the same transaction; it must never write directly around this boundary. This serializes source writes per match and prevents concurrent simulator/provider delivery inserts. Provider failure recovery should retry transient network failures with bounded backoff and resume from the last durable provider event key.
