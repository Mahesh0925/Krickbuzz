# Krikbuzz Live — Architecture

This document describes the high-level architecture of Krikbuzz Live: a React client, a Node.js API, PostgreSQL persistence, WebSocket delivery, and an optional AI question-answering integration.

## 1. System overview

```mermaid
flowchart TB
    U[User / Browser] --> FE[React + TypeScript + Vite]
    FE -->|HTTP API| API[Express + TypeScript API]
    FE <-->|WebSocket| WS[WebSocket service]
    API --> REPO[Repository / data-access layer]
    WS --> REPO
    REPO --> ORM[Prisma]
    ORM --> DB[(PostgreSQL)]
    API --> AI[Ask the Match service]
    AI --> LLM[Configured LLM provider]
    API -. optional .-> REDIS[(Redis)]
    WS -. optional .-> REDIS
    SIM[Demo match simulator] --> API
    SIM --> WS
```

The frontend communicates with the backend over HTTP for request/response operations and over WebSockets for live match events. The backend owns validation, business rules, persistence, and integration with external AI services.

## 2. Main components

### Frontend

**Stack:** React, TypeScript, Vite.

Responsibilities:

- Render the match centre, score, and ball-by-ball feed.
- Present prediction, leaderboard, and fan-chat experiences.
- Send user actions to the backend through HTTP APIs.
- Establish a WebSocket connection to receive live events.
- Present responses from the Ask the Match feature.

The frontend should treat the API as the source of truth for persisted state. A WebSocket event updates the live view, while an API request can retrieve the current snapshot after a page load or reconnect.

### Backend API

**Stack:** Node.js, Express, TypeScript.

Responsibilities:

- Expose application endpoints for authentication, matches, predictions, leaderboard, chat, and AI match questions.
- Validate incoming requests and enforce application rules.
- Coordinate the repository/data-access layer.
- Publish relevant state changes to connected WebSocket clients.
- Read runtime configuration and initialize required services.

The backend entry point is `backend/src/server.ts`. Runtime configuration is handled in `backend/src/config.ts`.

### Repository and persistence

**Stack:** PostgreSQL and Prisma.

The repository/data-access layer separates database operations from HTTP and real-time transport code. The project includes `backend/src/repository.ts` as a central repository module.

PostgreSQL stores durable application data. The Prisma schema is maintained at:

```text
backend/prisma/schema.prisma
```

The application data includes the user and match-related records needed for ball events, predictions, and chat. The exact model names, fields, indexes, and relations are defined by the Prisma schema and should be treated as authoritative.

### WebSocket service

The WebSocket service distributes live updates to connected clients.

Typical event flow:

1. A match event is created by the simulator or another backend operation.
2. The backend validates and persists the event.
3. The backend publishes the event to the relevant match channel/room.
4. Connected clients receive the event and update their live interface.
5. A client that reconnects retrieves the latest match snapshot through the API, then resumes consuming live events.

The exact event names and room naming convention are defined by the WebSocket implementation in the source code.

### Demo match simulator

The project includes a demo match identified by `demo`.

The simulator continuously produces ball-by-ball activity for demonstration. Its target cadence is approximately one ball event every three seconds. Events are sent through the backend's normal persistence and broadcast path so the demo exercises the same client update flow as other match events.

The simulator is a demonstration data source; it does not represent official live match data.

### Ask the Match / AI integration

The Ask the Match feature accepts a natural-language question about the match and obtains a response from the configured language-model provider.

Conceptual flow:

1. The client submits a question to the backend.
2. The backend validates the request and obtains the relevant match context.
3. The AI integration sends the prompt/context to the configured provider.
4. The backend returns the generated answer to the client.

The project may be configured with a provider such as Gemini, Groq, OpenRouter, or Amazon Bedrock. Provider credentials remain server-side. The exact provider selection and request format are implementation/configuration details.

## 3. Data flow

### Live score and ball feed

```mermaid
sequenceDiagram
    participant SIM as Demo simulator
    participant API as Backend
    participant DB as PostgreSQL
    participant WS as WebSocket clients
    participant UI as Browser UI

    loop Continuous demo
        SIM->>API: Generate match event
        API->>DB: Persist event via Prisma
        DB-->>API: Persisted event
        API->>WS: Broadcast match update
        WS-->>UI: Deliver event
        UI->>UI: Update score and ball feed
    end
```

Persistence occurs before broadcast in this intended flow. This avoids notifying clients about an event that the database has not accepted.

### Prediction flow

```mermaid
sequenceDiagram
    participant UI as Browser UI
    participant API as Backend API
    participant DB as PostgreSQL

    UI->>API: Submit prediction
    API->>API: Validate user, match and prediction
    API->>DB: Save prediction
    DB-->>API: Saved prediction
    API-->>UI: Return result
    UI->>API: Request leaderboard / prediction status
    API->>DB: Read aggregated persisted data
    DB-->>API: Results
    API-->>UI: Return leaderboard data
```

The backend remains responsible for validating prediction eligibility and calculating or retrieving results.

### Fan chat flow

```mermaid
sequenceDiagram
    participant UI as Browser UI
    participant API as Backend
    participant DB as PostgreSQL
    participant WS as Match chat subscribers

    UI->>API: Send chat message
    API->>API: Validate sender and message
    API->>DB: Persist message
    DB-->>API: Saved message
    API->>WS: Publish new message
    WS-->>UI: Deliver chat update
```

## 4. Deployment topology

A typical deployment uses separate frontend and backend services:

```mermaid
flowchart TB
    B[User browser]
    V[Vercel or static frontend host]
    R[Render or Node.js backend host]
    P[(Managed PostgreSQL)]
    C[(Optional Redis)]
    L[External AI provider]

    B --> V
    B -->|HTTPS API + WSS| R
    R --> P
    R -. optional .-> C
    R --> L
```

- The frontend host serves the compiled Vite assets.
- The backend host runs the Express application and WebSocket server.
- PostgreSQL stores persistent application data.
- Redis is optional and should only be included when the active application configuration uses it.
- The backend connects to the AI provider; the browser does not receive provider secrets.

For Render, the backend should read the assigned `PORT` environment variable and bind to `0.0.0.0`. When the backend and database share the same Render region/private network, the backend should use the database's internal connection URL. Local development generally uses the database's external connection URL.

## 5. Configuration and secrets

Configuration is validated by `backend/src/config.ts`.

Important configuration categories:

| Setting | Used by | Purpose |
|---|---|---|
| PostgreSQL connection string (`DATABASE_URL`) | Backend / Prisma | Database connectivity |
| HTTP port (`PORT`) | Backend host | Listening port |
| Frontend origin / CORS settings | Backend | Restrict browser origins |
| Redis connection | Backend, if enabled | Optional cache or coordination |
| AI provider key and selection | Backend | Ask the Match integration |
| Frontend API base URL | Frontend | Locate the backend API |
| Frontend WebSocket URL, if separate | Frontend | Locate the live socket service |

Use the exact variable names and validation rules in the current source code or environment example files. Never commit real credentials. Do not expose database, Redis, or AI secrets through `VITE_` variables because Vite embeds client-exposed variables in the browser bundle.

## 6. Reliability and scaling considerations

- **Reconnect recovery:** after a WebSocket disconnect, the client should fetch a current match snapshot before applying new events.
- **Persistence ordering:** persist an event before broadcasting it to clients.
- **Duplicate delivery:** clients should be able to identify events and avoid applying the same event twice.
- **Multiple backend instances:** an in-memory WebSocket broadcast reaches only clients connected to that instance. Multiple instances require a shared pub/sub or message-broker strategy (for example, Redis Pub/Sub) and coordinated simulator ownership.
- **Simulator ownership:** run only one authoritative simulator for a given demo match, or use a distributed lock/leader mechanism to prevent duplicate event generation.
- **Database lifecycle:** use migrations or a controlled schema deployment process as the project matures; avoid running competing schema changes from multiple service instances.
- **AI availability:** handle provider timeouts, rate limits, and errors without blocking score updates or the live match feed.
- **Observability:** log startup/configuration failures and request/socket errors without logging secrets or full credential-bearing connection strings.

## 7. Source-of-truth files

| Area | Location |
|---|---|
| Backend server entry point | `backend/src/server.ts` |
| Backend runtime configuration | `backend/src/config.ts` |
| Repository/data-access layer | `backend/src/repository.ts` |
| Prisma schema | `backend/prisma/schema.prisma` |
| Frontend application | `frontend/` |
| Workspace scripts and dependencies | Root and workspace `package.json` files |

This is a high-level architecture guide. For exact route paths, request/response contracts, database model details, WebSocket event names, and provider-specific behaviour, the implementation in the repository is authoritative.
