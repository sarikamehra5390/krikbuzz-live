# Krikbuzz Live frontend

Responsive React and Vite match centre for the Krikbuzz Live API.

## Local setup

Set `VITE_API_URL=http://localhost:5000` in `.env.local` (already configured for local development), then run `npm install`, `npm run dev`, and `npm run build`.

The frontend uses the public Vite API base URL only. Keep `JWT_SECRET`, `OPENAI_API_KEY`, and `GROQ_API_KEY` in the backend environment; never add them to `VITE_*` variables.

## Integrated API routes

- `POST /api/auth/signup`, `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/logout`
- `GET /api/matches`, `GET /api/matches/:id/balls?since=SEQ`
- `GET /api/matches/:id/leaderboard`, `POST /api/matches/:id/predictions`
- `GET /api/matches/:id/chat?limit=50&before=MESSAGE_ID`, `POST /api/matches/:id/chat`
- `POST /api/matches/:id/ask`
- WebSocket `/ws?matchId=MATCH_ID&since=SEQ`

Chat history requires a bearer token and returns approved messages only. It accepts limits from 1 to 100 and an optional message ID cursor.
