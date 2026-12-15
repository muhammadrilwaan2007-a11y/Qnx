import { getDatabase } from '../config/database.js';

export class IncidentRepository {
  findAll({ source, faultType, severity, status, limit = 100, offset = 0 } = {}) {
    const db = getDatabase();
    const clauses = [];
    const params = [];

    if (source) {
      clauses.push('source = ?');
      params.push(source);
    }
    if (faultType) {
      clauses.push('fault_type = ?');
      params.push(faultType);
    }
    if (severity) {
      clauses.push('severity = ?');
      params.push(severity);
    }
    if (status) {
      clauses.push('investigation_status = ?');
      params.push(status);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const sql = `
      SELECT * FROM incidents
      ${where}
      ORDER BY captured_at DESC
      LIMIT ? OFFSET ?
    `;
    params.push(limit, offset);
    const rows = db.prepare(sql).all(...params);
    return rows.map((r) => this._hydrateRow(r));
  }

  findById(id) {
    const db = getDatabase();
    const row = db.prepare('SELECT * FROM incidents WHERE id = ?').get(id);
    return row ? this._hydrateRow(row) : null;
  }

  findByDedupeKey(sessionId, targetId, affectedTaskId, affectedJobId) {
    const db = getDatabase();
    const row = db
      .prepare(
        `SELECT * FROM incidents
         WHERE session_id = ? AND target_id = ? AND affected_task_id = ? AND COALESCE(affected_job_id, '') = COALESCE(?, '')`
      )
      .get(sessionId, targetId, affectedTaskId, affectedJobId ?? '');
    return row ? this._hydrateRow(row) : null;
  }

  listIds() {
    const db = getDatabase();
    return db
      .prepare('SELECT id FROM incidents')
      .all()
      .map((r) => r.id);
  }

  saveWithEvents(incident) {
    const db = getDatabase();
    const snapshotJson = JSON.stringify(incident);

    db.exec('BEGIN');
    try {
      this._ensureTargetAndSession(db, incident.targetId, incident.sessionId, incident.source);

      db.prepare(
        `INSERT INTO incidents (
          id, session_id, target_id, fault_type, severity,
          affected_task_id, affected_job_id, expected_deadline_us,
          actual_completion_us, overrun_us, captured_at, source,
          suspected_cause, investigation_status, notes, snapshot_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        incident.id,
        incident.sessionId,
        incident.targetId,
        incident.faultType,
        incident.severity,
        incident.affectedTaskId,
        incident.affectedJobId ?? null,
        incident.expectedDeadlineUs,
        incident.actualCompletionUs ?? null,
        incident.overrunUs ?? null,
        incident.capturedAt,
        incident.source,
        incident.suspectedCause,
        incident.investigationStatus,
        incident.notes || '',
        snapshotJson
      );

      const insertEventStmt = db.prepare(
        `INSERT OR IGNORE INTO incident_events (
          incident_id, event_id, sequence_number, task_id,
          timestamp_us, event_type, payload_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`
      );

      for (const ev of incident.events || []) {
        insertEventStmt.run(
          incident.id,
          ev.id,
          ev.sequenceNumber ?? 0,
          ev.taskId,
          ev.timestampUs,
          ev.type,
          JSON.stringify(ev)
        );
      }

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    return this.findById(incident.id);
  }

  updateSnapshot(incident) {
    const db = getDatabase();
    db.prepare(
      `UPDATE incidents SET
        severity = ?,
        actual_completion_us = ?,
        overrun_us = ?,
        suspected_cause = ?,
        investigation_status = ?,
        notes = ?,
        snapshot_json = ?
       WHERE id = ?`
    ).run(
      incident.severity,
      incident.actualCompletionUs ?? null,
      incident.overrunUs ?? null,
      incident.suspectedCause,
      incident.investigationStatus,
      incident.notes || '',
      JSON.stringify(incident),
      incident.id
    );
    return this.findById(incident.id);
  }

  updateFields(id, { notes, investigationStatus }) {
    const existing = this.findById(id);
    if (!existing) return null;

    const updated = {
      ...existing,
      ...(notes !== undefined ? { notes } : {}),
      ...(investigationStatus !== undefined ? { investigationStatus } : {}),
    };
    return this.updateSnapshot(updated);
  }

  deleteById(id) {
    const db = getDatabase();
    const res = db.prepare('DELETE FROM incidents WHERE id = ?').run(id);
    return res.changes > 0;
  }

  getEventsForIncident(incidentId) {
    const db = getDatabase();
    const rows = db
      .prepare(
        'SELECT payload_json FROM incident_events WHERE incident_id = ? ORDER BY timestamp_us ASC, id ASC'
      )
      .all(incidentId);
    return rows.map((r) => JSON.parse(r.payload_json));
  }

  _ensureTargetAndSession(db, targetId, sessionId, source) {
    const now = new Date().toISOString();
    db.prepare(
      `INSERT OR IGNORE INTO targets (target_id, os_version, architecture, created_at, last_seen_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(
      targetId,
      source === 'qnx' ? 'QNX Neutrino 8.0.0' : 'QNX 8.0 Simulated Model',
      'x86_64',
      now,
      now
    );

    db.prepare(
      `INSERT OR IGNORE INTO sessions (target_id, session_id, source, started_at, metadata_json)
       VALUES (?, ?, ?, ?, ?)`
    ).run(targetId, sessionId, source, now, '{}');
  }

  _hydrateRow(row) {
    const snapshot = JSON.parse(row.snapshot_json);
    return {
      ...snapshot,
      id: row.id,
      sessionId: row.session_id,
      targetId: row.target_id,
      faultType: row.fault_type,
      severity: row.severity,
      affectedTaskId: row.affected_task_id,
      affectedJobId: row.affected_job_id,
      expectedDeadlineUs: row.expected_deadline_us,
      actualCompletionUs: row.actual_completion_us,
      overrunUs: row.overrun_us,
      capturedAt: row.captured_at,
      source: row.source,
      suspectedCause: row.suspected_cause,
      investigationStatus: row.investigation_status,
      notes: row.notes,
    };
  }
}

export const incidentRepository = new IncidentRepository();
