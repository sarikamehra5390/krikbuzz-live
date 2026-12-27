# Testing

## Automated checks

Backend unit and fanout tests use Node's built-in runner:

```sh
cd backend
npm test
```

Frontend checks:

```sh
cd frontend
npm run lint
npm run build
```

The suite covers innings math including wides/no-balls/byes, factual innings recap calculations, simulator lease election, mocked two-instance Redis fanout/reconnect/duplicate suppression, mocked shared rate-limit counters, push subscription ownership, match-scoped wicket notifications and expired endpoint cleanup, prediction rules, auth role gates, deterministic Ask Match, and WebSocket replay/backpressure.

## Database/API integration

`backend/scripts/ws-load-test.js` writes deliveries through the ADMIN simulation route. Do not run it against production. Use disposable `krikbuzz-staging` only, with an ADMIN token scoped to that staging environment. From `backend` in PowerShell:

```powershell
$env:ALLOW_DATABASE_LOAD_TEST = "1"
$env:LOAD_TEST_BASE_URL = "https://<staging-api-host>"
$env:LOAD_TEST_ADMIN_TOKEN = "<staging-admin-jwt>"
$env:LOAD_TEST_MATCH_ID = "demo"
node scripts/ws-load-test.js
```

The script opens 50 clients, checks each client's persisted sequence set, counts missing/duplicate/out-of-order events, reports average/max trigger-to-delivery latency, fails above 1,000 ms, and checks exact ordered replay after a disconnect. It has not been run because staging API connectivity and a scoped token were unavailable.

## Migration review and staging procedure

The initial AI usage migration is expected to be applied already. New migrations add innings status and the simulator lease, a summary budget counter, and new push subscription/delivery tables. These changes preserve existing user, ball, prediction and chat rows. Prisma validates the schema locally. The task brief reports successful production migration deployment; this audit confirmed the live API database probe but did not query migration history or run migration commands. Follow the PowerShell staging procedure in `DOCUMENTATION.md` only when needed, after confirming the staging branch. Never use `db push` or reset.

Existing `backend/test-adjacent-scoring.js` and `backend/test-commentary.js` are manual scripts that query the configured database and demo match; they are excluded from `npm test` because they are not isolated and the former creates temporary records. `backend/test-moderation.js` calls a live provider. Run these only in a suitable development/staging environment with the necessary credentials.

## Results from this workspace

- `npm test`: 39 passed, 0 failed.
- Prisma Client generation: succeeded for the updated schema.
- Frontend ESLint: passed.
- Frontend Vite production build: passed.
- Backend changed-file syntax checks: passed.
- Browser UI review: stopped when the physical Escape key was pressed; desktop/mobile layout, accessibility, console output, and authenticated flows were not verified in this audit.
- Local `GET http://localhost:5000/api/health`: connection refused. API contracts, route/database integration, provider behavior, 50-client latency and reconnect integration remain unverified locally.
- Live read-only checks: Render `/api/health` returned 200; `/api/db-check` returned connected; Vercel root, manifest, worker and icon returned 200; CORS preflight for the exact Vercel origin returned 204 with that origin allowed. The deployed JS bundle contained the production API origin and no localhost API origin.
- Three additive migrations validate locally. The task brief reports production migration deployment; migration history was not independently queried. Real provider-backed push, authenticated browser permission/subscription flow and 50-client latency remain unverified by this audit.
- Redis adapter and push delivery libraries are installed; Redis Pub/Sub, shared counter, reconnect and push delivery behaviors passed mocked unit tests.

## Remaining test gaps

Signup/login database behavior, prediction route/transaction behavior, persistent AI budget concurrency, real network replay, two-server Redis delivery, live shared chat throttling, VAPID provider delivery, browser permission/subscription flows, and the 50-client benchmark require staging infrastructure. No claim is made that these passed.
