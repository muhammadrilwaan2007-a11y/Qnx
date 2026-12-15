import { incidentService } from '../services/incidentService.js';
import {
  buildCsvExport,
  buildJsonExport,
  buildReportData,
} from '../services/reportService.js';
import { targetService } from '../services/targetService.js';

export function exportIncident(req, res) {
  const incident = incidentService.getIncident(req.params.id);
  if (!incident) {
    return res.status(404).json({
      success: false,
      error: {
        code: 'UNKNOWN_INCIDENT',
        message: `Incident ${req.params.id} was not found.`,
      },
    });
  }

  const format = String(req.query.format || 'json').toLowerCase();
  const safeId = incident.id.replace(/[^A-Za-z0-9_-]/g, '');

  if (format === 'csv') {
    const csv = buildCsvExport(incident);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="timevault-${safeId}-events.csv"`
    );
    return res.send(csv);
  }

  if (format === 'json') {
    const payload = buildJsonExport(
      incident,
      targetService.getSystemStatus(),
      targetService.getTasks()
    );
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="timevault-${safeId}.json"`
    );
    return res.send(JSON.stringify(payload, null, 2));
  }

  return res.status(400).json({
    success: false,
    error: {
      code: 'UNSUPPORTED_FORMAT',
      message: `Unsupported export format "${format}". Use "json" or "csv".`,
    },
  });
}

export function getIncidentReport(req, res) {
  const incident = incidentService.getIncident(req.params.id);
  if (!incident) {
    return res.status(404).json({
      success: false,
      error: {
        code: 'UNKNOWN_INCIDENT',
        message: `Incident ${req.params.id} was not found.`,
      },
    });
  }

  const report = buildReportData(
    incident,
    targetService.getSystemStatus(),
    targetService.getTasks()
  );

  return res.json({
    success: true,
    data: report,
  });
}
