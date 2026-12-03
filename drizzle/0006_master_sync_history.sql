CREATE TABLE master_sync_runs (
  id TEXT PRIMARY KEY,
  trigger TEXT NOT NULL CHECK (trigger IN ('manual','scheduled')),
  origin TEXT NOT NULL CHECK (origin IN ('settings','cron','cli')),
  status TEXT NOT NULL CHECK (status IN ('queued','running','succeeded','failed')),
  result TEXT CHECK (result IN ('updated','unchanged','error')),
  stage TEXT NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  touched_at TEXT NOT NULL,
  live_version TEXT,
  prerelease_version TEXT,
  summary TEXT NOT NULL DEFAULT '[]',
  error TEXT
);
CREATE UNIQUE INDEX master_sync_one_active ON master_sync_runs ((1)) WHERE status IN ('queued','running');
CREATE INDEX master_sync_newest ON master_sync_runs (started_at DESC, id DESC);

CREATE TABLE master_sync_stage (
  run_id TEXT NOT NULL REFERENCES master_sync_runs(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  name TEXT NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (run_id,kind,entity_id)
);

-- If the run lost its lease, abort the entire activation batch before writing any master rows.
CREATE TRIGGER master_sync_activation_guard BEFORE UPDATE OF stage ON master_sync_runs
WHEN NEW.stage='Activating' AND OLD.status!='running'
BEGIN
  SELECT RAISE(ABORT,'Master sync is no longer active');
END;
