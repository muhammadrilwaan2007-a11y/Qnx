# QNX 8.0 Target Setup & Native Engine Guide

## 1. Prerequisites

To compile and run `qnx-engine/bin/timevault-agent`, you need:

1. **QNX Software Development Platform (SDP) 8.0** installed on your build host (Linux, macOS, or Windows).
2. A **QNX 8.0 target** (hardware x86_64 / aarch64 board OR a QNX 8.0 QEMU VM / virtual target image provided via your QNX SDP installation).
3. Network reachability between the QNX target and the host machine running the Node.js backend (`TCP port 7000`).

> **Environment Status on This Build Host**: QNX SDP 8.0 (`qcc`, `QNX_TARGET`, `QNX_HOST`), local GCC/Clang, `make`, and QEMU are **not installed** on this machine. Therefore, the `qnx-engine` C11 sources and unit tests have been authored against QNX 8.0 headers and verified by inspection, not yet compiled or executed against a QNX 8.0 kernel here.

---

## 2. Building `timevault-agent`

1. Initialize your QNX SDP 8.0 environment:
   - Linux/macOS:
     ```sh
     source ~/qnx800/qnxsdp-env.sh
     ```
   - Windows:
     ```cmd
     C:\qnx800\qnxsdp-env.bat
     ```
2. Navigate to `qnx-engine/` and compile with `qcc`:
   - For `x86_64` QNX target:
     ```sh
     make QNX_ARCH=x86_64
     ```
   - For `aarch64le` QNX target:
     ```sh
     make QNX_ARCH=aarch64le
     ```
3. Verify `qnx-engine/bin/timevault-agent` is produced.

---

## 3. Running Native C Unit Tests

On a QNX target (or POSIX host with `CC_HOST=gcc` for core unit tests):

```sh
cd qnx-engine
make test
```

Tests executed:
- `test_circular_buffer` — Fixed capacity, wrap-around, overwrite counters, chronological snapshot ordering.
- `test_timing` — Cycle-to-microsecond/nanosecond conversion without 64-bit overflow and clock source initialization.
- `test_deadline_monitor` — On-time completion, late-completion overrun capture, and watchdog unfinished-job deadline check.
- `test_protocol` — NDJSON `hello`, `heartbeat`, and `event_batch` formatting + JSON escaping.

---

## 4. Deploying & Running on QNX 8.0

1. Ensure the host Node.js backend is running on your host machine (`backend/.env` with `DEFAULT_MODE=live` or switched to `live` via UI/API, listening on `TCP_PORT=7000`).
2. Copy `qnx-engine/bin/timevault-agent` to `/tmp/timevault-agent` on the QNX target (e.g., via `scp`).
3. Make executable and launch on QNX 8.0:

```sh
chmod +x /tmp/timevault-agent
/tmp/timevault-agent \
  --host <HOST_IP> \
  --port 7000 \
  --target QNX-800-NODE-01 \
  --token <MATCHING_QNX_TARGET_TOKEN> \
  --buffer 4096 \
  --period-ms 200
```

4. Check stdout logs for explicit capability verification:
   - Clock source (`QNX_ClockCycles` with frequency from `SYSPAGE_ENTRY(qtime)->cycles_per_sec` vs fallback `CLOCK_MONOTONIC`).
   - Explicit POSIX thread scheduling status (`SCHED_FIFO` priorities 60/55/50/45/15; if running unprivileged without `PROCMGR_AID_PRIORITY`, `timevault-agent` prints the `pthread_attr_setschedparam` `errno` rather than claiming real-time scheduling succeeded).
