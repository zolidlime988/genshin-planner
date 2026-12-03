ALTER TABLE character_plans ADD COLUMN started_at TEXT;
ALTER TABLE character_plans ADD COLUMN completed_at TEXT;
ALTER TABLE character_plans ADD COLUMN completion_snapshot TEXT;
ALTER TABLE queues ADD COLUMN revision INTEGER NOT NULL DEFAULT 0;

-- A stale confirmation must roll back the whole D1 batch, including weapon updates.
CREATE TRIGGER check_queue_revision BEFORE UPDATE OF revision ON queues
WHEN NEW.revision != OLD.revision + 1
BEGIN
  SELECT RAISE(ABORT, 'STALE_PLANNER_REVISION');
END;

-- Preserve today's spend and weekly claims even if a plan is later removed.
CREATE TABLE daily_task_checks (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game_day TEXT NOT NULL,
  task_id TEXT NOT NULL,
  task TEXT NOT NULL,
  PRIMARY KEY (user_id, game_day, task_id)
);
