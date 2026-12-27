# Krikbuzz Live 🏏

Krikbuzz Live is a mobile-first, real-time cricket match experience. It brings live score updates, ball-by-ball commentary, match predictions, leaderboards, fan chat, and an AI-powered **Ask the Match** experience into one application.

> **Repository:** https://github.com/Mahesh0925/Krickbuzz

## Features

- **Live match centre** — follow the current score and match state.
- **Ball-by-ball feed** — view deliveries and the events that change the score.
- **Live updates** — receive match updates through WebSockets rather than relying only on page refreshes.
- **Match predictions** — submit predictions and track prediction results.
- **Leaderboard** — compare prediction performance with other users.
- **Fan chat** — discuss the match with other viewers.
- **Ask the Match** — ask natural-language questions about the match using the configured AI provider.
- **Demo match** — the project includes a continuously running demo match (`demo`) for demonstrating the live experience.

## Technology

| Layer | Technologies |
|---|---|
| Frontend | React, TypeScript, Vite |
| Backend | Node.js, Express, TypeScript |
| Real-time communication | WebSockets |
| Database / ORM | PostgreSQL, Prisma |
| Cache / real-time support | Redis (when configured) |
| AI | Configurable provider integration (for example, Gemini, Groq, OpenRouter, or Amazon Bedrock) |

The exact packages and scripts are defined in the root and workspace `package.json` files.

## Repository layout

This repository uses npm workspaces. The main application workspaces are:

```text
Krickbuzz/
├── backend/
│   ├── prisma/
│   │   └── schema.prisma
│   └── src/
│       ├── server.ts
│       ├── config.ts
│       └── repository.ts
├── frontend/
├── package.json
└── ...
```

Additional source files and folders may exist; this is a high-level map of the main application areas.

## Prerequisites

- Node.js 22 or a compatible version supported by the project
- npm
- PostgreSQL
- Redis only if the selected configuration enables it
- An API key for the AI provider if the Ask the Match feature is enabled

## Run locally

1. Clone the repository:

   ```bash
   git clone https://github.com/Mahesh0925/Krickbuzz.git
   cd Krickbuzz
   ```

2. Install dependencies from the repository root:

   ```bash
   npm install
   ```

3. Configure environment variables.

   Create the environment files expected by the backend and frontend (use the repository's `.env.example` files if present). At minimum, configure the PostgreSQL connection used by Prisma. Add the AI provider credentials and Redis connection only when those integrations are enabled.

   **Important:** keep real credentials in local environment files or deployment secrets. Do not commit `.env` files, database passwords, Redis URLs, or AI API keys.

4. Generate the Prisma client and apply the schema:

   ```bash
   npx prisma generate --schema backend/prisma/schema.prisma
   npx prisma db push --schema backend/prisma/schema.prisma
   ```

   Run database commands with a `DATABASE_URL` that points to your development database.

5. Start the application using the root scripts:

   ```bash
   npm run dev
   ```

   The root scripts are the source of truth for the development process. If you need to start a workspace separately, inspect its `package.json` scripts.

## Build

From the repository root:

```bash
npm run build
```

This builds the backend and frontend workspaces according to the root workspace scripts.

## Environment configuration

Environment variable names can vary by integration and are defined in the backend configuration and any checked-in example files. Common configuration categories include:

| Configuration | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string consumed by Prisma |
| `PORT` | HTTP server port supplied by the hosting platform |
| Redis connection | Enables Redis-backed functionality when configured |
| AI provider credentials | Enables the configured Ask the Match provider |
| Frontend/backend origin settings | Configure browser API access and CORS for the deployed frontend |

Use the exact variable names expected by `backend/src/config.ts` and the frontend source. For hosted deployment, use the database's internal connection URL when the backend and database share the same private network; use the external connection URL for local development when required. Never put database credentials in frontend-exposed variables.

## Application behaviour

- The demo match uses the match identifier `demo`.
- The demo feed is designed to keep generating ball events continuously, with an update target of approximately one event every three seconds.
- Match events are persisted in PostgreSQL through the backend's data layer.
- WebSocket clients receive live events so the interface can update without polling for every delivery.

The demo simulator is intended for demonstration and testing. It is not a feed of official live cricket data.

## Deployment

A typical deployment separates the frontend and backend:

- **Frontend:** deploy the Vite application to a static hosting platform such as Vercel.
- **Backend:** deploy the Node.js/Express service to a Node-compatible host such as Render.
- **Database:** provision PostgreSQL and set `DATABASE_URL` in the backend service.
- **Redis:** configure a Redis service only if the deployed application requires it.
- **WebSockets:** configure the frontend to connect to the deployed backend's WebSocket endpoint and ensure the host supports WebSocket connections.

For a Vercel frontend, set the frontend's backend API base URL using the exact variable name read by the frontend code (Vite-exposed variables normally begin with `VITE_`). Configure backend CORS to allow the deployed frontend origin.

For Render, use the platform-provided `PORT`, bind the HTTP server to `0.0.0.0`, and keep secrets in the service's Environment settings. Ensure the Render backend uses the PostgreSQL URL reachable from that service.

## API and real-time interface

The backend provides the application API and WebSocket service. The main functional areas are:

- Authentication and user operations
- Match information and score/event retrieval
- Prediction submission and results
- Leaderboard data
- Fan chat
- AI match questions

For exact HTTP paths, request/response schemas, and WebSocket event names, refer to the route/controller and socket implementation in `backend/src`. This README intentionally avoids guessing endpoint names that may change as the project evolves.

## Development notes

- Keep backend secrets on the server; never expose them through Vite client variables.
- Validate database connectivity and apply Prisma schema changes before starting the production service.
- Treat WebSocket reconnection and initial state loading as separate concerns: clients need a current snapshot as well as subsequent live events.
- If Redis is optional in the current environment, the application should follow its configured fallback behaviour rather than assuming Redis is always available.

## License

No license is specified here. Add a `LICENSE` file before presenting the project as open source under a particular license.
