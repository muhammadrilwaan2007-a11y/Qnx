import { isDatabaseHealthy } from '../config/database.js';
import { targetService } from '../services/targetService.js';
import { tcpServer } from '../transport/tcpServer.js';
import { socketServer } from '../sockets/socketServer.js';
import { SOCKET_EVENTS } from '../sockets/socketEvents.js';

export function getHealth(_req, res) {
  const dbOk = isDatabaseHealthy();
  const tcp = tcpServer.getStatus();
  res.status(dbOk ? 200 : 503).json({
    success: true,
    data: {
      status: dbOk ? 'ok' : 'degraded',
      version: '1.0.0',
      database: dbOk ? 'available' : 'unavailable',
      tcpListener: tcp,
      serverTime: new Date().toISOString(),
    },
  });
}

export function getSystemStatus(_req, res) {
  res.json({
    success: true,
    data: targetService.getSystemStatus(),
  });
}

export function getTargets(_req, res) {
  res.json({
    success: true,
    data: targetService.listTargets(),
  });
}

export function setSystemMode(req, res) {
  const { mode } = req.validatedBody;
  const nextStatus = targetService.setMode(mode);
  socketServer.emit(SOCKET_EVENTS.SYSTEM_STATUS, nextStatus);
  socketServer.emit(SOCKET_EVENTS.RECORDER_STATUS, {
    recordingState: nextStatus.recordingState,
    mode: nextStatus.mode,
    targetConnected: nextStatus.targetConnected,
  });
  res.json({
    success: true,
    data: nextStatus,
  });
}

export function getConnectionInfo(_req, res) {
  const status = targetService.getSystemStatus();
  const tcp = tcpServer.getStatus();
  res.json({
    success: true,
    data: {
      backendOnline: status.backendOnline,
      browserClients: status.browserClients,
      targetConnected: status.targetConnected,
      targetId: status.targetId,
      lastHeartbeat: status.lastHeartbeat,
      mode: status.mode,
      tcpIngestion: tcp,
    },
  });
}
