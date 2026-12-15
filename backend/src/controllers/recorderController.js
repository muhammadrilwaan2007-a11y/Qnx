import { recorderService, RecorderError } from '../services/recorderService.js';

export function getRecorderStatus(_req, res) {
  res.json({
    success: true,
    data: recorderService.getStatus(),
  });
}

async function handleAction(action, res, next) {
  try {
    const result = await recorderService.executeAction(action);
    return res.json({
      success: true,
      data: result,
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

export function startRecorder(_req, res, next) {
  return handleAction('start_recording', res, next);
}

export function pauseRecorder(_req, res, next) {
  return handleAction('pause_recording', res, next);
}

export function stopRecorder(_req, res, next) {
  return handleAction('stop_recording', res, next);
}

export function resetRecorder(_req, res, next) {
  return handleAction('reset_recording', res, next);
}
