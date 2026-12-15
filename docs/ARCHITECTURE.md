# TimeVault RT — System Architecture

## 1. Three-Layer Architecture

TimeVault RT separates target real-time execution from host analysis and interactive visualization:

```
┌──────────────────────────────────────────────┐
│ LAYER 1: NATIVE QNX 8.0 ENGINE (C11)         │
│ qnx-engine/  ->  timevault-agent             │
│                                              │
│ • POSIX threads (SCHED_FIFO / RR priorities) │
│ • ClockCycles() + CLOCK_MONOTONIC timing     │
│ • QNX MsgSend/MsgReceive/MsgReply + Timeout  │
│ • Fixed circular buffer (default 4096 evts)  │
│ • Deadline monitor + snapshot freezer        │
│ • Controlled fault injector (4 scenarios)    │
│ • Dedicated TCP NDJSON transport thread      │
└──────────────────────┬───────────────────────┘
                       │ TCP (Port 7000, NDJSON)
                       ▼
┌──────────────────────────────────────────────┐
│ LAYER 2: NODE.JS HOST BACKEND (ES Modules)   │
│ backend/  ->  Express + Socket.IO + SQLite   │
│                                              │
│ • NdjsonParser + Zod target protocol schema  │
│ • Bounded CircularBuffer + Incident freeze   │
│ • Interval builder, Causality graph,         │
│   Parallel Reality comparator, Deadline eval │
│ • Rule-based Root Cause + optional Gemini AI │
│ • SQLite WAL storage (node:sqlite)           │
│ • Isolated Demo Simulator (mode=demo)        │
└──────────────────────┬───────────────────────┘
                       │ REST + Socket.IO (Port 5000)
                       ▼
┌──────────────────────────────────────────────┐
│ LAYER 3: REACT TEMPORAL OBSERVATORY          │
│ src/  ->  React 18 + Vite + Zustand + D3/SVG │
│                                              │
│ • Time Core radial execution view            │
│ • Fault Injection Lab & System Fracture      │
│ • Failure DNA, Causality Map, Replay         │
│ • Parallel Reality comparison                │
│ • JSON / CSV / Print Evidence Reports        │
└──────────────────────────────────────────────┘
```

## 2. Design Principles

1. **Deterministic & Diagnostic**: TimeVault RT is a developer diagnostics and flight-recorder platform, not a certified safety controller.
2. **Non-Blocking Critical Path**: Instrumented QNX tasks write fixed-size `tv_event_t` structs into a mutex-protected circular buffer (`PTHREAD_PRIO_INHERIT`). NDJSON string formatting and TCP socket I/O run on a dedicated lower-priority transport thread (`qnx-engine/src/transport.c`).
3. **Clear Mode & Source Provenance**:
   - **Live QNX Mode (`source: "qnx"`)**: Events originate from the native C11 `timevault-agent`. Unmeasured metrics (CPU %, memory %) remain `null` and display `N/A`. Disconnection clears live status without silently falling back to simulation.
   - **Host Simulation Mode (`source: "simulation"`)**: Executed deterministically in `backend/src/services/simulationService.js` when `mode=demo`.
   - **Offline Browser Fallback**: Used only when `mode=demo` and the host backend is unreachable.
4. **Observed Facts vs. Suspected Causes**: Every incident separates directly measured facts (event timestamps, overruns, lock acquisitions, timeouts) from rule-based inferences and optional AI commentary.
