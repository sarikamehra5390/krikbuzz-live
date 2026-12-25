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
| `COMMENTARY_DAILY_AI_BUDGET` | Backend | Maximum commentary provider calls per UTC day (one call can cover up to three balls) |
| `ASK_MATCH_DAILY_AI_BUDGET` | Backend | Maximum Ask Match provider calls per UTC day |
| `MODERATION_DAILY_AI_BUDGET` | Backend | Maximum moderation provider calls per UTC day |
| `VITE_API_URL` | Frontend | Public HTTP API origin; WSS origin is derived |

## Deployment preparation

- Host the Vite production build on static hosting with `VITE_API_URL` set to the HTTPS API origin.
- Host Express on a service that supports persistent WebSocket upgrades. Set `CLIENT_URL` to the exact frontend origin and provide HTTPS/WSS at the edge.
- Use managed PostgreSQL, deploy the additive Prisma migration before app rollout, and keep automated backups.
- Put `DATABASE_URL`, `JWT_SECRET`, `OPENAI_API_KEY` and `GROQ_API_KEY` in the backend secret manager only.
- Configure health probes against `GET /api/health`; this route is process health and does not verify DB readiness. `/api/db-check` is available for an explicit DB probe.
- The demo simulator starts with each backend process. Run a single simulator-enabled instance until database-backed leader election is implemented; multiple app instances can currently simulate at different rates.
- Redis is not available or configured in this implementation. Do not route multi-instance production websocket traffic assuming cross-instance broadcast.
- Stateless JWT logout clears only the client copy; use short expiry and a revocation/session store if immediate invalidation is required.
- Hosted AI services need valid provider keys and available quota. Budgets are persisted by UTC day in PostgreSQL; provider availability is not guaranteed.

## Current known limitations

- No Redis adapter/shared Redis rate limiter.
- No simulator leader election across backend instances.
- No real innings transition in the demo; an innings summary is not generated because innings end cannot be established reliably.
- No production deployment has been performed or tested.
