# Krikbuzz Live

A React/Vite cricket match centre with an Express/TypeScript API, native WebSockets, a demo match simulator, JWT accounts, predictions, leaderboard, fan chat, moderation, and grounded match questions.

## Project layout

- `frontend/` contains the Vite application, public assets and SPA routes.
- `backend/` contains the API, WebSocket server, simulator, Prisma schema and tests.
- Root npm workspaces and lockfile manage both packages.
- `vercel.json` configures deployment from the repository root.

Use Node.js 22 and npm. Run commands from the repository root unless stated otherwise.

## Local development

1. Run `npm install`.
2. Copy `.env.example` to `.env` if you do not already have one. Keep existing secrets private. The backend reads the root file and environment variables take precedence.
3. For a quick in-memory session, leave `DATABASE_URL` and `REDIS_URL` empty. Data will be lost when the process exits. For persistence, configure Supabase as described below.
4. Run `npm run dev`. Open the Vite address printed in the terminal, normally http://localhost:5173. Vite proxies `/api` and `/ws` to the local API on port 5000.
5. If the API uses a different port, set `DEV_PROXY_TARGET` in `frontend/.env.local` to its HTTP origin. Set `FRONTEND_URL` to the browser origin when using a different host. Frontend environment variables are read when Vite starts or builds.

Run `npm run build` and `npm test` to build and test both workspaces. The simulator starts by default. Set `SIMULATOR_ENABLED=false` to pause automatic deliveries. An admin can control it through the existing simulate endpoint.

## Supabase PostgreSQL

1. Create a Supabase project and copy the PostgreSQL **Session pooler** connection URI from the Connect panel. Use the database password and URL-encode special characters in it.
2. Set `DATABASE_URL` to that URI with TLS enabled (`sslmode=require`). Use the connection details provided by Supabase for your region. Keep the URI server-side.
3. Run `npm --workspace backend run db:generate`. Check the connection and schema with `npm --workspace backend run db:check`. This performs read-only catalog queries.
4. This project has no Prisma migrations directory. For an initial schema sync, back up the database and preview the SQL with `npm --workspace backend run db:diff`. Review every statement, especially any drops or changes to existing tables. Only after review, run `npm --workspace backend run db:push` interactively. The command does not use force or accept data loss. For subsequent production changes, establish reviewed migrations.
4. The demo engine restores its `AppState` snapshot and sequence cursor at startup. Deploy one backend instance. Redis pub/sub does not provide leader election or durable replay, and multiple simulator instances can overwrite snapshots.

## Optional Upstash Redis

Redis is optional for a single instance. To enable the existing pub/sub event bus, create an Upstash Redis database and set `REDIS_URL` to its TLS Redis connection URI (`rediss://`). The application uses Redis protocol connections, not the REST URL or REST token. Leave it unset to use process-local broadcasts. A configured Redis connection is checked at startup and by health checks.

## Deploy the backend on Render

Create a **Web Service** from the existing repository.

- Root directory `.` (repository root)
- Runtime Node, Node.js 22
- Build command `npm ci --include=dev && npm --workspace backend run build`
- Start command `npm --workspace backend run start`
- Health check path `/api/health`

For an existing Render service, update **Settings > Build & Deploy** to use the commands above. Set the root directory to the repository root and remove any `npm run dev` start command. The root `npm start` also starts the compiled API. The root `.node-version` pins Node 22. An existing Render `NODE_VERSION` environment variable takes precedence, so remove it or set it to the same version.

Set these environment variables in Render:

| Variable | Setting |
| --- | --- |
| `NODE_ENV` | `production` |
| `JWT_SECRET` | Unique random secret of at least 32 characters |
| `DATABASE_URL` | Supabase PostgreSQL URI with TLS |
| `FRONTEND_URL` | Exact HTTPS Vercel origin, without a path. Separate multiple approved origins with commas |
| `PORT` | Supplied by Render |
| `REDIS_URL` | Optional Upstash TLS connection URI |
| `GEMINI_API_KEY` | Optional Gemini key. Without it, deterministic responses are used |
| `GEMINI_MODEL` | Optional model ID supported by your Gemini account |
| `AI_PROVIDER` | Optional `gemini` |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Optional pair to bootstrap an admin on first startup |
| `SIMULATOR_ENABLED` | Optional `true` or `false` |
| `SIMULATOR_INTERVAL_MS` | Optional delivery interval in milliseconds, minimum 1000 |

Initialize the database schema before starting the service. Production startup requires `JWT_SECRET`, `DATABASE_URL`, and `FRONTEND_URL`. The API binds to `0.0.0.0` and serves WebSockets at `/ws` on the same port. Use the final Vercel origin for CORS and WebSocket origin checks. Add preview origins explicitly if needed.

## Deploy the frontend on Vercel

Import the same repository with the root directory left at the repository root. Select Vite and use the checked-in root `vercel.json`.

- Install command `npm install`
- Build command `npm --workspace frontend run build`
- Output directory `frontend/dist`
- Set `VITE_BACKEND_URL` to the public HTTPS Render origin, without a trailing path.
- Optionally set `VITE_WS_URL` to the WebSocket origin, without `/ws`. Otherwise it is derived from the backend origin using `ws` or `wss`.

The SPA rewrite serves `index.html` for client routes. Rebuild after changing Vite variables. Only public URLs belong in `VITE_` variables. Without a backend URL, production requests use the frontend origin, which requires a same-origin proxy and is unsuitable for the separate deployment described here.

## UptimeRobot

Create an HTTP(s) monitor for `https://YOUR-RENDER-BACKEND.onrender.com/api/health`. Choose a five-minute interval on the free plan and configure alert recipients. The endpoint is public and returns 200 when configured dependencies are healthy and 503 when a check fails. It does not advance the match.

Periodic requests can reduce idle spin-down in some circumstances. Free hosting has resource and availability limits, and monitoring cannot guarantee uninterrupted service or prevent Render restarts. Cold starts can delay responses.

## API diagnostics

`GET /api/health` is the public monitoring endpoint. Example

```json
{
  "success": true,
  "service": "krikbuzz-api",
  "status": "healthy",
  "timestamp": "2026-01-01T00:00:00.000Z",
  "uptime": 123,
  "environment": "production",
  "checks": { "database": "connected", "redis": "skipped" }
}
```

Diagnostic routes are read-only and rate-limited. In production, send an admin bearer JWT in the Authorization header. Fans receive 403 and unauthenticated requests receive 401. Use the health endpoint for monitoring.

| Route | Example response |
| --- | --- |
| `GET /api/test/ping` | `{"success":true,"status":"ok"}` |
| `GET /api/test/database` | `{"status":"connected","responseTimeMs":12}` |
| `GET /api/test/redis` | `{"status":"skipped","responseTimeMs":0}` |
| `GET /api/test/websocket` | `{"available":true,"connections":2}` |
| `GET /api/test/match` | `{"exists":true,"status":"LIVE","score":18,"wickets":1,"overs":"3.0","lastSeq":19}` |
| `GET /api/test/summary` | Combined database, Redis, WebSocket and match checks |

Connection checks return `unavailable` on failure or timeout. The database check runs `SELECT 1`. Local in-memory mode reports the database as skipped. Example values are illustrative.

## Troubleshooting

- **CORS** Check that `FRONTEND_URL` contains the exact browser origin, including scheme. Production accepts HTTPS origins only. Redeploy after changes.
- **WebSockets** Check the Render HTTPS origin and `wss` scheme, the `/ws` path, and the browser origin allowlist. Check network proxies for WebSocket upgrade support. Reconnect uses the last sequence cursor.
- **Database** Verify the Supabase pooler hostname, port, URL-encoded password, TLS setting and schema. A missing `AppState` table prevents startup. Check network restrictions and connection limits.
- **Startup database errors** Copy the Supabase Session pooler URI into Render's `DATABASE_URL`. Direct Supabase endpoints commonly require IPv6, which Render does not support for outbound connections. Use the exact URI from Supabase Connect, including the pooler username and port 5432, with `sslmode=require`. Do not construct the pooler host from the direct host. On a trusted machine, configure the same URI in the environment or root `.env`, then run the read-only `npm --workspace backend run db:check`. Follow the schema review steps above if tables are missing.
- **Startup logs** The API reports a safe database or Redis error category. Do not paste connection URIs into logs or support messages. If Redis is unused, remove `REDIS_URL` from Render and redeploy.
- **Render cold starts** A sleeping service may take time to respond. Check Render service logs and plan limits.
- **Missing variables** Check the Render environment and production validation messages. Vercel variables must be set before the frontend build.
- **Redis URL** Set `REDIS_URL` to the connection URI alone, starting with `rediss://` for a TLS-enabled provider. Copy the URI from the provider and omit any `redis-cli -u` prefix. URL-encode special characters in passwords. Remove the variable entirely when Redis is unused. Rotate credentials that have appeared in logs.
- **TypeScript builds** Use Node 22, install workspace dependencies including dev dependencies, and run `npm run build` locally. Prisma Client is generated by the backend build.
- **Persistence and scaling** Keep a single backend instance. Snapshot storage is intended for the demo engine. A production multi-instance engine needs transactional state updates and simulator coordination.
- **AI** Without a working Gemini key and model, commentary and moderation use deterministic fallbacks. Review moderation requirements before public use.

Never commit `.env`, credentials, or database connection strings. Rotate any credentials that were previously shared or published.
