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

The suite covers innings math including wides/no-balls/byes, prediction buckets and points, auth middleware token/role gates, deterministic Ask Match and tied scorers, replay race ordering, duplicate prevention, closed-client cleanup, and slow-client disconnect.

## Database/API integration

`backend/scripts/ws-load-test.js` writes deliveries through the ADMIN simulation route. Do not run it against production. Use disposable staging, set `ALLOW_DATABASE_LOAD_TEST=1`, `LOAD_TEST_ADMIN_TOKEN`, and optionally `LOAD_TEST_BASE_URL`/`LOAD_TEST_MATCH_ID`. It measures 50-client delivery latency and reconnect replay. It has not been run because the backend was unavailable at `localhost:5000` during this work.

Existing `backend/test-adjacent-scoring.js` and `backend/test-commentary.js` are manual scripts that query the configured database and demo match; they are excluded from `npm test` because they are not isolated and the former creates temporary records. `backend/test-moderation.js` calls a live provider. Run these only in a suitable development/staging environment with the necessary credentials.

## Results from this workspace

- `node --test tests/*.test.js`: 28 passed, 0 failed (after adding focused tests).
- Prisma Client generation: succeeded for the updated schema.
- Frontend ESLint: passed.
- Frontend Vite production build: passed.
- Backend changed-file syntax checks: passed.
- Browser: existing Vite frontend rendered the login screen; a 375px viewport review showed the compact mobile form. No authenticated API flow was exercised.
- `GET http://localhost:5000/api/health`: connection refused. API contracts, database migration application, provider behavior, 50-client latency and reconnect integration remain unverified.

## Remaining test gaps

Signup/login database behaviors, prediction route/transaction behavior, chat moderation/rate-limit concurrency, AI budget persistence under competing transactions, real network replay integration, and two-instance Redis behavior require isolated integration infrastructure. No claim is made that these passed.
