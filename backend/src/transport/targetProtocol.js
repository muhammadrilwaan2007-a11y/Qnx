import crypto from 'node:crypto';
import env from '../config/env.js';
import {
  CommandAckPayloadSchema,
  HelloPayloadSchema,
  HeartbeatPayloadSchema,
  ProtocolEnvelopeSchema,
  RecorderStatusPayloadSchema,
  TargetTelemetryPayloadSchema,
} from '../schemas/protocolSchema.js';
import { IncidentSnapshotInputSchema } from '../schemas/incidentSchema.js';
import { targetService } from '../services/targetService.js';
import { ingestionService } from '../services/ingestionService.js';
import { telemetryService } from '../services/telemetryService.js';
import { incidentService } from '../services/incidentService.js';
import logger from '../utils/logger.js';

function constantTimeTokenMatch(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string') return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export class TargetProtocolHandler {
  constructor() {
    this.activeSocket = null;
    this.authenticatedTargetId = null;
    this.authenticatedSessionId = null;
    this.outboundSeq = 1;
    this.pendingCommands = new Map();
    this.onTargetConnected = null;
    this.onCommandAck = null;
    this.onRecorderStatus = null;
    this.onTargetError = null;
  }

  setCallbacks({ onTargetConnected, onCommandAck, onRecorderStatus, onTargetError }) {
    this.onTargetConnected = onTargetConnected;
    this.onCommandAck = onCommandAck;
    this.onRecorderStatus = onRecorderStatus;
    this.onTargetError = onTargetError;
  }

  attachSocket(_socket) {
    // Active socket binding is strictly deferred until hello authentication succeeds.
  }

  detachSocket(socket) {
    if (this.activeSocket === socket) {
      this.activeSocket = null;
      const wasAuthed = Boolean(this.authenticatedTargetId);
      this.authenticatedTargetId = null;
      this.authenticatedSessionId = null;
      for (const [cmdId, pending] of this.pendingCommands.entries()) {
        clearTimeout(pending.timer);
        pending.reject(new Error('Target disconnected before command acknowledgment'));
        this.pendingCommands.delete(cmdId);
      }
      if (wasAuthed) {
        targetService.markQnxDisconnected('SOCKET_CLOSED');
      }
    }
  }

  sendMessage(socket, message) {
    if (!socket || socket.destroyed) return false;
    const envelope = {
      protocolVersion: '1.0',
      targetId: this.authenticatedTargetId || 'HOST-BACKEND',
      sessionId: this.authenticatedSessionId || 'HOST',
      sequenceNumber: this.outboundSeq++,
      ...message,
    };
    socket.write(`${JSON.stringify(envelope)}\n`);
    return true;
  }

  dispatchCommand({ commandId, action, params = {} }, timeoutMs = 4000) {
    return new Promise((resolve, reject) => {
      if (!this.activeSocket || !this.authenticatedTargetId) {
        reject(new Error('No authenticated QNX target socket connected'));
        return;
      }

      const timer = setTimeout(() => {
        this.pendingCommands.delete(commandId);
        reject(new Error(`Native command ${action} (${commandId}) timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      this.pendingCommands.set(commandId, { resolve, reject, timer, action });

      this.sendMessage(this.activeSocket, {
        type: 'command',
        payload: {
          commandId,
          action,
          params,
        },
      });
    });
  }

  handleMessage(rawObj, socket, connectionState) {
    if (connectionState?.rejected) {
      return { ok: false, code: 'CONNECTION_REJECTED' };
    }

    const parsedEnv = ProtocolEnvelopeSchema.safeParse(rawObj);
    if (!parsedEnv.success) {
      this._sendError(socket, 'INVALID_ENVELOPE', 'Protocol envelope validation failed');
      return { ok: false, code: 'INVALID_ENVELOPE' };
    }

    const msg = parsedEnv.data;

    if (msg.type === 'hello') {
      if (connectionState.authenticated) {
        this._sendError(socket, 'ALREADY_AUTHENTICATED', 'Socket is already authenticated');
        return { ok: false, code: 'ALREADY_AUTHENTICATED' };
      }

      const helloParsed = HelloPayloadSchema.safeParse(msg.payload);
      if (!helloParsed.success) {
        this._sendError(socket, 'INVALID_HELLO', 'Invalid hello payload');
        return { ok: false, code: 'INVALID_HELLO' };
      }

      if (!constantTimeTokenMatch(helloParsed.data.token, env.QNX_TARGET_TOKEN)) {
        logger.warn('Rejected QNX target handshake: invalid auth token', {
          targetId: msg.targetId,
        });
        this._sendError(socket, 'UNAUTHORIZED_TARGET', 'Target authentication failed');
        connectionState.rejected = true;
        if (socket && typeof socket.end === 'function') {
          socket.end();
        }
        return { ok: false, code: 'UNAUTHORIZED_TARGET' };
      }

      if (this.activeSocket && this.activeSocket !== socket && !this.activeSocket.destroyed) {
        logger.warn('Rejected concurrent QNX target connection: active target already connected', {
          activeTargetId: this.authenticatedTargetId,
          incomingTargetId: msg.targetId,
        });
        this._sendError(
          socket,
          'TARGET_ALREADY_CONNECTED',
          `Target ${this.authenticatedTargetId} is already connected. Disconnect existing target before reconnecting.`
        );
        connectionState.rejected = true;
        if (socket && typeof socket.end === 'function') {
          socket.end();
        }
        return { ok: false, code: 'TARGET_ALREADY_CONNECTED' };
      }

      connectionState.authenticated = true;
      connectionState.targetId = msg.targetId;
      connectionState.sessionId = msg.sessionId;
      this.activeSocket = socket;
      this.authenticatedTargetId = msg.targetId;
      this.authenticatedSessionId = msg.sessionId;

      const status = targetService.registerQnxHello({
        targetId: msg.targetId,
        sessionId: msg.sessionId,
        osVersion: helloParsed.data.osVersion,
        architecture: helloParsed.data.architecture,
        clockFrequency: helloParsed.data.clockFrequency,
        bufferCapacity: helloParsed.data.bufferCapacity,
        capabilities: helloParsed.data.capabilities,
        tasks: helloParsed.data.tasks,
      });

      this.sendMessage(socket, {
        type: 'command_ack',
        payload: {
          commandId: 'HELLO',
          accepted: true,
          message: 'Handshake authenticated',
        },
      });

      if (this.onTargetConnected) {
        this.onTargetConnected(status);
      }

      return { ok: true, type: 'hello' };
    }

    if (!connectionState.authenticated) {
      this._sendError(socket, 'UNAUTHENTICATED', 'Target must complete hello handshake first');
      return { ok: false, code: 'UNAUTHENTICATED' };
    }

    if (msg.type === 'heartbeat') {
      const hb = HeartbeatPayloadSchema.safeParse(msg.payload);
      targetService.recordQnxHeartbeat(hb.success ? hb.data : {});
      return { ok: true, type: 'heartbeat' };
    }

    if (msg.type === 'event_batch') {
      const rawEvents = Array.isArray(msg.payload.events) ? msg.payload.events : [];
      if (rawEvents.length > 512) {
        this._sendError(socket, 'BATCH_TOO_LARGE', 'Event batch exceeds maximum 512 events per frame');
        return { ok: false, code: 'BATCH_TOO_LARGE' };
      }
      const res = ingestionService.ingestBatch(rawEvents, {
        source: 'qnx',
        sessionId: msg.sessionId,
        targetId: msg.targetId,
        suppressAutoIncident: msg.payload.nativeDeadlineDetection === true,
      });
      targetService.recordQnxHeartbeat();
      return { ok: true, type: 'event_batch', ...res };
    }

    if (msg.type === 'telemetry') {
      const telParsed = TargetTelemetryPayloadSchema.safeParse(msg.payload);
      if (!telParsed.success) {
        this._sendError(socket, 'INVALID_TELEMETRY', 'Telemetry payload validation failed');
        return { ok: false, code: 'INVALID_TELEMETRY' };
      }
      telemetryService.updateFromTargetTelemetry(telParsed.data);
      targetService.recordQnxHeartbeat();
      telemetryService.recordAndMaybeBroadcast(env.TELEMETRY_INTERVAL_MS);
      return { ok: true, type: 'telemetry' };
    }

    if (msg.type === 'incident') {
      const incParsed = IncidentSnapshotInputSchema.safeParse({
        ...msg.payload,
        sessionId: msg.payload.sessionId || msg.sessionId,
        targetId: msg.payload.targetId || msg.targetId,
        source: 'qnx',
      });
      if (!incParsed.success) {
        this._sendError(socket, 'INVALID_INCIDENT', 'Incident snapshot validation failed');
        return { ok: false, code: 'INVALID_INCIDENT' };
      }
      const created = incidentService.createIncident(incParsed.data);
      targetService.recordQnxHeartbeat();
      return { ok: true, type: 'incident', incident: created.incident };
    }

    if (msg.type === 'recorder_status') {
      const recParsed = RecorderStatusPayloadSchema.safeParse(msg.payload);
      if (!recParsed.success) {
        this._sendError(socket, 'INVALID_RECORDER_STATUS', 'Recorder status payload validation failed');
        return { ok: false, code: 'INVALID_RECORDER_STATUS' };
      }
      targetService.setQnxRecordingState(recParsed.data.recordingState);
      if (this.onRecorderStatus) {
        this.onRecorderStatus(targetService.getSystemStatus());
      }
      return { ok: true, type: 'recorder_status' };
    }

    if (msg.type === 'command_ack') {
      const ackParsed = CommandAckPayloadSchema.safeParse(msg.payload);
      if (!ackParsed.success) {
        this._sendError(socket, 'INVALID_COMMAND_ACK', 'Command ack payload validation failed');
        return { ok: false, code: 'INVALID_COMMAND_ACK' };
      }
      const ack = ackParsed.data;
      const pending = this.pendingCommands.get(ack.commandId);
      if (pending) {
        clearTimeout(pending.timer);
        this.pendingCommands.delete(ack.commandId);
        pending.resolve(ack);
      }
      if (this.onCommandAck) {
        this.onCommandAck(ack);
      }
      return { ok: true, type: 'command_ack' };
    }

    if (msg.type === 'error') {
      logger.warn('Native QNX engine reported error', {
        targetId: msg.targetId,
        payload: msg.payload,
      });
      if (this.onTargetError) {
        this.onTargetError({
          targetId: msg.targetId,
          ...msg.payload,
        });
      }
      return { ok: true, type: 'error' };
    }

    return { ok: true, type: msg.type };
  }

  _sendError(socket, code, message) {
    if (!socket || socket.destroyed) return;
    this.sendMessage(socket, {
      type: 'error',
      payload: { code, message },
    });
  }
}

export const targetProtocol = new TargetProtocolHandler();
