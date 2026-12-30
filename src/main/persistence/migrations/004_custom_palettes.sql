-- 004_custom_palettes.sql: up to three palettes of the user's own (0.3.0).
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
           ELSE 0
         END)
) STRICT;

INSERT INTO settings_new (key, value) SELECT key, value FROM settings WHERE key NOT LIKE 'custom%';

CREATE TABLE custom_palettes (
  slot  INTEGER PRIMARY KEY CHECK (slot BETWEEN 1 AND 3),
  name  TEXT    NOT NULL CHECK (trim(name) <> '' AND length(name) <= 20),
  base  INTEGER NOT NULL CHECK (base BETWEEN 0 AND 5),
  -- 0xRRGGBB, or -1 for the base's own colour.
  page  INTEGER NOT NULL CHECK (page  BETWEEN -1 AND 16777215),
  panel INTEGER NOT NULL CHECK (panel BETWEEN -1 AND 16777215),
  text  INTEGER NOT NULL CHECK (text  BETWEEN -1 AND 16777215),
  focus INTEGER NOT NULL CHECK (focus BETWEEN -1 AND 16777215),
  rest  INTEGER NOT NULL CHECK (rest  BETWEEN -1 AND 16777215)
) STRICT;

-- Colours changed before there were custom palettes become the first one.
INSERT INTO custom_palettes (slot, name, base, page, panel, text, focus, rest)
SELECT 1, 'Custom 1', palette, page, panel, text, focus, rest
FROM (SELECT max(value) FILTER (WHERE key = 'palette')      AS palette,
             max(value) FILTER (WHERE key = 'custom_page')  AS page,
             max(value) FILTER (WHERE key = 'custom_panel') AS panel,
             max(value) FILTER (WHERE key = 'custom_text')  AS text,
             max(value) FILTER (WHERE key = 'custom_focus') AS focus,
             max(value) FILTER (WHERE key = 'custom_break') AS rest
      FROM settings)
WHERE max(page, panel, text, focus, rest) >= 0;

UPDATE settings_new SET value = 101 WHERE key = 'palette' AND EXISTS (SELECT 1 FROM custom_palettes);

DROP TABLE settings;
ALTER TABLE settings_new RENAME TO settings;
