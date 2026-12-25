# Krikbuzz Live

Krikbuzz Live is a React/Vite cricket match centre backed by Express, PostgreSQL and Prisma. It provides authenticated fan features, persisted ball-by-ball updates, a WebSocket feed, predictions, leaderboard, moderated chat, and database-grounded Ask Match answers.

## Local run

1. Configure `backend/.env` using the placeholders in [`backend/.env.example`](backend/.env.example). Use a development or staging database, never a production database for test scripts.
2. Install backend and frontend dependencies with `npm install` in each directory.
3. Apply the additive Prisma migration with `npx prisma migrate deploy` from `backend`.
4. Start the backend with `npm run dev` and the frontend with `npm run dev` in `frontend`.
5. Open the Vite URL. Backend defaults to port 5000 and Vite to 5173.

The backend creates or revives the `demo` match as LIVE on startup. It adds one persisted delivery every three seconds. Hosted moderation needs `OPENAI_API_KEY`; Groq commentary and unsupported Ask Match questions need `GROQ_API_KEY`. If Groq is unavailable or its daily budget is used, balls keep broadcasting and fallback commentary is labeled `FAILED`.

## Project guides

- [Audit](AUDIT.md)
- [Architecture and scale walkthrough](ARCHITECTURE.md)
- [API contracts](API_DOCUMENTATION.md)
- [Testing and current results](TESTING.md)
- [Operations, environment and deployment](DOCUMENTATION.md)

## Security and logout

Passwords are bcrypt-hashed and JWTs are bearer tokens. Signup always creates a FAN. Logout clears the frontend token and calls the backend endpoint, but the backend JWT is stateless: a copied token remains valid until expiry unless a future token revocation store is added. Keep all provider and database credentials on the backend.
