# TimeVault RT — Host Node.js Backend

## Overview

The TimeVault RT backend is a lightweight Node.js (ES Modules) + Express + Socket.IO + SQLite service that acts as the host investigation server for both:
- **Live QNX Mode**: Receives NDJSON execution events, heartbeats, and frozen incident snapshots over TCP (`TCP_PORT=7000`, default `0.0.0.0`) from the native QNX `timevault-agent`, validates incoming payloads with Zod, runs deterministic deadline & root-cause analysis, persists incidents in SQLite (`backend/data/timevault.db`), and dispatches recorder/fault commands back to the target.
- **Simulation / Demo Mode**: Runs an isolated deterministic task simulator when `mode=demo` and broadcasts live updates over Socket.IO, clearly tagged with `source: "simulation"`.

## Requirements

- **Node.js 22.13+ / 26+** (uses built-in `node:sqlite` `DatabaseSync` — zero native C++ addon build dependencies required on Windows/Linux)

## Setup & Running

```sh
cd backend
npm install
cp .env.example .env
npm run db:migrate
npm run dev
```

Production start:

```sh
npm start
```

Run tests:

```sh
npm test
```

## Environment Variables (`.env`)

| Variable | Default | Description |
|---|---|---|
| `NODE_ENV` | `development` | Runtime environment (`development`, `test`, `production`) |
| `PORT` | `5000` | HTTP + Socket.IO server port |
| `HOST` | `127.0.0.1` | HTTP bind host |
| `TCP_HOST` | `0.0.0.0` | TCP listener bind host for QNX target connections |
| `TCP_PORT` | `7000` | TCP listener port for NDJSON QNX stream |
| `DATABASE_PATH` | `./data/timevault.db` | SQLite database file path |
| `CORS_ORIGIN` | `http://localhost:5173` | Comma-separated allowed frontend origins |
| `DEFAULT_MODE` | `demo` | Initial operating mode (`demo` or `live`) |
| `EVENT_BUFFER_CAPACITY` | `4096` | Bounded circular buffer capacity in events |
| `QNX_TARGET_TOKEN` | _(empty)_ | Shared secret token required in QNX `hello` handshake when non-empty |
| `CONTROL_API_TOKEN` | _(empty)_ | Shared secret (`x-control-token` header or Bearer token) guarding mutating target/fault/recorder endpoints in `live` mode |
| `RATE_LIMIT_WINDOW_MS` | `60000` | Express rate limit window in ms |
| `RATE_LIMIT_MAX` | `240` | Max API requests per window |
| `LOG_LEVEL` | `info` | Structured logger level (`debug`, `info`, `warn`, `error`) |
| `AI_ENABLED` | `false` | Optional Gemini explanation layer toggle |
| `GEMINI_API_KEY` | _(empty)_ | Gemini API key (server-side only, never exposed to frontend) |
| `GEMINI_MODEL` | `gemini-2.0-flash` | Gemini model ID when `AI_ENABLED=true` |

## Database Schema & Migrations

Migrations live in `database/migrations/` and run idempotently via `npm run db:migrate` (and automatically on server startup). Tables:
- `schema_migrations`
- `targets`
- `sessions`
- `incidents`
- `incident_events`
- `reference_traces`

## API Endpoints Summary

All JSON responses follow `{ success: true, data: ... }` or `{ success: false, error: { code, message } }`.

- `GET /api/health`
- `GET /api/system/status`
- `POST /api/system/mode`
- `GET /api/telemetry`
- `GET /api/telemetry/history`
- `GET /api/tasks`
- `GET /api/events`
- `POST /api/recorder/start` | `/pause` | `/stop` | `/reset`
- `GET /api/incidents` | `GET /api/incidents/:id` | `PATCH /api/incidents/:id` | `DELETE /api/incidents/:id`
- `POST /api/incidents/:id/analyze`
- `GET /api/incidents/:id/dna` | `/causality` | `/compare`
- `GET /api/incidents/:id/export?format=json|csv` | `GET /api/incidents/:id/report`
- `GET /api/traces/reference` | `POST /api/traces/reference`
- `GET /api/faults/scenarios` | `POST /api/faults/inject` | `POST /api/faults/reset`
