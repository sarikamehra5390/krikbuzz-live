# Krikbuzz Live engineering audit

Audit refreshed: 2026-12-26

## Scope and environment

This audit reflects the current working tree. The active database is intended to be the `krikbuzz-staging` branch. PostgreSQL connectivity was unavailable during this verification, so migrations and database-backed runtime flows were not run. No production database was contacted or modified. Local `.env` files and credentials were not read into this report.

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
- Real Redis, VAPID provider, PostgreSQL migrations, authenticated browser push, two-instance traffic and the 50-client benchmark remain unverified because staging connectivity and live credentials were unavailable.
- Redis Pub/Sub is not durable. Postgres remains the source of truth and clients recover missed balls through replay after reconnect. Chat/commentary events can be missed during a Redis outage by already-connected remote clients.
- The simulator requires the additive migration for `SimulatorLease`. Push routes require the push-subscription migration. Apply all unapplied migrations from the staging branch before deploying this version.
- No production deployment, 100k-client test or provider-backed push test is claimed.

## Migration safety

The new migrations add the simulator lease/status, summary budget counter, and new push tables/indexes/foreign keys. They do not update or delete existing users, balls, predictions or chat rows. The initial AI usage migration is retained and must remain recorded as applied on staging. Do not use `db push` or reset. Exact staging commands are in `TESTING.md`.
