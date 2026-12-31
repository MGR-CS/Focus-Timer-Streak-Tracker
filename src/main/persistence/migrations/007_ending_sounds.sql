-- 007_ending_sounds.sql: which sound plays at the end of a session or break (0.6.0).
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
           -- Place in PALETTE_IDS, or 100 + slot. A new palette needs a new migration.
           WHEN 'palette'                 THEN value BETWEEN 0 AND 5 OR value BETWEEN 101 AND 103
           WHEN 'plain_font'              THEN value IN (0, 1)
           WHEN 'pet_visible'             THEN value IN (0, 1)
           WHEN 'holiday'                 THEN value IN (0, 1)
           -- Place in SOUND_IDS. A new sound needs a new migration.
           WHEN 'session_sound'           THEN value BETWEEN 0 AND 8
           WHEN 'break_sound'             THEN value BETWEEN 0 AND 8
           ELSE 0
         END)
) STRICT;

INSERT INTO settings_new (key, value) SELECT key, value FROM settings;
INSERT INTO settings_new (key, value) VALUES ('session_sound', 0), ('break_sound', 0);
DROP TABLE settings;
ALTER TABLE settings_new RENAME TO settings;
