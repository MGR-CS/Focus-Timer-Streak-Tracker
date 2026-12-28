-- 002_sound_and_overlay.sql: settings for sounds and the time's-up window (0.2.0).
-- SQLite cannot change a CHECK, so the table is rebuilt and its rows copied.

CREATE TABLE settings_new (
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
           WHEN 'sound_volume'            THEN value BETWEEN 0 AND 100
           WHEN 'sound_muted'             THEN value IN (0, 1)
           WHEN 'sound_ends'              THEN value IN (0, 1)
           WHEN 'sound_almost_up'         THEN value IN (0, 1)
           WHEN 'sound_ticking'           THEN value IN (0, 1)
           WHEN 'sound_buttons'           THEN value IN (0, 1)
           WHEN 'overlay_enabled'         THEN value IN (0, 1)
           ELSE 0
         END)
) STRICT;

INSERT INTO settings_new (key, value) SELECT key, value FROM settings;

INSERT INTO settings_new (key, value) VALUES
  ('sound_volume',    50),
  ('sound_muted',      0),
  ('sound_ends',       1),  -- a session, break or cycle ends
  ('sound_almost_up',  1),  -- one minute left
  ('sound_ticking',    0),  -- every second while focusing
  ('sound_buttons',    0),  -- pointing at and pressing buttons
  ('overlay_enabled',  1);

DROP TABLE settings;
ALTER TABLE settings_new RENAME TO settings;
