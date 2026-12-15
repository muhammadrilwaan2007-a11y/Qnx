# TimeVault RT — Real-Time Software Flight Recorder & Failure Investigation Platform

**Every microsecond has a story.**  
*Enter the failure. Explore time. Discover the cause.*

TimeVault RT is a three-layer diagnostic flight recorder and failure investigation platform engineered for **QNX Neutrino RTOS 8.0** applications:

1. **Native QNX 8.0 Engine (`qnx-engine/`)** — Modular C11 `timevault-agent` running POSIX real-time threads, `ClockCycles()` / `CLOCK_MONOTONIC` timing, QNX native `MsgSend`/`MsgReceive`/`MsgReply`/`TimerTimeout` IPC, a fixed-capacity circular buffer, deadline monitor, controlled fault injector, and TCP NDJSON transport.
2. **Node.js Host Backend (`backend/`)** — ES Module Express + Socket.IO + SQLite (`node:sqlite`, WAL mode) server ingesting NDJSON target streams on TCP port `7000`, detecting violations, analyzing root causes, exporting JSON/CSV evidence, and running an isolated deterministic simulator when in Demo Mode.
3. **React Temporal Observatory (`src/`)** — Existing Temporal Brutalism UI displaying radial **Time Core** rings, **Failure DNA**, D3 **Causality Map**, **Temporal Replay**, **Parallel Reality**, and print/downloadable **Evidence Reports**.

---

## Project Structure

```text
qnx/
  src/             # Layer 3: Existing React + TypeScript + Vite frontend
  backend/         # Layer 2: Node.js Express + Socket.IO + SQLite host backend
  qnx-engine/      # Layer 1: Native QNX 8.0 C11 execution & recording engine
  docs/            # Architecture, API, QNX setup, NDJSON protocol, Demo & Limitations
```

---

## Installation & Quick Start

### 1. Backend (`PORT=5000`, `TCP_PORT=7000`)

```bash
cd backend
npm install
cp .env.example .env
npm run db:migrate
npm run dev
```

### 2. Frontend (`http://localhost:5173`)

```bash
npm install
cp .env.example .env
npm run dev
```

### 3. Native QNX 8.0 Engine (`qcc`)

In a QNX SDP 8.0 shell (`qnxsdp-env.sh` / `qnxsdp-env.bat`):

```bash
cd qnx-engine
make QNX_ARCH=x86_64
```

See [docs/QNX_SETUP.md](./docs/QNX_SETUP.md) for deployment flags and [docs/LIMITATIONS.md](./docs/LIMITATIONS.md) for current build environment notes.

---

## Verification Commands

- **Backend tests**: `cd backend && npm test`
- **Frontend tests**: `npm test`
- **Frontend typecheck & build**: `npm run build`
- **Native QNX C tests** (in QNX SDP / POSIX host): `cd qnx-engine && make test`

---

## Documentation Index

- [Architecture Overview](./docs/ARCHITECTURE.md)
- [REST & Socket.IO API Specification](./docs/API.md)
- [Target-to-Host TCP NDJSON Protocol](./docs/PROTOCOL.md)
- [QNX 8.0 Setup & Build Guide](./docs/QNX_SETUP.md)
- [Demo & Walkthrough Guide](./docs/DEMO_GUIDE.md)
- [Known Limitations](./docs/LIMITATIONS.md)
