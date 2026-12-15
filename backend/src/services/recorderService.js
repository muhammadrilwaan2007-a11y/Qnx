import { createCommandId } from '../utils/identifiers.js';
import { targetService } from './targetService.js';
import { simulationService } from './simulationService.js';

export class RecorderError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

class RecorderService {
  constructor() {
    this.nativeCommandDispatcher = null;
    this.onRecorderStatusCallback = null;
  }

  setNativeCommandDispatcher(fn) {
    this.nativeCommandDispatcher = fn;
  }

  setOnRecorderStatus(cb) {
    this.onRecorderStatusCallback = cb;
  }

  getStatus() {
    const status = targetService.getSystemStatus();
    return {
      mode: status.mode,
      recordingState: status.recordingState,
      targetConnected: status.targetConnected,
      targetId: status.targetId,
      sessionId: status.sessionId,
    };
  }

  async executeAction(action) {
    const status = targetService.getSystemStatus();
    const stateMap = {
      start_recording: 'recording',
      pause_recording: 'paused',
      stop_recording: 'stopped',
      reset_recording: 'recording',
    };

    if (status.mode === 'demo') {
      if (action === 'reset_recording') {
        simulationService.resetSimulation();
        targetService.setDemoRecordingState('recording');
      } else {
        targetService.setDemoRecordingState(stateMap[action]);
      }

      const nextStatus = this.getStatus();
      if (this.onRecorderStatusCallback) {
        this.onRecorderStatusCallback(nextStatus);
      }
      return {
        acknowledged: true,
        source: 'simulation',
        ...nextStatus,
      };
    }

    // Live QNX Mode: verify target connectivity and wait for native confirmation
    if (!status.targetConnected) {
      throw new RecorderError(
        'TARGET_DISCONNECTED',
        'Cannot control native recorder: no QNX target is connected.',
        503
      );
    }

    if (!this.nativeCommandDispatcher) {
      throw new RecorderError(
        'TRANSPORT_UNAVAILABLE',
        'Native TCP command dispatcher is not initialized.',
        503
      );
    }

    const commandId = createCommandId();
    const ack = await this.nativeCommandDispatcher({
      commandId,
      action,
      params: {},
    });

    if (!ack || ack.accepted === false) {
      throw new RecorderError(
        'COMMAND_REJECTED',
        ack?.message || `Native target rejected ${action}`,
        409
      );
    }

    const nextState = ack.recordingState || stateMap[action];
    targetService.setQnxRecordingState(nextState);
    const nextStatus = this.getStatus();
    if (this.onRecorderStatusCallback) {
      this.onRecorderStatusCallback(nextStatus);
    }

    return {
      acknowledged: true,
      commandId,
      source: 'qnx',
      ...nextStatus,
    };
  }

  async dispatchFaultCommand(action, params = {}) {
    const status = targetService.getSystemStatus();
    if (status.mode !== 'live') {
      throw new RecorderError(
        'MODE_MISMATCH',
        'Native fault dispatch requires Live QNX Mode.',
        409
      );
    }
    if (!status.targetConnected) {
      throw new RecorderError(
        'TARGET_DISCONNECTED',
        'The QNX target is not connected.',
        503
      );
    }
    if (!this.nativeCommandDispatcher) {
      throw new RecorderError(
        'TRANSPORT_UNAVAILABLE',
        'Native TCP command dispatcher is not initialized.',
        503
      );
    }

    const commandId = createCommandId();
    const ack = await this.nativeCommandDispatcher({
      commandId,
      action,
      params,
    });

    if (!ack || ack.accepted === false) {
      throw new RecorderError(
        'COMMAND_REJECTED',
        ack?.message || `Native target rejected ${action}`,
        409
      );
    }

    return {
      acknowledged: true,
      commandId,
      source: 'qnx',
      ...ack,
    };
  }
}

export const recorderService = new RecorderService();
