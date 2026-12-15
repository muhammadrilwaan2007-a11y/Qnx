import { simulationService } from '../services/simulationService.js';
import { targetService } from '../services/targetService.js';
import { recorderService, RecorderError } from '../services/recorderService.js';

const FAULT_SCENARIOS = [
  {
    id: 'priority_inversion',
    title: 'Priority Inversion',
    description:
      'Low-priority thread acquires shared mutex while medium-priority workload preempts it, blocking high-priority thread.',
    supportedOnQnx: true,
  },
  {
    id: 'cpu_overload',
    title: 'CPU Contention',
    description:
      'Competing bounded workloads contend for CPU scheduling bandwidth against target periodic task.',
    supportedOnQnx: true,
  },
  {
    id: 'ipc_timeout',
    title: 'IPC Timeout',
    description:
      'Instrumented MsgSend/MsgReceive server introduces controlled reply delay relative to TimerTimeout() bound.',
    supportedOnQnx: true,
  },
  {
    id: 'execution_delay',
    title: 'Task Execution Delay',
    description:
      'Bounded processing delay injected into target task to measure completion time against absolute deadline.',
    supportedOnQnx: true,
  },
];

export function listScenarios(_req, res) {
  res.json({
    success: true,
    data: FAULT_SCENARIOS,
  });
}

export function getFaultStatus(_req, res) {
  const status = targetService.getSystemStatus();
  res.json({
    success: true,
    data: {
      mode: status.mode,
      targetConnected: status.targetConnected,
      ...simulationService.lastFaultState,
    },
  });
}

export async function injectFault(req, res, next) {
  try {
    const { config, authorizedApp, confirmed } = req.validatedBody;
    if (!confirmed) {
      return res.status(400).json({
        success: false,
        error: {
          code: 'CONFIRMATION_REQUIRED',
          message: 'Fault injection requires explicit confirmation.',
        },
      });
    }

    const status = targetService.getSystemStatus();
    if (status.mode === 'demo') {
      const result = simulationService.injectFault(config);
      return res.json({
        success: true,
        data: {
          source: 'simulation',
          authorizedApp,
          violated: result.violated,
          incident: result.incident,
          telemetry: result.telemetry,
          events: result.scenario.events,
          intervals: result.scenario.intervals,
          windowStartUs: result.scenario.windowStartUs,
          windowEndUs: result.scenario.windowEndUs,
        },
      });
    }

    // Live QNX Mode
    const ack = await recorderService.dispatchFaultCommand('inject_fault', {
      authorizedApp,
      config,
    });
    return res.json({
      success: true,
      data: {
        source: 'qnx',
        authorizedApp,
        ...ack,
      },
    });
  } catch (err) {
    if (err instanceof RecorderError) {
      return res.status(err.status).json({
        success: false,
        error: {
          code: err.code,
          message: err.message,
        },
      });
    }
    return next(err);
  }
}

export async function resetFaults(_req, res, next) {
  try {
    const status = targetService.getSystemStatus();
    if (status.mode === 'demo') {
      const resetRes = simulationService.resetSimulation();
      return res.json({
        success: true,
        data: {
          source: 'simulation',
          ...resetRes,
        },
      });
    }

    const ack = await recorderService.dispatchFaultCommand('reset_fault', {});
    return res.json({
      success: true,
      data: {
        source: 'qnx',
        ...ack,
      },
    });
  } catch (err) {
    if (err instanceof RecorderError) {
      return res.status(err.status).json({
        success: false,
        error: {
          code: err.code,
          message: err.message,
        },
      });
    }
    return next(err);
  }
}
