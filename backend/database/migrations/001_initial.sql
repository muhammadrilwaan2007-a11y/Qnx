-- TimeVault RT Initial SQLite Schema
-- Enables foreign keys and WAL mode via database connection pragmas

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS targets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  target_id TEXT NOT NULL UNIQUE,
  os_version TEXT,
  architecture TEXT,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  target_id TEXT NOT NULL,
  session_id TEXT NOT NULL UNIQUE,
  source TEXT NOT NULL CHECK (source IN ('qnx', 'simulation', 'imported')),
  started_at TEXT NOT NULL,
  ended_at TEXT,
  clock_frequency INTEGER,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  FOREIGN KEY (target_id) REFERENCES targets(target_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS incidents (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  target_id TEXT NOT NULL,
  fault_type TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  affected_task_id TEXT NOT NULL,
  affected_job_id TEXT,
  expected_deadline_us REAL NOT NULL,
  actual_completion_us REAL,
  overrun_us REAL,
  captured_at TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('qnx', 'simulation', 'imported')),
  suspected_cause TEXT NOT NULL,
  investigation_status TEXT NOT NULL DEFAULT 'open' CHECK (investigation_status IN ('open', 'investigating', 'reviewed', 'resolved')),
  notes TEXT NOT NULL DEFAULT '',
  snapshot_json TEXT NOT NULL,
  UNIQUE (session_id, target_id, affected_task_id, affected_job_id)
);

CREATE TABLE IF NOT EXISTS incident_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  incident_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  sequence_number INTEGER NOT NULL DEFAULT 0,
  task_id TEXT NOT NULL,
  timestamp_us REAL NOT NULL,
  event_type TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  FOREIGN KEY (incident_id) REFERENCES incidents(id) ON DELETE CASCADE,
  UNIQUE (incident_id, event_id)
);

CREATE TABLE IF NOT EXISTS reference_traces (
  id TEXT PRIMARY KEY,
  target_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  scenario TEXT NOT NULL,
  configuration_json TEXT NOT NULL DEFAULT '{}',
  trace_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('qnx', 'simulation', 'imported'))
);

CREATE INDEX IF NOT EXISTS idx_targets_last_seen ON targets(last_seen_at);
CREATE INDEX IF NOT EXISTS idx_sessions_target_id ON sessions(target_id);
CREATE INDEX IF NOT EXISTS idx_incidents_captured_at ON incidents(captured_at DESC);
CREATE INDEX IF NOT EXISTS idx_incidents_source ON incidents(source);
CREATE INDEX IF NOT EXISTS idx_incidents_fault_type ON incidents(fault_type);
CREATE INDEX IF NOT EXISTS idx_incident_events_incident_ts ON incident_events(incident_id, timestamp_us ASC);
CREATE INDEX IF NOT EXISTS idx_incident_events_task_id ON incident_events(task_id);
CREATE INDEX IF NOT EXISTS idx_reference_traces_scenario ON reference_traces(scenario, source);
