import { Server as SocketIOServer } from 'socket.io';
import env from '../config/env.js';
import logger from '../utils/logger.js';
import { SOCKET_EVENTS } from './socketEvents.js';
import { targetService } from '../services/targetService.js';
import { telemetryService } from '../services/telemetryService.js';
import { eventRepository } from '../repositories/eventRepository.js';

class SocketServerManager {
  constructor() {
    this.io = null;
  }

  attach(httpServer) {
    if (this.io) return this.io;

    this.io = new SocketIOServer(httpServer, {
      cors: {
        origin: env.ALLOWED_ORIGINS,
        methods: ['GET', 'POST', 'PATCH', 'DELETE'],
        credentials: true,
      },
      pingTimeout: 10000,
      pingInterval: 5000,
    });

    this.io.on('connection', (socket) => {
      targetService.setBrowserClients(this.io.engine.clientsCount);
      logger.debug('Browser Socket.IO client connected', {
        socketId: socket.id,
        clients: this.io.engine.clientsCount,
      });

      // Emit initial state snapshot on connect / reconnect
      const status = targetService.getSystemStatus();
      socket.emit(SOCKET_EVENTS.SYSTEM_STATUS, status);
      socket.emit(SOCKET_EVENTS.TELEMETRY_UPDATE, telemetryService.getCurrentTelemetry());
      socket.emit(SOCKET_EVENTS.TASK_UPDATE, targetService.getTasks());
      socket.emit(SOCKET_EVENTS.RECORDER_STATUS, {
        recordingState: status.recordingState,
        mode: status.mode,
        targetConnected: status.targetConnected,
      });

      const recentEvents = eventRepository.latestEvents(160);
      const recentIntervals = eventRepository.latestIntervals(120);
      if (recentEvents.length > 0) {
        socket.emit(SOCKET_EVENTS.EVENTS_BATCH, {
          events: recentEvents,
          intervals: recentIntervals,
          replayOnConnect: true,
        });
      }

      socket.on('disconnect', () => {
        if (this.io) {
          targetService.setBrowserClients(Math.max(0, this.io.engine.clientsCount - 1));
        }
      });
    });

    return this.io;
  }

  emit(eventName, payload) {
    if (!this.io) return;
    this.io.emit(eventName, payload);
  }

  close() {
    return new Promise((resolve) => {
      if (!this.io) {
        resolve();
        return;
      }
      this.io.close(() => {
        this.io = null;
        targetService.setBrowserClients(0);
        resolve();
      });
    });
  }
}

export const socketServer = new SocketServerManager();
