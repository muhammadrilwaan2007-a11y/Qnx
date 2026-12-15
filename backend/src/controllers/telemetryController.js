import { telemetryService } from '../services/telemetryService.js';

export function getTelemetry(_req, res) {
  res.json({
    success: true,
    data: telemetryService.getCurrentTelemetry(),
  });
}

export function getTelemetryHistory(req, res) {
  const limit = Number.parseInt(req.query.limit || '60', 10);
  const safeLimit = Number.isFinite(limit) ? Math.min(240, Math.max(1, limit)) : 60;
  res.json({
    success: true,
    data: telemetryService.getHistory(safeLimit),
  });
}
