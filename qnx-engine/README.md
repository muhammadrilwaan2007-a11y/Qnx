# TimeVault RT — Native QNX 8.0 Execution Engine (`timevault-agent`)

## Overview

`timevault-agent` is the Layer 1 native C11 execution engine designed to run on **QNX Neutrino RTOS 8.0**. It runs instrumented periodic and IPC-coupled POSIX threads, measures execution timing using QNX `ClockCycles()` / `SYSPAGE_ENTRY(qtime)->cycles_per_sec` and `CLOCK_MONOTONIC`, buffers compact fixed-size `tv_event_t` structs in a pre-allocated circular buffer, detects deadline violations, freezes incident snapshots, executes controlled fault scenarios on explicit command, and streams NDJSON messages over TCP to the host Node.js backend.

## Directory Layout

- `include/`: C11 headers (`event.h`, `timing.h`, `circular_buffer.h`, `recorder.h`, `deadline_monitor.h`, `task_manager.h`, `fault_injector.h`, `protocol.h`, `transport.h`)
- `src/`: Modular implementation (`main.c`, `timing.c`, `circular_buffer.c`, `recorder.c`, `deadline_monitor.c`, `task_manager.c`, `fault_injector.c`, `protocol.c`, `transport.c`)
- `tests/`: Unit tests for circular buffer, timing math, deadline monitor, and NDJSON protocol serialization
- `Makefile`: QNX SDP 8.0 `qcc` build rules (`x86_64` and `aarch64le`)

## Instrumented Tasks

1. **`TSK-SENSOR`** (Sensor Acquisition, Priority 50, Relative Deadline 250 us): Periodic data sampling via absolute `clock_nanosleep` (`TIMER_ABSTIME`).
2. **`TSK-CTRL`** (Control Loop, Priority 60, Relative Deadline 400 us): Higher-priority consumer processing sensor input and monitoring deadline compliance.
3. **`TSK-IPC`** (IPC Worker, Priority 45, Relative Deadline 500 us): QNX native synchronous message-passing server (`ChannelCreate` / `MsgReceive` / `MsgReply`) and client interaction (`ConnectAttach` / `MsgSend` / `TimerTimeout`).
4. **`TSK-LOG`** (Background Logger, Priority 15, Relative Deadline 800 us): Low-priority background worker that can also participate in mutex contention / priority inversion tests.
5. **`TSK-WDG`** (Watchdog, Priority 55): Periodically checks active unfinished jobs against absolute deadlines and triggers `WATCHDOG_TIMEOUT` / `DEADLINE_MISS` captures.

## Build Instructions (QNX SDP 8.0)

1. Source your QNX SDP 8.0 environment script:
   - Linux/macOS host: `source ~/qnx800/qnxsdp-env.sh`
   - Windows host: `C:\qnx800\qnxsdp-env.bat`
2. Build for x86_64 QNX target:
   ```sh
   make QNX_ARCH=x86_64
   ```
   Or for ARM64 (`aarch64le`):
   ```sh
   make QNX_ARCH=aarch64le
   ```
3. Output binary: `bin/timevault-agent`

> **Note**: On this development host, QNX SDP 8.0 (`qcc`, `QNX_TARGET`, `QNX_HOST`) and a C compiler are not installed, so compilation is verified by source inspection only until transferred to a QNX SDP 8.0 build environment.

## Running on QNX 8.0 Target

Copy `bin/timevault-agent` to your QNX 8.0 target and run:

```sh
./timevault-agent \
  --host 192.168.1.50 \
  --port 7000 \
  --target-id QNX-800-NODE-01 \
  --token replace_with_local_secret \
  --fault none
```

### Supported CLI Options

- `--host <ip|hostname>`: Host backend IP (default `192.168.122.1`)
- `--port <port>`: Host TCP NDJSON port (default `7000`)
- `--target-id <id>`: Target identifier (default `QNX-800-NODE-01`)
- `--token <token>`: Auth token matching backend `QNX_TARGET_TOKEN`
- `--fault <none|priority_inversion|cpu_overload|ipc_timeout|execution_delay>`: Optional startup fault scenario
- `--help`: Print usage summary

*(Note: Circular buffer capacity is configured at build time via `TV_DEFAULT_BUFFER_CAPACITY`, default `4096`.)*

## Safety & Honest Capability Notes

- Real-time thread policies (`SCHED_FIFO`) and priorities are explicitly requested via `pthread_attr_setschedpolicy` / `pthread_attr_setschedparam` and verified; if the QNX user lacks `PROCMGR_AID_PRIORITY` privileges, the agent logs the exact `errno` warning rather than silently claiming real-time scheduling succeeded.
- `priority_inversion` fault mode temporarily runs a contention test mutex without `PTHREAD_PRIO_INHERIT` (when requested by fault parameters) so priority inversion can be observed safely, while normal recording locks use `PTHREAD_PRIO_INHERIT`.
- No fabricated CPU/memory utilization percentages are emitted by the agent.
