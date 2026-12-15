import env from '../config/env.js';
import { getDatabase } from '../config/database.js';
import logger from '../utils/logger.js';

export const DEFAULT_TASKS = [
  {
    id: 'T-WDOG',
    name: 'Watchdog',
    priority: 63,
    state: 'idle',
    deadlineUs: 300,
    color: '#D9A441',
    description: 'Hardware safety heartbeat & fault supervisor',
  },
  {
    id: 'T-SENS',
    name: 'Sensor Acquisition',
    priority: 60,
    state: 'idle',
    deadlineUs: 450,
    color: '#B6C8A7',
    description: 'High-frequency IMU & actuator DMA sampler',
  },
  {
    id: 'T-CTRL',
    name: 'Control Loop',
    priority: 50,
    state: 'idle',
    deadlineUs: 600,
    color: '#F0EDE5',
    description: 'Closed-loop PID trajectory solver',
  },
  {
    id: 'T-IPC',
    name: 'IPC Worker',
    priority: 35,
    state: 'idle',
    deadlineUs: 800,
    color: '#888B90',
    description: 'QNX MsgSend/MsgReceive telemetry router',
  },
  {
    id: 'T-LOG',
    name: 'Background Logger',
    priority: 15,
    state: 'idle',
    deadlineUs: 1500,
    color: '#92948F',
    description: 'Ring-buffer persistence & diagnostic writer',
  },
];

class TargetService {
  constructor() {
    this.mode = env.DEFAULT_MODE;
    this.backendOnline = true;
    this.browserClients = 0;

    // Native QNX state (separate from browser/demo state)
    this.qnxConnected = false;
    this.qnxTargetId = null;
    this.qnxOsVersion = null;
    this.qnxArchitecture = null;
    this.qnxSessionId = null;
    this.qnxClockFrequency = 0;
    this.qnxLastHeartbeat = null;
    this.qnxLastHeartbeatMs = 0;
    this.qnxRecordingState = 'stopped';
    this.qnxCapabilities = [];
    this.qnxBufferStats = { capacity: 4096, stored: 0, dropped: 0 };

    // Demo simulation state
    this.demoTargetId = 'QNX-800-SIM-01';
    this.demoSessionId = 'SES-DEMO-01';
    this.demoRecordingState = 'recording';
    this.demoActive = this.mode === 'demo';

    this.tasks = DEFAULT_TASKS.map((t) => ({ ...t }));
    this.heartbeatCheckTimer = null;
    this.onTargetDisconnectCallback = null;
  }

  setOnTargetDisconnect(cb) {
    this.onTargetDisconnectCallback = cb;
  }

  startHeartbeatMonitor() {
    if (this.heartbeatCheckTimer) return;
    this.heartbeatCheckTimer = setInterval(() => {
      if (!this.qnxConnected) return;
      const elapsed = Date.now() - this.qnxLastHeartbeatMs;
      if (elapsed > env.HEARTBEAT_TIMEOUT_MS) {
        logger.warn('QNX target heartbeat timeout', {
          targetId: this.qnxTargetId,
          elapsedMs: elapsed,
        });
        this.markQnxDisconnected('HEARTBEAT_TIMEOUT');
      }
    }, Math.min(2000, Math.max(500, Math.floor(env.HEARTBEAT_TIMEOUT_MS / 3))));
  }

  stopHeartbeatMonitor() {
    if (this.heartbeatCheckTimer) {
      clearInterval(this.heartbeatCheckTimer);
      this.heartbeatCheckTimer = null;
    }
  }

  setBrowserClients(count) {
    this.browserClients = Math.max(0, count);
  }

  setMode(mode) {
    if (mode !== 'demo' && mode !== 'live') {
      throw new Error(`Unsupported mode: ${mode}`);
    }
    this.mode = mode;
    this.demoActive = mode === 'demo';
    return this.getSystemStatus();
  }

  setDemoRecordingState(state) {
    this.demoRecordingState = state;
  }

  setQnxRecordingState(state) {
    this.qnxRecordingState = state;
  }

  registerQnxHello({
    targetId,
    sessionId,
    osVersion,
    architecture,
    clockFrequency,
    bufferCapacity,
    capabilities,
    tasks,
  }) {
    const now = new Date().toISOString();
    this.qnxConnected = true;
    this.qnxTargetId = targetId;
    this.qnxSessionId = sessionId;
    this.qnxOsVersion = osVersion || 'QNX Neutrino 8.0.0';
    this.qnxArchitecture = architecture || 'x86_64';
    this.qnxClockFrequency = clockFrequency || 0;
    this.qnxLastHeartbeat = now;
    this.qnxLastHeartbeatMs = Date.now();
    this.qnxRecordingState = 'recording';
    this.qnxCapabilities = Array.isArray(capabilities) ? capabilities : [];
    this.qnxBufferStats = {
      capacity: bufferCapacity || 4096,
      stored: 0,
      dropped: 0,
    };

    if (Array.isArray(tasks) && tasks.length > 0) {
      this.tasks = tasks.map((t, idx) => ({
        id: String(t.id || `T-${idx}`),
        name: String(t.name || t.id || `Task ${idx}`),
        priority: Number(t.priority || 10),
        state: t.state || 'idle',
        deadlineUs: Number(t.deadlineUs || 1000),
        color: t.color || DEFAULT_TASKS[idx % DEFAULT_TASKS.length].color,
        description: t.description || 'Native QNX instrumented thread',
      }));
    }

    try {
      const db = getDatabase();
      db.prepare(
        `INSERT INTO targets (target_id, os_version, architecture, created_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(target_id) DO UPDATE SET
           os_version = excluded.os_version,
           architecture = excluded.architecture,
           last_seen_at = excluded.last_seen_at`
      ).run(targetId, this.qnxOsVersion, this.qnxArchitecture, now, now);

      db.prepare(
        `INSERT INTO sessions (target_id, session_id, source, started_at, clock_frequency, metadata_json)
         VALUES (?, ?, 'qnx', ?, ?, ?)
         ON CONFLICT(session_id) DO UPDATE SET
           clock_frequency = excluded.clock_frequency`
      ).run(
        targetId,
        sessionId,
        now,
        this.qnxClockFrequency,
        JSON.stringify({ capabilities: this.qnxCapabilities })
      );
    } catch (err) {
      logger.warn('Could not persist QNX target/session metadata', { error: err.message });
    }

    return this.getSystemStatus();
  }

  recordQnxHeartbeat(payload = {}) {
    if (!this.qnxConnected) return;
    const now = new Date().toISOString();
    this.qnxLastHeartbeat = now;
    this.qnxLastHeartbeatMs = Date.now();

    if (payload.recordingState) {
      this.qnxRecordingState = payload.recordingState;
    }
    if (payload.bufferStored !== undefined) {
      this.qnxBufferStats.stored = payload.bufferStored;
    }
    if (payload.bufferCapacity !== undefined) {
      this.qnxBufferStats.capacity = payload.bufferCapacity;
    }
    if (payload.droppedEvents !== undefined) {
      this.qnxBufferStats.dropped = payload.droppedEvents;
    }

    try {
      const db = getDatabase();
      if (this.qnxTargetId) {
        db.prepare('UPDATE targets SET last_seen_at = ? WHERE target_id = ?').run(
          now,
          this.qnxTargetId
        );
      }
    } catch {
      // ignore non-critical DB update failures during heartbeat
    }
  }

  markQnxDisconnected(reason = 'CONNECTION_CLOSED') {
    const prevTargetId = this.qnxTargetId;
    const prevSessionId = this.qnxSessionId;
    this.qnxConnected = false;
    this.qnxRecordingState = 'stopped';

    if (prevSessionId) {
      try {
        const db = getDatabase();
        db.prepare('UPDATE sessions SET ended_at = ? WHERE session_id = ?').run(
          new Date().toISOString(),
          prevSessionId
        );
      } catch {
        // ignore
      }
    }

    if (prevTargetId && this.onTargetDisconnectCallback) {
      this.onTargetDisconnectCallback({
        targetId: prevTargetId,
        sessionId: prevSessionId,
        reason,
      });
    }
  }

  updateTaskStateFromEvent(event) {
    let task = this.tasks.find((t) => t.id === event.taskId);
    if (!task) {
      task = {
        id: event.taskId,
        name: event.taskId,
        priority: event.priority || 10,
        state: 'idle',
        deadlineUs: event.deadlineUs || event.relativeDeadlineUs || 1000,
        color: DEFAULT_TASKS[this.tasks.length % DEFAULT_TASKS.length].color,
        description: 'Instrumented task',
      };
      this.tasks.push(task);
    }

    if (event.type === 'TASK_START' || event.type === 'TASK_RESUMED') {
      task.state = 'running';
    } else if (event.type === 'TASK_RELEASE') {
      task.state = 'waiting';
    } else if (event.type === 'TASK_BLOCKED' || event.type === 'MUTEX_WAIT') {
      task.state = 'blocked';
    } else if (event.type === 'DEADLINE_VIOLATION' || event.type === 'DEADLINE_MISS') {
      task.state = 'deadline_violation';
    } else if (event.type === 'TASK_COMPLETE') {
      task.state = 'completed';
    }

    if (event.priority > 0) task.priority = event.priority;
    if (event.deadlineUs) task.deadlineUs = event.deadlineUs;
  }

  getTasks() {
    return this.tasks.map((t) => ({ ...t }));
  }

  getTaskById(taskId) {
    const t = this.tasks.find((item) => item.id === taskId);
    return t ? { ...t } : null;
  }

  getSystemStatus() {
    const isLive = this.mode === 'live';
    return {
      backendOnline: this.backendOnline,
      browserClients: this.browserClients,
      connected: isLive ? this.qnxConnected : true,
      targetConnected: this.qnxConnected,
      targetId: isLive ? this.qnxTargetId || 'UNCONNECTED-TARGET' : this.demoTargetId,
      osVersion: isLive
        ? this.qnxOsVersion || 'QNX Neutrino 8.0.0 (awaiting target)'
        : 'QNX 8.0 Deterministic Simulation Model',
      architecture: isLive ? this.qnxArchitecture || 'unknown' : 'x86_64 (simulated)',
      sessionId: isLive ? this.qnxSessionId || 'NONE' : this.demoSessionId,
      recordingState: isLive ? this.qnxRecordingState : this.demoRecordingState,
      mode: this.mode,
      demoSimulationActive: this.mode === 'demo' && this.demoRecordingState === 'recording',
      lastHeartbeat: isLive ? this.qnxLastHeartbeat : new Date().toISOString(),
      clockFrequency: isLive ? this.qnxClockFrequency : 1_000_000,
      capabilities: isLive
        ? this.qnxCapabilities
        : ['deterministic_simulation', 'fault_synthesis', 'reference_traces'],
    };
  }

  listTargets() {
    let persisted = [];
    try {
      const db = getDatabase();
      persisted = db
        .prepare('SELECT target_id, os_version, architecture, created_at, last_seen_at FROM targets ORDER BY last_seen_at DESC')
        .all();
    } catch {
      persisted = [];
    }

    return {
      activeTarget: this.qnxConnected
        ? {
            targetId: this.qnxTargetId,
            osVersion: this.qnxOsVersion,
            architecture: this.qnxArchitecture,
            sessionId: this.qnxSessionId,
            connected: true,
            lastHeartbeat: this.qnxLastHeartbeat,
            capabilities: this.qnxCapabilities,
          }
        : null,
      knownTargets: persisted.map((row) => ({
        targetId: row.target_id,
        osVersion: row.os_version,
        architecture: row.architecture,
        createdAt: row.created_at,
        lastSeenAt: row.last_seen_at,
        connected: this.qnxConnected && this.qnxTargetId === row.target_id,
      })),
    };
  }
}

export const targetService = new TargetService();
