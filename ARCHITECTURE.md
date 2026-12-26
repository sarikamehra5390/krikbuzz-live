# Architecture and engineering walkthrough

## Current architecture

```mermaid
flowchart LR
  Browser[React + Vite] -->|HTTP + Bearer JWT| API[Express API]
  Browser <-->|WebSocket events| Hub[Node WebSocket hub]
  API --> DB[(PostgreSQL / Prisma)]
  Hub --> DB
  Simulator[Demo simulator] --> DB
  Simulator --> Hub
  Simulator -->|batched, bounded requests| Groq[Groq hosted LLM]
  API -->|moderation| OpenAI[OpenAI moderation API]
  API --> Groq
```

The demo simulator commits each ball to PostgreSQL before publishing it to local sockets and optional Redis Pub/Sub. Each instance fans Redis events out only to its local WebSocket clients; publisher-origin envelopes are ignored by their originating instance to avoid duplicate local delivery. Redis is transport only. If it is unavailable, ball persistence and local fanout continue, and reconnect replay reads the Postgres sequence. Chat rate limiting shares Redis counters when Redis is configured.

The demo simulator combines a PostgreSQL lease with a transaction advisory lock, so a lease holder is elected across instances and ball allocation is serialized in the database. It advances after 20 legal overs or 10 wickets, alternates the two demo batting sides by innings and keeps one increasing match sequence across repeated demo cycles. Completed innings summaries store three facts calculated from persisted balls; provider errors use a deterministic summary.

## Reconnect and replay

1. Client reconnects using its last successfully received `seq`.
2. Server subscribes the socket to the match room before querying persisted balls.
3. Live events arriving while the query runs are stored in a sequence-keyed buffer.
4. Historical rows are read in ascending, bounded pages and sent first.
5. Buffered events already in replay are discarded; contiguous later rows are sent once.
6. The server transitions synchronously to live delivery and sends `ready` after replay.
7. A live sequence gap triggers database replay. Slow sockets are closed when their transport or replay buffer exceeds configured caps; reconnect then recovers from PostgreSQL.

Question 1: A reconnect supplies its last processed sequence. The server subscribes before replay, reads all later persisted rows in increasing order, buffers concurrent broadcasts, deduplicates by sequence, then drains buffered rows before `ready`.

Question 6: A ball generated during replay is persisted first. Its broadcast enters the pending map. Replay either sees it in PostgreSQL or sends the buffered copy, never both. Later sequence gaps start another DB replay; a lower in-flight sequence flushes contiguous buffered events.

## Data and scoring

`Ball` stores match/sequence, innings and delivery position, participants, batting and extra runs, legal-delivery and wicket flags, commentary and status. `(matchId, seq)` is unique. Prediction uniqueness is `(userId, matchId, inningsNumber, overNumber)`. Score totals include `totalRuns`; legal balls and wickets use their explicit flags. Over scoring requires six legal deliveries and updates only predictions where `scoredAt` is still null.

Question 5: The prediction controller reads the latest persisted ball for the current innings. A target is valid only when it equals the latest over plus one (or over one before the first ball). As soon as any delivery for the target over is recorded, the expected target advances. Database uniqueness rejects duplicates.

## AI grounding and failure behavior

Ask Match aggregates score, legal balls, wickets, batters, bowler-conceded runs and the latest delivery from PostgreSQL first. Recognized factual questions use deterministic answers; ties among top scorers are reported. Only unsupported questions go to Groq, with verified context and instructions treating the question as untrusted. When that call fails or budget is exhausted, the API returns a safe availability answer.

Question 2: Database facts are calculated before the provider call. Known facts bypass the LLM. Unsupported questions receive only the verified context; the model is instructed not to change statistics and the safe fallback is used on failure.

Commentary requests batch up to three actual deliveries and never block persistence or ball broadcast. Fallback text has `commentaryStatus: FAILED`, not `GENERATED`. Daily AI counters are stored by UTC date in `AiUsageDaily`, so they survive restarts and are shared through PostgreSQL. The configured request budget counts provider calls, not individual balls.

Question 3: When the Groq budget is exhausted, the app stops sending commentary/Ask Match calls for that UTC day. Commentary falls back to deterministic text marked FAILED; balls and websocket broadcasts continue. Unsupported Ask Match questions return the safe response.

Moderation uses OpenAI before a message is persisted as APPROVED or broadcast. A moderation provider/configuration failure rejects sending with 503.

## Roles and operations

Signup never reads a role from input and Prisma defaults new users to FAN. The simulation route requires a valid JWT and `ADMIN` server-side. The UI cannot grant access.

Question 4: The route composes `authenticateUser`, which verifies the bearer JWT, with `authorizedRoles("ADMIN")`. FAN callers receive 403 before the controller runs.

JWT logout is stateless. The client removes its token, but server-side revocation is not supported until expiry.

## Redis and scale

Set the same `REDIS_URL` on every backend instance to enable Redis Pub/Sub and shared chat rate limits. Leave it unset for standalone in-memory fanout and rate limits. The service reconnects via node-redis; Redis errors do not stop Postgres commits or the current process's local ball broadcast. Because Pub/Sub is transient, client reconnect and persisted sequence replay repair missed ball events. Live chat/commentary sent while Redis is down is not durably queued. There is no evidence of a 100,000-connection test.

At 100,000 fans, the first limits are likely per-process socket memory/file descriptors and fan-out CPU, followed by slow-client buffers and network egress. A single event loop doing JSON serialization and writes to every socket can become CPU-bound. Database replay queries and AI provider quotas are separate bottlenecks. Rate limits remain process-local only in standalone mode.

Proposed production shape:

```mermaid
flowchart TD
  LB[Load balancer: TLS/WSS, connection affinity] --> N1[Node instance 1]
  LB --> N2[Node instance N]
  N1 <--> R[Redis Pub/Sub + shared rate limits]
  N2 <--> R
  N1 --> P[(PostgreSQL)]
  N2 --> P
  R --> W[Bounded AI worker queue]
  W --> L[Hosted LLM providers]
```

Use a durable DB-backed sequence for replay, Redis for cross-instance fan-out (not as persistence), bounded worker queues, per-socket backpressure and disconnect/replay, indexes on `(matchId, seq)` and chat chronology, and database-backed idempotency for over scoring. Monitor active sockets, event-loop lag, outbound buffered bytes, publish-to-receive latency, replay page duration, DB pool saturation, queue depth, AI usage, and rate-limit rejections. On Redis failure, persisted balls remain safe; multi-instance live propagation is degraded until the adapter reconnects, and reconnect replay repairs gaps.

Question 7: Socket memory and single-process fan-out are expected first constraints. The 50-client script is the only planned measured target; no 100k claim is made.

Question 8: Run `backend/scripts/ws-load-test.js` only against disposable staging with an ADMIN token. It opens 50 sockets, waits for replay-ready, triggers an ADMIN simulation, checks each client against persisted sequences, reports duplicate/missing/out-of-order deliveries and average/max trigger-to-delivery latency, and fails if maximum latency exceeds 1,000 ms. It then generates balls while one socket is disconnected and checks exact ordered replay. The script has not been run in this workspace.

## Push delivery

Users explicitly enable browser notifications after service-worker registration and permission approval. VAPID private material stays in backend environment variables. A successful persisted wicket queues a notification attempt; `PushDelivery` has a unique `(ballId, subscriptionId)` key for idempotency. Provider failures do not block WebSocket delivery, and 404/410 subscriptions are deleted. Push requires the additive subscription migration and valid VAPID keys.
