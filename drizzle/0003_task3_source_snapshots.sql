ALTER TABLE materials ADD COLUMN source_snapshot_id TEXT REFERENCES provider_snapshots(id);
ALTER TABLE characters ADD COLUMN source_snapshot_id TEXT REFERENCES provider_snapshots(id);
ALTER TABLE weapons ADD COLUMN source_snapshot_id TEXT REFERENCES provider_snapshots(id);
ALTER TABLE requirement_sets ADD COLUMN source_snapshot_id TEXT REFERENCES provider_snapshots(id);
