import http from 'node:http';
import env from './config/env.js';
import logger from './utils/logger.js';
import { initDatabase, closeDatabase } from './config/database.js';
import { createApp } from './app.js';
import { socketServer } from './sockets/socketServer.js';
import { SOCKET_EVENTS } from './sockets/socketEvents.js';
import { tcpServer } from './transport/tcpServer.js';
import { targetProtocol } from './transport/targetProtocol.js';
import { targetService } from './services/targetService.js';
import { ingestionService } from './services/ingestionService.js';
import { telemetryService } from './services/telemetryService.js';
import { incidentService } from './services/incidentService.js';
import { simulationService } from './services/simulationService.js';
import { recorderService } from './services/recorderService.js';

export function wireSubsystemCallbacks() {
  ingestionService.setCallbacks({
    onEventsBatch: (batch) => {
      socketServer.emit(SOCKET_EVENTS.EVENTS_BATCH, batch);
      // Emit individual event notifications only for critical/anomaly markers to avoid browser flooding
      for (const ev of batch.events) {
        if (
          ev.type === 'DEADLINE_VIOLATION' ||
          ev.type === 'INCIDENT_CAPTURED' ||
          ev.type === 'IPC_TIMEOUT'
        ) {
          socketServer.emit(SOCKET_EVENTS.EVENT_RECORDED, ev);
        }
      }
    },
    onTasksUpdate: (tasks) => {
      socketServer.emit(SOCKET_EVENTS.TASK_UPDATE, tasks);
    },
  });

  telemetryService.setOnBroadcast((telemetry) => {
    socketServer.emit(SOCKET_EVENTS.TELEMETRY_UPDATE, telemetry);
  });

  incidentService.setCallbacks({
    onIncidentDetected: (incident) => {
      socketServer.emit(SOCKET_EVENTS.INCIDENT_DETECTED, incident);
    },
    onIncidentUpdated: (incident) => {
      socketServer.emit(SOCKET_EVENTS.INCIDENT_UPDATED, incident);
    },
    onAnalysisCompleted: (payload) => {
      socketServer.emit(SOCKET_EVENTS.ANALYSIS_COMPLETED, payload);
    },
  });

  simulationService.setCallbacks({
    onFaultStarted: (payload) => {
      socketServer.emit(SOCKET_EVENTS.FAULT_STARTED, payload);
    },
    onFaultCompleted: (payload) => {
      socketServer.emit(SOCKET_EVENTS.FAULT_COMPLETED, payload);
    },
  });

  recorderService.setNativeCommandDispatcher((cmd) => targetProtocol.dispatchCommand(cmd));
  recorderService.setOnRecorderStatus((status) => {
    socketServer.emit(SOCKET_EVENTS.RECORDER_STATUS, status);
  });

  targetProtocol.setCallbacks({
    onTargetConnected: (status) => {
      socketServer.emit(SOCKET_EVENTS.TARGET_CONNECTED, status);
      socketServer.emit(SOCKET_EVENTS.SYSTEM_STATUS, status);
    },
    onCommandAck: (ack) => {
      socketServer.emit(SOCKET_EVENTS.COMMAND_ACK, ack);
    },
    onRecorderStatus: (status) => {
      socketServer.emit(SOCKET_EVENTS.RECORDER_STATUS, status);
    },
    onTargetError: (errPayload) => {
      socketServer.emit(SOCKET_EVENTS.ERROR_NOTIFICATION, errPayload);
    },
  });

  targetService.setOnTargetDisconnect((info) => {
    const status = targetService.getSystemStatus();
    socketServer.emit(SOCKET_EVENTS.TARGET_DISCONNECTED, info);
    socketServer.emit(SOCKET_EVENTS.SYSTEM_STATUS, status);
  });
}

export async function startServer({
  httpPort = env.PORT,
  httpHost = env.HOST,
  tcpEnabled = env.TCP_ENABLED,
  tcpPort = env.TCP_PORT,
  tcpHost = env.TCP_HOST,
  dbPath = env.RESOLVED_DATABASE_PATH,
  enableSimLoop = true,
} = {}) {
  initDatabase(dbPath);
  incidentService.syncCountersFromDb();
  wireSubsystemCallbacks();

  if (
    env.NODE_ENV !== 'test' &&
    (env.QNX_TARGET_TOKEN === 'replace_with_local_secret' ||
      env.CONTROL_API_TOKEN === 'replace_with_control_secret')
  ) {
    logger.warn(
      'Default placeholder security tokens detected; set strong QNX_TARGET_TOKEN and CONTROL_API_TOKEN before non-local deployment.'
    );
  }

  simulationService.initializeSeedData();

  const app = createApp();
  const httpServer = http.createServer(app);
  socketServer.attach(httpServer);

  if (tcpEnabled) {
    await tcpServer.start({ host: tcpHost, port: tcpPort });
  } else {
    logger.info('QNX TCP ingestion listener disabled by configuration (TCP_ENABLED=false)');
  }
  targetService.startHeartbeatMonitor();

  if (enableSimLoop) {
    simulationService.startLoop();
  }

  await new Promise((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(httpPort, httpHost, () => {
      httpServer.removeListener('error', reject);
      resolve();
    });
  });

  const addr = httpServer.address();
  logger.info('TimeVault RT backend started', {
    httpUrl: `http://${addr.address}:${addr.port}`,
    tcpAddress: tcpServer.getStatus(),
    mode: targetService.mode,
  });

  return {
    app,
    httpServer,
    async stop() {
      simulationService.stopLoop();
      targetService.stopHeartbeatMonitor();
      await socketServer.close();
      await tcpServer.close();
      await new Promise((resolve) => httpServer.close(() => resolve()));
      closeDatabase();
    },
  };
}

// Run directly when executed as entrypoint
const isDirectRun =
  process.argv[1] &&
  import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());

if (isDirectRun) {
  let runtime = null;
  startServer()
    .then((r) => {
      runtime = r;
    })
    .catch((err) => {
      logger.error('Failed to start TimeVault RT backend', { error: err.message });
      process.exit(1);
    });

  const shutdown = async (signal) => {
    logger.info(`Received ${signal}, shutting down gracefully...`);
    try {
      if (runtime) await runtime.stop();
      process.exit(0);
    } catch (err) {
      logger.error('Error during shutdown', { error: err.message });
      process.exit(1);
    }
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}
