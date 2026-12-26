# Krikbuzz Live

Krikbuzz Live is a React/Vite cricket match centre backed by Express, PostgreSQL and Prisma. It provides authenticated fan features, persisted ball-by-ball updates, a WebSocket feed, predictions, leaderboard, moderated chat, and database-grounded Ask Match answers.

## Local run

1. Configure `backend/.env` using the placeholders in [`backend/.env.example`](backend/.env.example). Use a development or staging database, never a production database for test scripts.
2. Install backend and frontend dependencies with `npm install` in each directory.
3. Apply the additive Prisma migration with `npx prisma migrate deploy` from `backend`.
4. Start the backend with `npm run dev` and the frontend with `npm run dev` in `frontend`.
5. Open the Vite URL. Backend defaults to port 5000 and Vite to 5173.

The backend creates or revives the `demo` match as LIVE on startup. It adds one persisted delivery every three seconds. Hosted moderation needs `OPENAI_API_KEY`; Groq commentary, summaries and unsupported Ask Match questions need `GROQ_API_KEY`. If Groq is unavailable or its daily budget is used, balls keep broadcasting and fallback commentary is labeled `FAILED`.

The simulator advances innings after 20 legal overs or 10 wickets, alternates demo batting sides, retains one increasing ball sequence and remains live. One PostgreSQL lease elects a driver across backend instances. Completed innings get a persisted recap with three delivery-derived highlights; provider failures use a verified deterministic recap. Optional Redis provides cross-instance Pub/Sub and shared chat limits. Wicket notifications use VAPID Web Push after users enable them. The lifecycle, summary-budget and push-subscription migrations must be deployed before starting this version. The frontend includes an installable app shell, an IndexedDB scorecard snapshot and browser speech input where supported.

Set `REDIS_URL` on each backend instance for distributed fanout and rate limiting; leave it unset for standalone local mode. Generate Web Push keys with `npx web-push generate-vapid-keys`; keep `VAPID_PRIVATE_KEY` server-side. See [operations](DOCUMENTATION.md) for migrations and deployment, [API contracts](API_DOCUMENTATION.md), and [test instructions](TESTING.md).

## Project guides

- [Audit](AUDIT.md)
- [Architecture and scale walkthrough](ARCHITECTURE.md)
- [API contracts](API_DOCUMENTATION.md)
- [Testing and current results](TESTING.md)
- [Operations, environment and deployment](DOCUMENTATION.md)

## Security and logout

Passwords are bcrypt-hashed and JWTs are bearer tokens. Signup always creates a FAN. Logout clears the frontend token and calls the backend endpoint, but the backend JWT is stateless: a copied token remains valid until expiry unless a future token revocation store is added. Keep all provider and database credentials on the backend.
