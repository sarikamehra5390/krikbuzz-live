# Repository audit

Audit date: 2026-12-25

## Scope and working-tree state

- Existing frontend implementation from the prior work is present in `frontend/src/App.jsx`, the CSS files, auth pages, and service helpers.
- Existing modified file `backend/src/server.js` starts `startDemoSimulator()` from the listen callback. This was already in the working tree before this audit and is preserved.
- `backend/src/controllers/chat.controller.js` and `backend/src/routes/match.routes.js` contain the prior chat-history addition; it returns approved messages and requires authentication.
- There are no committed frontend pages/services in the current Git index; those files exist as untracked workspace work and are preserved.
- Backend has `.env` and frontend has `.env.local`; values are not copied into this report. `frontend/.env.local` is ignored by Git.
- Existing package locks and `node_modules` are present. Backend uses Node's built-in test runner; frontend uses Vite and ESLint.

## Implemented at audit time

- Signup/login/me/logout handlers with bcrypt, JWT, selected user fields, and a FAN database default.
- Match list and sequence-filtered ball history APIs; unique `(matchId, seq)` constraint.
- In-memory WebSocket rooms, replay query, live buffering during replay, commentary and approved-chat events.
- Demo simulator loop, ball persistence and immediate broadcast; commentary is batched asynchronously with fallback status `FAILED`.
- Prediction uniqueness constraint and transactional, idempotent scoring after six legal deliveries.
- Leaderboard query, authenticated prediction/chat/ask routes, user-keyed in-memory chat rate limit.
- Deterministic Ask Match queries for score, wickets, overs, run rate, batters, bowlers and latest delivery; Groq fallback.
- Responsive frontend, authentication, score/feed, predictions, leaderboard, chat, Ask Match and approved chat history UI.

## Gaps and risks found

- No admin simulation endpoint exists, despite the required contract.
- Simulator assumes `demo` already exists and has LIVE status; it does not ensure or create the match.
- Process-local singleton does not coordinate multiple app instances. Sequence uniqueness prevents duplicate rows but concurrent sequence allocation can fail and an instance can emit more than one delivery cadence.
- WebSocket has no slow-client/backpressure cap and replay buffering is unbounded. No automated WebSocket replay/race or 50-client test exists.
- Redis Pub/Sub adapter and shared chat rate-limit store are absent.
- Chat rate limiting uses the default in-memory store.
- Commentary request budget is process-local, resets on restart, and is not configurable or persistent. No mock provider test exists.
- AI summaries are not generated; the simulator has no innings-transition lifecycle to establish a genuine innings end.
- Ask Match top-scorer ties are not reported together; its no-delivery check uses legal-ball count, so an extras-only innings is treated as having no data.
- Existing tests cover cricket calculations but most requested auth, route, prediction and real-time contracts are untested. The database-backed ad-hoc test scripts use the existing demo/user and are not isolated tests.
- Backend was not listening on `localhost:5000` during the preceding frontend verification. Database/provider integration and real 50-client latency are therefore unverified.
- No deployment, architecture, API, testing or 100k-fan scale walkthrough documents existed at audit time.

## Planned implementation order

1. Add missing admin-only simulation contract and ensure a live demo match exists without touching existing records.
2. Bound WebSocket replay/live buffering and disconnect slow consumers safely; add deterministic fanout/replay unit tests and a runnable 50-client measurement script.
3. Correct prediction-lock and Ask Match edge cases; add isolated unit tests where they do not require the configured database.
4. Add environment templates and technical walkthrough/deployment documentation.
5. Run existing and new tests, frontend lint/build, and report unavailable infrastructure checks without claiming success.
