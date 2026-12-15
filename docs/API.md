# TimeVault RT — REST & Socket.IO API Specification

Base URL (default): `http://localhost:5000`

All REST responses follow a uniform JSON envelope (except `format=csv` export, which returns `text/csv`):

```json
{ "success": true, "data": { ... } }
```

Errors:

```json
{ "success": false, "error": { "code": "ERROR_CODE", "message": "Human readable detail" } }
```

---

## 1. System & Health

- `GET /api/health` — Returns backend status, SQLite database health, TCP server listener state, and server timestamp.
- `GET /api/system/status` — Returns `backendOnline`, `targetConnected`, `connected`, `targetId`, `osVersion`, `architecture`, `sessionId`, `recordingState`, `mode`, `lastHeartbeat`, `clockFrequency`, `capabilities`.
- `GET /api/system/targets` — Lists active and historically known QNX targets persisted in SQLite.
- `GET /api/system/connection` — Connection diagnostics (`browserClients`, `tcpIngestion`, `targetConnected`).
- `POST /api/system/mode` — Body `{ "mode": "demo" | "live" }`. Switches host backend operating mode.

## 2. Telemetry, Tasks & Event Stream

- `GET /api/telemetry` — Current aggregated telemetry snapshot. In `live` mode, returns `cpuUsage: null, memoryUsage: null, cpuAvailable: false, memoryAvailable: false` unless measured by the target.
- `GET /api/telemetry/history?limit=60` — Bounded telemetry circular buffer history.
- `GET /api/tasks` — Active/known task descriptors (`T-WDOG`, `T-SENS`, `T-CTRL`, `T-IPC`, `T-LOG` or QNX-registered tasks).
- `GET /api/tasks/:taskId` — Single task descriptor.
- `GET /api/events?taskId=&type=&source=&sinceUs=&untilUs=&page=1&limit=160` — Filtered paginated query from the host bounded event buffer.
- `GET /api/events/:eventId` — Single event lookup by ID.

## 3. Recorder Control

In `live` mode, if `CONTROL_API_TOKEN` is configured in `backend/.env`, requests must supply `x-control-token: <token>` or `Authorization: Bearer <token>`.

- `POST /api/recorder/start` — Starts/resumes recording (and dispatches TCP `start_recording` command in `live` mode).
- `POST /api/recorder/pause` — Pauses recording (`pause_recording`).
- `POST /api/recorder/stop` — Stops recording (`stop_recording`).
- `POST /api/recorder/reset` — Resets session ring buffer and metrics (`reset_recorder`).

## 4. Fault Injection Control

- `GET /api/faults/scenarios` — Lists supported scenarios (`priority_inversion`, `cpu_overload`, `ipc_timeout`, `execution_delay`).
- `GET /api/faults/status` — Returns active fault status and mode/target connection state.
- `POST /api/faults/inject` — Body:
  ```json
  {
    "authorizedApp": "qnx-rt-test-harness",
    "confirmed": true,
    "config": {
      "category": "priority_inversion",
      "priorityInversion": { "highPriority": 60, "mediumPriority": 35, "lowPriority": 15, "resourceHoldUs": 420, "deadlineUs": 600, "mutexProtocol": "none" }
    }
  }
  ```
- `POST /api/faults/reset` — Clears injected fault delay/contention state.

## 5. Incidents, Analysis, Traces & Export

- `GET /api/incidents?source=&faultType=&severity=&status=&limit=100&offset=0`
- `GET /api/incidents/:id`
- `PATCH /api/incidents/:id` — Body `{ "notes"?: string, "investigationStatus"?: "open" | "investigating" | "reviewed" | "resolved" }`
- `DELETE /api/incidents/:id` — Deletes simulated/demo incidents only. **Returns `403 DELETE_FORBIDDEN` for `qnx` or `live_qnx` evidence records.**
- `POST /api/incidents/:id/analyze` — Runs deterministic rule-based forensic analysis (and optional Gemini explanation when `AI_ENABLED=true` and `includeAi=true`).
- `GET /api/incidents/:id/events`
- `GET /api/incidents/:id/timeline`
- `GET /api/incidents/:id/dna`
- `GET /api/incidents/:id/causality`
- `GET /api/incidents/:id/compare?referenceTraceId=` — Aligns and compares against a compatible reference trace from the same source. Never fabricates healthy QNX traces.
- `GET /api/incidents/:id/export?format=json|csv` — Structured forensic JSON bundle or formula-safe CSV export.
- `GET /api/incidents/:id/report` — Report JSON including Failure DNA, Causality graph, and evidence caveats.
- `GET /api/traces/reference` — Lists stored healthy reference traces.
- `POST /api/traces/reference` — Captures a compatible healthy reference trace (from live QNX event buffer or deterministic demo simulator).

---

## 6. Socket.IO Events

- `system:status`
- `telemetry:update`
- `task:update`
- `event:recorded`
- `events:batch`
- `incident:detected`
- `incident:updated`
- `recorder:status`
- `target:connected`
- `target:disconnected`
- `fault:started`
- `fault:completed`
- `analysis:completed`
- `error:notification`
