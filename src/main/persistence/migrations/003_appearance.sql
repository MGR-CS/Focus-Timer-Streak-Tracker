-- 003_appearance.sql: palette, custom colours and font (0.3.0).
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
           -- Place in PALETTE_IDS. A new palette needs a new migration.
           WHEN 'palette'                 THEN value BETWEEN 0 AND 5
           WHEN 'plain_font'              THEN value IN (0, 1)
           -- 0xRRGGBB, or -1 for the palette's own colour.
           WHEN 'custom_page'             THEN value BETWEEN -1 AND 16777215
           WHEN 'custom_panel'            THEN value BETWEEN -1 AND 16777215
           WHEN 'custom_text'             THEN value BETWEEN -1 AND 16777215
           WHEN 'custom_focus'            THEN value BETWEEN -1 AND 16777215
           WHEN 'custom_break'            THEN value BETWEEN -1 AND 16777215
           ELSE 0
         END)
) STRICT;

INSERT INTO settings_new (key, value) SELECT key, value FROM settings;

INSERT INTO settings_new (key, value) VALUES
  ('palette',       0),
  ('plain_font',    0),
  ('custom_page',  -1),
  ('custom_panel', -1),
  ('custom_text',  -1),
  ('custom_focus', -1),
  ('custom_break', -1);

DROP TABLE settings;
ALTER TABLE settings_new RENAME TO settings;
