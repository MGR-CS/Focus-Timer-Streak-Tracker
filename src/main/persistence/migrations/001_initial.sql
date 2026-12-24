-- 001_initial.sql: schema for sessions, daily_goals and settings.
-- The migration runner executes this in one transaction, then sets
-- PRAGMA user_version = 1. Connection PRAGMAs (WAL etc.) are set in code
-- because journal_mode cannot change inside a transaction.
-- All *_at columns are UTC: YYYY-MM-DDTHH:MM:SS.sssZ

-- One row per logical day: the goal that was in force on that day.
CREATE TABLE daily_goals (
  logical_date TEXT    PRIMARY KEY NOT NULL
                       -- '+0 days' normalises, so 2026-02-31 is rejected too
                       CHECK (logical_date IS date(logical_date, '+0 days')),
  goal_minutes INTEGER NOT NULL CHECK (goal_minutes BETWEEN 1 AND 1440)
) STRICT;

CREATE TABLE sessions (
  id                TEXT    PRIMARY KEY NOT NULL CHECK (length(id) = 36),
  -- Set once at start, never changed. The foreign key guarantees that every
  -- day with a session also has a goal snapshot.
  logical_date      TEXT    NOT NULL
                            REFERENCES daily_goals (logical_date) ON DELETE RESTRICT,
  -- Which run of sessions this belongs to, and its place in it (1, 2, 3...).
  -- Stored so "session 2 of 4" survives a restart.
  cycle_id          TEXT    NOT NULL CHECK (length(cycle_id) = 36),
  cycle_position    INTEGER NOT NULL CHECK (cycle_position >= 1),
  target_ms         INTEGER NOT NULL CHECK (target_ms > 0),
  elapsed_ms        INTEGER NOT NULL DEFAULT 0
                            CHECK (elapsed_ms BETWEEN 0 AND target_ms),
  -- Addition to the PRD: time this session contributes to its day, fixed when
  -- it ends, so toggling count_partial_abandoned cannot rewrite old streaks.
  credited_ms       INTEGER NOT NULL DEFAULT 0,
  -- IDLE means "no active session", so it is never stored.
  status            TEXT    NOT NULL
                            CHECK (status IN ('RUNNING','PAUSED','COMPLETED','ABANDONED')),
  started_at        TEXT    NOT NULL CHECK (started_at        LIKE '____-__-__T__:__:__.___Z'),
  last_heartbeat_at TEXT    NOT NULL CHECK (last_heartbeat_at LIKE '____-__-__T__:__:__.___Z'),
  completed_at      TEXT             CHECK (completed_at      LIKE '____-__-__T__:__:__.___Z'),

  UNIQUE (cycle_id, cycle_position),
  CHECK ((status = 'COMPLETED') = (completed_at IS NOT NULL)),
  CHECK (CASE status
           WHEN 'COMPLETED' THEN elapsed_ms = target_ms AND credited_ms = elapsed_ms
           WHEN 'ABANDONED' THEN credited_ms IN (0, elapsed_ms)
           ELSE credited_ms = 0
         END)
) STRICT;

CREATE INDEX idx_sessions_logical_date ON sessions (logical_date);

-- At most one active session can exist.
CREATE UNIQUE INDEX idx_sessions_one_active
  ON sessions ((1)) WHERE status IN ('RUNNING','PAUSED');

-- The log is append-only once a session has ended.
CREATE TRIGGER sessions_finished_are_immutable
BEFORE UPDATE ON sessions
WHEN OLD.status IN ('COMPLETED','ABANDONED')
BEGIN
  SELECT RAISE(ABORT, 'finished sessions are immutable');
END;

CREATE TRIGGER sessions_no_delete
BEFORE DELETE ON sessions
BEGIN
  SELECT RAISE(ABORT, 'sessions cannot be deleted');
END;

-- Progress never goes backwards, and identity columns never change.
CREATE TRIGGER sessions_guard_active_update
BEFORE UPDATE ON sessions
WHEN NEW.elapsed_ms < OLD.elapsed_ms
  OR NEW.id           IS NOT OLD.id
  OR NEW.logical_date IS NOT OLD.logical_date
  OR NEW.cycle_id     IS NOT OLD.cycle_id
  OR NEW.cycle_position IS NOT OLD.cycle_position
  OR NEW.target_ms    IS NOT OLD.target_ms
  OR NEW.started_at   IS NOT OLD.started_at
  OR (OLD.status = 'PAUSED' AND NEW.status = 'COMPLETED')
BEGIN
  SELECT RAISE(ABORT, 'illegal session update');
END;

-- Every setting is an integer; booleans are 0/1.
CREATE TABLE settings (
  key   TEXT    PRIMARY KEY NOT NULL,
  value INTEGER NOT NULL,
  CHECK (CASE key
           WHEN 'default_session_minutes' THEN value BETWEEN 1 AND 600
           WHEN 'breaks_enabled'          THEN value IN (0, 1)
           WHEN 'break_count'             THEN value BETWEEN 1 AND 20
           WHEN 'break_minutes'           THEN value BETWEEN 1 AND 120
           WHEN 'daily_goal_minutes'      THEN value BETWEEN 1 AND 1440
           WHEN 'day_start_minute'        THEN value BETWEEN 0 AND 1439
           WHEN 'count_partial_abandoned' THEN value IN (0, 1)
           ELSE 0
         END)
) STRICT;

INSERT INTO settings (key, value) VALUES
  ('default_session_minutes', 25),
  ('breaks_enabled',           1),
  ('break_count',              3),  -- 3 breaks sit between 4 sessions
  ('break_minutes',            5),
  ('daily_goal_minutes',      60),
  ('day_start_minute',         0),  -- minutes after midnight: 270 = 04:30
  ('count_partial_abandoned',  0);

-- Input for both the streak engine and the calendar. It holds only facts;
-- whether a day qualifies is decided in one place, the streak engine.
CREATE VIEW daily_log AS
SELECT g.logical_date,
       g.goal_minutes,
       COALESCE(SUM(s.credited_ms), 0) AS credited_ms,
       COUNT(s.id)                     AS session_count
FROM daily_goals g
LEFT JOIN sessions s ON s.logical_date = g.logical_date
GROUP BY g.logical_date;
