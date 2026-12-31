-- 006_tasks.sql: the to-do list, and focus time per task (0.5.0).

CREATE TABLE tasks (
  id          INTEGER PRIMARY KEY,
  -- Null for a task that is not a subtask. There is only one level.
  parent_id   INTEGER REFERENCES tasks (id),
  name        TEXT    NOT NULL CHECK (trim(name) <> '' AND length(name) <= 60),
  -- Assigned time, or null for none; for a subtask, null is a share of its parent's.
  minutes     INTEGER CHECK (minutes BETWEEN 1 AND 6000),
  -- Days of the week it comes back on: bit 0 is Sunday, 0 is never.
  repeat_days INTEGER NOT NULL DEFAULT 0 CHECK (repeat_days BETWEEN 0 AND 127),
  position    INTEGER NOT NULL,
  done_on     TEXT    CHECK (done_on IS NULL OR done_on IS date(done_on, '+0 days')),
  is_current  INTEGER NOT NULL DEFAULT 0 CHECK (is_current IN (0, 1)),
  -- Kept, so that the log can still name it.
  deleted     INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1)),
  CHECK (parent_id IS NULL OR repeat_days = 0)
) STRICT;
CREATE INDEX idx_tasks_parent ON tasks (parent_id);
CREATE UNIQUE INDEX idx_tasks_one_current ON tasks (is_current) WHERE is_current = 1;

-- Each session's focus time on each task. What no row covers was spent on no task.
CREATE TABLE task_times (
  session_id TEXT    NOT NULL REFERENCES sessions (id),
  task_id    INTEGER NOT NULL REFERENCES tasks (id),
  ms         INTEGER NOT NULL CHECK (ms > 0),
  PRIMARY KEY (session_id, task_id)
) STRICT;
CREATE INDEX idx_task_times_task ON task_times (task_id);

CREATE TRIGGER task_times_finished_insert BEFORE INSERT ON task_times
WHEN (SELECT status FROM sessions WHERE id = NEW.session_id) IN ('COMPLETED', 'ABANDONED')
BEGIN SELECT RAISE(ABORT, 'time in finished sessions is immutable'); END;
CREATE TRIGGER task_times_finished_update BEFORE UPDATE ON task_times
WHEN (SELECT status FROM sessions WHERE id = OLD.session_id) IN ('COMPLETED', 'ABANDONED')
BEGIN SELECT RAISE(ABORT, 'time in finished sessions is immutable'); END;
CREATE TRIGGER task_times_finished_delete BEFORE DELETE ON task_times
WHEN (SELECT status FROM sessions WHERE id = OLD.session_id) IN ('COMPLETED', 'ABANDONED')
BEGIN SELECT RAISE(ABORT, 'time in finished sessions is immutable'); END;
