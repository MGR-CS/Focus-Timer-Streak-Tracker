-- 005_pet.sql: the dog and its days off (0.4.0).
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
           ELSE 0
         END)
) STRICT;

INSERT INTO settings_new (key, value) SELECT key, value FROM settings;
INSERT INTO settings_new (key, value) VALUES ('pet_visible', 1), ('holiday', 0);
DROP TABLE settings;
ALTER TABLE settings_new RENAME TO settings;

-- The newest is the current one. Its health is never stored: it follows from the log.
CREATE TABLE pets (
  id         INTEGER PRIMARY KEY,
  name       TEXT    NOT NULL CHECK (trim(name) <> '' AND length(name) <= 20),
  adopted_on TEXT    NOT NULL CHECK (adopted_on IS date(adopted_on, '+0 days'))
) STRICT;

-- Days on which the pet was on holiday or hidden. last_day is null while they last.
CREATE TABLE days_off (
  id        INTEGER PRIMARY KEY,
  first_day TEXT    NOT NULL CHECK (first_day IS date(first_day, '+0 days')),
  last_day  TEXT    CHECK (last_day IS NULL OR (last_day IS date(last_day, '+0 days') AND last_day >= first_day))
) STRICT;
CREATE UNIQUE INDEX one_open_days_off ON days_off (last_day IS NULL) WHERE last_day IS NULL;
