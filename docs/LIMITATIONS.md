# TimeVault RT — Known Limitations & Scope Boundaries

1. **Diagnostic & Developer Tool Only**:
   - TimeVault RT is an instrumentation, flight-recording, and post-mortem investigation tool for test harnesses and developer debugging. It is **not** a certified safety controller or hard real-time supervisor.
2. **Application-Level Instrumentation (Not Kernel `tracelogger`)**:
   - The native `timevault-agent` records instrumented task lifecycle, mutex wait/acquire/release, IPC `MsgSend`/`MsgReceive`/`MsgReply`/`TimerTimeout`, and watchdog events via explicit instrumentation calls rather than consuming raw QNX kernel trace buffers (`tracelogger` / `.kev`). Consequently, OS context-switch residency and external background interrupt interference are not directly observed unless inferred as unknown interference.
3. **Host Environment Compilation Limitation**:
   - This repository was built on a Windows host without QNX SDP 8.0 (`qcc`, `QNX_TARGET`), local GCC/Make, or a QNX 8.0 QEMU image. Therefore, `qnx-engine/` C11 binaries have **not yet been compiled or executed on live QNX 8.0 hardware/QEMU**. See [QNX_SETUP.md](./QNX_SETUP.md).
4. **Live QNX Metrics Availability**:
   - In Live QNX Mode, if the native agent does not measure host/target CPU utilization or memory utilization, the backend sends `null` (`cpuAvailable: false`, `memoryAvailable: false`) and the frontend displays `N/A`. Simulated values are never substituted in live mode.
5. **Execution Replay Semantics**:
   - Temporal Replay and Parallel Reality reconstruct recorded execution timestamps and causality graphs. They do **not** perform live target process rollback or deterministic instruction-level VM replay.
6. **Timing Measurement Caveats**:
   - Even with `ClockCycles()` and `SYSPAGE_ENTRY(qtime)->cycles_per_sec`, virtualized targets (such as QEMU) introduce host OS scheduling jitter into measured execution durations.
