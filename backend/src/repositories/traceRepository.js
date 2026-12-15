import { getDatabase } from '../config/database.js';

export class TraceRepository {
  save(trace) {
    const db = getDatabase();
    db.prepare(
      `INSERT OR REPLACE INTO reference_traces (
        id, target_id, session_id, scenario, configuration_json, trace_json, created_at, source
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      trace.id,
      trace.targetId,
      trace.sessionId,
      trace.scenario,
      JSON.stringify(trace.configuration || {}),
      JSON.stringify(trace),
      trace.createdAt,
      trace.source
    );
    return this.findById(trace.id);
  }

  findAll({ source, scenario } = {}) {
    const db = getDatabase();
    const clauses = [];
    const params = [];
    if (source) {
      clauses.push('source = ?');
      params.push(source);
    }
    if (scenario) {
      clauses.push('scenario = ?');
      params.push(scenario);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = db
      .prepare(`SELECT trace_json FROM reference_traces ${where} ORDER BY created_at DESC`)
      .all(...params);
    return rows.map((r) => JSON.parse(r.trace_json));
  }

  findById(id) {
    const db = getDatabase();
    const row = db
      .prepare('SELECT trace_json FROM reference_traces WHERE id = ?')
      .get(id);
    return row ? JSON.parse(row.trace_json) : null;
  }

  findLatestCompatible(source) {
    const db = getDatabase();
    const row = db
      .prepare(
        `SELECT trace_json FROM reference_traces
         WHERE source = ?
         ORDER BY created_at DESC LIMIT 1`
      )
      .get(source);
    return row ? JSON.parse(row.trace_json) : null;
  }
}

export const traceRepository = new TraceRepository();
