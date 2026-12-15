# TimeVault RT — Target-to-Host TCP NDJSON Protocol (`v1.0`)

Transport: Persistent TCP stream on port `7000` (default).  
Framing: **Newline-Delimited JSON (NDJSON)**, one UTF-8 JSON object per line (`\n`), maximum line length `256 KiB` (`64 KiB` / configurable in backend `NdjsonParser`).

---

## 1. Target -> Host Messages (`qnx-engine` -> Node.js)

### 1.1 `hello` (Required Handshake First Message)

```json
{
  "kind": "hello",
  "protocolVersion": "1.0",
  "targetId": "QNX-800-NODE-01",
  "sessionId": "SES-1734250000",
  "seq": 1,
  "authToken": "optional-shared-secret",
  "osVersion": "QNX Neutrino 8.0.0",
  "architecture": "x86_64",
  "clockFrequency": 2400000000,
  "clockSource": "QNX_ClockCycles",
  "bufferCapacity": 4096,
  "capabilities": ["clock_cycles", "msg_passing", "fault_injection", "snapshot_freeze"],
  "tasks": [
    { "id": "TSK-SENSOR", "name": "Sensor Acquisition", "priority": 50, "deadlineUs": 250, "color": "#B6C8A7", "description": "Periodic simulated sensor sampling" }
  ]
}
```

### 1.2 `heartbeat`

```json
{
  "kind": "heartbeat",
  "protocolVersion": "1.0",
  "targetId": "QNX-800-NODE-01",
  "sessionId": "SES-1734250000",
  "seq": 2,
  "recordingState": "recording",
  "bufferStored": 42,
  "bufferCapacity": 4096,
  "droppedEvents": 0
}
```

### 1.3 `event_batch`

```json
{
  "kind": "event_batch",
  "protocolVersion": "1.0",
  "targetId": "QNX-800-NODE-01",
  "sessionId": "SES-1734250000",
  "seq": 3,
  "events": [
    {
      "sequenceNumber": 101,
      "sessionId": "SES-1734250000",
      "taskId": "TSK-CTRL",
      "jobId": "J-101",
      "monotonicNs": 1450200000,
      "timestampUs": 1450200,
      "cycleCount": 3480480000,
      "type": "DEADLINE_MISS",
      "priority": 60,
      "durationUs": 540,
      "relativeDeadlineUs": 400,
      "absoluteDeadlineUs": 1450060,
      "resourceId": "MTX-CALIB",
      "detail": "Overrun +140 us"
    }
  ]
}
```

### 1.4 `incident_snapshot`

Frozen pre- and post-violation context window emitted immediately on deadline violation or watchdog timeout.

```json
{
  "kind": "incident_snapshot",
  "protocolVersion": "1.0",
  "targetId": "QNX-800-NODE-01",
  "sessionId": "SES-1734250000",
  "seq": 4,
  "incidentId": "QNX-INC-0001",
  "faultType": "priority_inversion",
  "affectedTaskId": "TSK-CTRL",
  "affectedJobId": "J-101",
  "expectedDeadlineUs": 400,
  "actualCompletionUs": 540,
  "overrunUs": 140,
  "bufferCapacity": 4096,
  "bufferStored": 84,
  "bufferDropped": 0,
  "clockFrequency": 2400000000,
  "events": [ ... ]
}
```

### 1.5 `command_ack`

```json
{
  "kind": "command_ack",
  "protocolVersion": "1.0",
  "targetId": "QNX-800-NODE-01",
  "sessionId": "SES-1734250000",
  "seq": 5,
  "commandId": "CMD-00001",
  "accepted": true,
  "recordingState": "recording",
  "message": "Fault scenario armed"
}
```

---

## 2. Host -> Target Commands (`Node.js` -> `qnx-engine`)

```json
{
  "kind": "command",
  "protocolVersion": "1.0",
  "commandId": "CMD-00001",
  "command": "start_recording" | "pause_recording" | "stop_recording" | "reset_recorder" | "inject_fault" | "reset_fault",
  "payload": { ... }
}
```

When `command` is `inject_fault`, `payload` specifies:
- `authorizedApp`: target harness identifier
- `config`: `{ category, priorityInversion | cpuOverload | ipcTimeout | executionDelay }`
