import { CircularBuffer } from '../engine/circularBuffer.js';
import { eventRepository } from '../repositories/eventRepository.js';
import { targetService } from './targetService.js';

class TelemetryService {
  constructor() {
    this.historyBuffer = new CircularBuffer(120);
    this.completedJobs = 0;
    this.deadlineMisses = 0;
    this.droppedEvents = 0;
    this.latenciesUs = new CircularBuffer(64);
    this.ipcLatenciesUs = new CircularBuffer(32);

    this.liveTargetTelemetry = null;
    this.lastEmitAtMs = 0;
    this.onBroadcastCallback = null;
  }

  setOnBroadcast(cb) {
    this.onBroadcastCallback = cb;
  }

  reset() {
    this.historyBuffer.clear();
    this.completedJobs = 0;
    this.deadlineMisses = 0;
    this.droppedEvents = 0;
    this.latenciesUs.clear();
    this.ipcLatenciesUs.clear();
    this.liveTargetTelemetry = null;
  }

  recordEventMetrics(event) {
    if (event.type === 'TASK_COMPLETE') {
      this.completedJobs += 1;
      if (typeof event.durationUs === 'number' && Number.isFinite(event.durationUs)) {
        this.latenciesUs.push(event.durationUs);
      }
    }
    if (event.type === 'IPC_RECEIVE' || event.type === 'IPC_REPLY') {
      if (typeof event.durationUs === 'number' && Number.isFinite(event.durationUs)) {
        this.ipcLatenciesUs.push(event.durationUs);
      }
    }
    if (event.type === 'DEADLINE_VIOLATION' || event.type === 'DEADLINE_MISS') {
      this.deadlineMisses += 1;
    }
    if (event.type === 'BUFFER_OVERFLOW') {
      this.droppedEvents += 1;
    }
  }

  updateFromTargetTelemetry(payload = {}) {
    this.liveTargetTelemetry = {
      cpuUsage:
        typeof payload.cpuUsage === 'number' && Number.isFinite(payload.cpuUsage)
          ? payload.cpuUsage
          : null,
      memoryUsage:
        typeof payload.memoryUsage === 'number' && Number.isFinite(payload.memoryUsage)
          ? payload.memoryUsage
          : null,
      cpuAvailable: typeof payload.cpuUsage === 'number' && Number.isFinite(payload.cpuUsage),
      memoryAvailable:
        typeof payload.memoryUsage === 'number' && Number.isFinite(payload.memoryUsage),
      droppedEvents:
        typeof payload.droppedEvents === 'number'
          ? payload.droppedEvents
          : this.droppedEvents,
    };
    if (typeof payload.droppedEvents === 'number') {
      this.droppedEvents = Math.max(this.droppedEvents, payload.droppedEvents);
    }
  }

  setSimulationSnapshot(simTelemetry) {
    const snap = {
      timestamp: simTelemetry.timestamp || new Date().toISOString(),
      source: 'simulation',
      cpuUsage: simTelemetry.cpuUsage,
      memoryUsage: simTelemetry.memoryUsage,
      cpuAvailable: true,
      memoryAvailable: true,
      activeTasks: simTelemetry.activeTasks,
      completedJobs: this.completedJobs,
      averageLatencyUs: simTelemetry.averageLatencyUs,
      maximumLatencyUs: simTelemetry.maximumLatencyUs,
      ipcLatencyUs: simTelemetry.ipcLatencyUs,
      deadlineMisses: this.deadlineMisses,
      bufferUsage: eventRepository.getBufferStats().fillPercentage,
      droppedEvents: this.droppedEvents,
      targetConnected: false,
      lastHeartbeat: new Date().toISOString(),
    };
    this.historyBuffer.push(snap);
    return snap;
  }

  getCurrentTelemetry() {
    const status = targetService.getSystemStatus();
    const bufStats = eventRepository.getBufferStats();
    const latArr = this.latenciesUs.toArray();
    const ipcArr = this.ipcLatenciesUs.toArray();

    const avgLat =
      latArr.length > 0
        ? Math.round(latArr.reduce((a, b) => a + b, 0) / latArr.length)
        : 0;
    const maxLat = latArr.length > 0 ? Math.max(...latArr) : 0;
    const avgIpc =
      ipcArr.length > 0
        ? Math.round(ipcArr.reduce((a, b) => a + b, 0) / ipcArr.length)
        : 0;

    if (status.mode === 'demo') {
      const latest = this.historyBuffer.latest(1)[0];
      if (latest && latest.source === 'simulation') {
        return {
          ...latest,
          completedJobs: this.completedJobs,
          deadlineMisses: this.deadlineMisses,
          bufferUsage: bufStats.fillPercentage,
          droppedEvents: this.droppedEvents,
        };
      }
      return {
        timestamp: new Date().toISOString(),
        source: 'simulation',
        cpuUsage: 42,
        memoryUsage: 38,
        cpuAvailable: true,
        memoryAvailable: true,
        activeTasks: targetService.getTasks().length,
        completedJobs: this.completedJobs,
        averageLatencyUs: avgLat || 165,
        maximumLatencyUs: maxLat || 265,
        ipcLatencyUs: avgIpc || 48,
        deadlineMisses: this.deadlineMisses,
        bufferUsage: bufStats.fillPercentage,
        droppedEvents: this.droppedEvents,
        targetConnected: false,
        lastHeartbeat: new Date().toISOString(),
      };
    }

    // Live QNX Mode: never generate fake CPU or memory measurements
    const cpuUsage = this.liveTargetTelemetry?.cpuAvailable
      ? this.liveTargetTelemetry.cpuUsage
      : null;
    const memoryUsage = this.liveTargetTelemetry?.memoryAvailable
      ? this.liveTargetTelemetry.memoryUsage
      : null;

    const liveSnap = {
      timestamp: new Date().toISOString(),
      source: 'qnx',
      cpuUsage,
      memoryUsage,
      cpuAvailable: Boolean(this.liveTargetTelemetry?.cpuAvailable),
      memoryAvailable: Boolean(this.liveTargetTelemetry?.memoryAvailable),
      activeTasks: status.targetConnected ? targetService.getTasks().length : 0,
      completedJobs: this.completedJobs,
      averageLatencyUs: avgLat,
      maximumLatencyUs: maxLat,
      ipcLatencyUs: avgIpc,
      deadlineMisses: this.deadlineMisses,
      bufferUsage: status.targetConnected
        ? Math.round(
            (targetService.qnxBufferStats.stored /
              Math.max(1, targetService.qnxBufferStats.capacity)) *
              100
          )
        : bufStats.fillPercentage,
      droppedEvents: Math.max(this.droppedEvents, targetService.qnxBufferStats.dropped || 0),
      targetConnected: status.targetConnected,
      lastHeartbeat: status.lastHeartbeat,
    };
    return liveSnap;
  }

  recordAndMaybeBroadcast(minIntervalMs = 250, forcedSnapshot = null) {
    const snap = forcedSnapshot || this.getCurrentTelemetry();
    if (!forcedSnapshot) {
      this.historyBuffer.push(snap);
    }
    const now = Date.now();
    if (this.onBroadcastCallback && now - this.lastEmitAtMs >= minIntervalMs) {
      this.lastEmitAtMs = now;
      this.onBroadcastCallback(snap);
    }
    return snap;
  }

  getHistory(limit = 60) {
    return this.historyBuffer.latest(limit);
  }
}

export const telemetryService = new TelemetryService();
