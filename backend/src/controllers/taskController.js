import { targetService } from '../services/targetService.js';

export function getTasks(_req, res) {
  res.json({
    success: true,
    data: targetService.getTasks(),
  });
}

export function getTaskById(req, res) {
  const task = targetService.getTaskById(req.params.taskId);
  if (!task) {
    return res.status(404).json({
      success: false,
      error: {
        code: 'UNKNOWN_TASK',
        message: `Task ${req.params.taskId} was not found.`,
      },
    });
  }
  return res.json({
    success: true,
    data: task,
  });
}
