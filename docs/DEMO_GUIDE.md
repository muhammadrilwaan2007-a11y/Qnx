# TimeVault RT — Demo & Live Verification Walkthrough

## 1. Quick Start (Full Stack in Demo Mode)

### Terminal 1 — Host Backend
```sh
cd backend
npm install
cp .env.example .env   # Already initialized on first setup
npm run db:migrate
npm run dev
```
Backend listens on:
- HTTP & Socket.IO: `http://127.0.0.1:5000`
- QNX Target TCP Ingestion: `0.0.0.0:7000`

### Terminal 2 — React Observatory Frontend
```sh
npm install
npm run dev
```
Frontend opens at `http://localhost:5173`.

---

## 2. Interactive Walkthrough

1. **Temporal Observatory (`/`)**:
   - Confirm the top banner states `DEMO MODE — SIMULATED EXECUTION DATA (HOST BACKEND SIMULATOR)` and `SIMULATED (API)`.
   - Watch real-time concentric task rings (`T-WDOG`, `T-SENS`, `T-CTRL`, `T-IPC`, `T-LOG`) step cleanly without deadline violations, fed by the backend deterministic simulation engine over Socket.IO.
2. **Fault Injection Lab (`/laboratory`)**:
   - Select **Priority Inversion** (or CPU Overload, IPC Timeout, Task Execution Delay).
   - Adjust dials (e.g. hold duration `520 us`, deadline `600 us`) and click **Inject Fault**.
   - Backend synthesizes the deterministic fault trace, triggers deadline evaluation, freezes an incident capsule in SQLite, emits `incident:detected`, and triggers the **System Fracture** overlay.
3. **Incident Investigation (`/vault/:incidentId`)**:
   - Inspect **Observed Facts** vs. **Suspected Cause (Inferred)** vs. **Recommended Debugging Steps**.
   - Scrub through **Failure DNA**, inspect events in **Event Inspector**, drag nodes in **Causality Map**, update investigation status/notes (`PATCH /api/incidents/:id`), or click **Re-analyze**.
4. **Temporal Replay (`/replay`)**:
   - Replay recorded events step-by-step at `0.25x`–`4x` visual playback speed or jump directly to the deadline/failure event.
5. **Parallel Reality (`/compare`)**:
   - Compare the failed incident trace against a compatible healthy baseline captured by the backend (`GET /api/incidents/:id/compare`).
   - Observe divergence timing and latency delta.
6. **Evidence Reports (`/reports/:incidentId`)**:
   - Download structured forensic **JSON** or formula-safe **CSV** from backend export endpoints, or trigger **Print / Save PDF**.

---

## 3. Switching to Live QNX Mode

1. Open **System Settings** (`/settings`) or send `POST /api/system/mode` with `{"mode":"live"}`.
2. Notice the UI clears simulated streams, displays `AWAITING QNX` (`HOST BACKEND ONLINE — QNX NATIVE TARGET DISCONNECTED`), shows `N/A` for unmeasured CPU/Memory metrics, and never fabricates live execution events.
3. Once `timevault-agent` connects from a QNX 8.0 target over TCP port `7000`, status updates to `QNX LIVE` and live target instrumentation streams into the Observatory.
