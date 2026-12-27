# Krikbuzz Live engineering audit

Audit refreshed: 2026-12-26

## Scope and environment

This audit reflects the current working tree. The task brief reports production migrations completed successfully. A read-only call to the deployed API's `/api/db-check` returned `connected`; this does not expose or verify the migration history. No direct database connection, migration command or production write was made. Local `.env` files and credentials were not read into this report.

## Implemented

- Express authentication, role checks, match data, predictions, leaderboard, moderated chat and Ask Match.
- Ball persistence before WebSocket broadcast; sequence replay, bounded slow-client queues, reconnect handling and ping/pong heartbeats.
- Optional Redis Pub/Sub with per-process local WebSocket rooms, publisher echo suppression and local-only fallback when Redis is unavailable. Chat rate limiting uses Redis when configured and passes requests through if the Redis store is unavailable.
- A Postgres simulator lease plus transaction advisory lock for one active demo driver.
- Innings transitions at 20 legal overs or 10 wickets, persisted recaps, exactly three delivery-derived highlights and daily summary request budget.
- Authenticated push subscriptions, match-specific targeting, VAPID delivery and unique per-ball/per-subscription deduplication. Invalid 404/410 endpoints are removed.
- Frontend push controls, production service worker, IndexedDB scorecard snapshot, PWA shell and optional browser speech input.
- Restricted existing-account admin bootstrap command and a guarded 50-client load script.

## Verification and remaining risks

- Local backend test, frontend lint/build, Prisma schema validation and syntax checks are run and recorded in `TESTING.md`.
- Redis Pub/Sub, subscriber reconnect, event de-duplication, shared Redis rate-limit counters, push subscription lifecycle, wicket delivery and simulator lease logic have mocked unit coverage.
- Real Redis and VAPID provider operation, authenticated browser push, and the 50-client benchmark remain unverified in this audit. User-provided evidence reports a successful local two-instance Redis check, an actual wicket push, and completed production migrations; those actions were not independently repeated.
- Redis Pub/Sub is not durable. Postgres remains the source of truth and clients recover missed balls through replay after reconnect. Chat/commentary events can be missed during a Redis outage by already-connected remote clients.
- The simulator requires the additive migration for `SimulatorLease`. Push routes require the push-subscription migration. The task brief reports these migrations applied in production; staging should have the same migration set before deploying this version there.
- Prediction submission now shares the simulator's transaction advisory lock, so the over-start check and insert serialize with the first ball. The Ask Match controller no longer logs user questions, and unsupported numeric/player queries are refused before AI generation.
- The staging reset utility now requires an explicit `DEMO_RESET_BRANCH=krikbuzz-staging` opt-in in addition to its interactive confirmation. It was inspected, not run.
- No production deployment, 100k-client test or provider-backed push test is claimed.

## Migration safety

The new migrations add the simulator lease/status, summary budget counter, and new push tables/indexes/foreign keys. They do not update or delete existing users, balls, predictions or chat rows. The initial AI usage migration is retained and must remain recorded as applied on staging. Do not use `db push` or reset. Exact staging commands are in `TESTING.md`.
