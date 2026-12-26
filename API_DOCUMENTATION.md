# API documentation

Base URL defaults to `http://localhost:5000`. Protected requests send `Authorization: Bearer <JWT>`. Vite uses `VITE_API_URL`; WebSocket scheme is derived (`http` → `ws`, `https` → `wss`).

## Health and authentication

| Method | Path | Access | Result |
|---|---|---|---|
| GET | `/api/health` | Public | `{ "status": "ok" }` |
| POST | `/api/auth/signup` | Public | `201`, `{ token, user }`; body `{ name, email, password }`; role is always FAN |
| POST | `/api/auth/login` | Public | `200`, `{ token, user }`; body `{ email, password }` |
| GET | `/api/auth/me` | Bearer | `{ user }` |
| POST | `/api/auth/logout` | Bearer | `{ message }`; client clears its token |

## Matches and realtime

| Method | Path | Access | Result |
|---|---|---|---|
| GET | `/api/matches` | Public | `{ matches }` |
| GET | `/api/matches/:id/balls?since=SEQ` | Public | `{ balls }`, increasing `seq`, each `seq > since` |
| GET | `/api/matches/:id/summaries` | Public | `{ matchId, summaries }`, most recent six completed innings summaries |
| WS | `/ws?matchId=ID&since=SEQ` | Public | `ready`, then `ball`, `commentary`, and approved `chat` events |
| POST | `/api/matches/:id/simulate` | ADMIN | `201`, `{ message, ball }` |

WebSocket `ready` is a handshake sent after initial replay; it is not a delivery. Ball events retain the ball fields and add `type: "ball"`. A reconnect must provide the latest successfully processed ball sequence.

## Predictions, chat and Ask Match

| Method | Path | Access | Result |
|---|---|---|---|
| POST | `/api/matches/:id/predictions` | Bearer | `201`; body `{ innings, over, bucket }`; bucket is `0-5`, `6-10`, or `11+` |
| GET | `/api/matches/:id/leaderboard` | Public | `{ message, matchId, leaderboard }` |
| GET | `/api/matches/:id/chat?limit=50&before=MESSAGE_ID` | Bearer | `{ messages, nextCursor }`, approved only; limit 1–100 |
| POST | `/api/matches/:id/chat` | Bearer | `201`, `{ chatMessage, deliveredCount }`; body `{ text }`, max 500 chars |
| POST | `/api/matches/:id/ask` | Bearer | `{ answer }`; body `{ question }`, max 500 chars |

## Wicket notifications

| Method | Path | Access | Result |
|---|---|---|---|
| GET | `/api/push/config` | Public | `{ enabled, publicKey }`; only the VAPID public key is returned |
| GET | `/api/push/subscriptions` | Bearer | `{ subscriptions }` for the authenticated account |
| POST | `/api/push/subscriptions` | Bearer | `201`, `{ subscription }`; body is a browser PushSubscription JSON object with optional `matchId` |
| DELETE | `/api/push/subscriptions/:id` | Bearer | `{ removed }`; only the caller's subscription is removed |

The browser asks for permission only after the user selects Enable wicket alerts. Persisted wickets trigger notifications asynchronously. Duplicate deliveries are suppressed by the `(ballId, subscriptionId)` database key; expired provider endpoints are removed.

Chat may return `400`, `401`, `404`, `422` for moderation rejection, `429` after five requests in ten seconds, or `503` when moderation is unavailable. Moderation fails closed. Prediction duplicates return `409`; a closed/wrong target is rejected by the backend.

## Current contract limitations

Login/signup and most data responses are contract-compatible. `POST /api/auth/logout` cannot revoke a stateless JWT. Pagination uses an exclusive `before` message ID cursor. The 50-client load script writes deliveries and is guarded so it only runs when `ALLOW_DATABASE_LOAD_TEST=1` is set. Redis is optional; without it, cross-instance events and shared rate limiting are unavailable.
