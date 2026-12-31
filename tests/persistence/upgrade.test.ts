import { copyFileSync, existsSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { describe, expect, onTestFinished, test } from 'vitest';
import { DEFAULT_SETTINGS } from '../../src/core/settings/settings.js';
import { MIGRATIONS } from '../../src/main/persistence/database.js';
import { SqliteRepository } from '../../src/main/persistence/sqliteRepository.js';
import { openForTest, tempDatabasePath } from './support/tempDatabase.js';

/** Databases made by the released code, each with changed settings and one session left paused. */
const RELEASES = [
  { release: '0.1.0', version: 1, changed: { breakCount: 2, breakMinutes: 7, dailyGoalMinutes: 50, dayStartMinute: 270 } },
  {
    release: '0.2.0',
    version: 2,
    changed: { dailyGoalMinutes: 50, soundVolume: 80, soundMuted: true, soundTicking: true, overlayEnabled: false },
  },
  {
    // Colours could be changed, but not yet kept as palettes: they become the first one.
    release: '0.3.0-before-custom-palettes',
    version: 3,
    changed: {
      dailyGoalMinutes: 50,
      plainFont: true,
      palette: 'custom1',
      customPalettes: {
        custom1: { name: 'Custom 1', base: 'retro', page: 0, panel: -1, text: -1, focus: 0xe08030, rest: -1 },
        custom2: null,
        custom3: null,
      },
    },
  },
  {
    release: '0.3.0',
    version: 4,
    changed: {
      dailyGoalMinutes: 50,
      plainFont: true,
      palette: 'custom2',
      customPalettes: {
        custom1: null,
        custom2: { name: 'Orange tea', base: 'dark', page: -1, panel: -1, text: -1, focus: 0xe08030, rest: -1 },
        custom3: null,
      },
    },
  },
  { release: '0.4.0', version: 5, changed: { dailyGoalMinutes: 50, holiday: true } },
  { release: '0.5.0', version: 6, changed: { dailyGoalMinutes: 50, soundVolume: 80, palette: 'retro' } },
];

function copyOf(release: string): string {
  const path = tempDatabasePath();
  copyFileSync(fileURLToPath(new URL(`./fixtures/v${release}.sqlite`, import.meta.url)), path);
  return path;
}

/** Opens a file as it is, without upgrading it. */
function look(path: string): Database.Database {
  const db = new Database(path);
  onTestFinished(() => {
    db.close();
  });
  return db;
}

const everything = (db: Database.Database): unknown => ({
  sessions: db.prepare('SELECT * FROM sessions ORDER BY rowid').all(),
  goals: db.prepare('SELECT * FROM daily_goals ORDER BY logical_date').all(),
});

describe.each(RELEASES)('upgrading from $release', ({ release, version, changed }) => {
  test('keeps every session, goal and setting; new settings get their defaults', () => {
    const before = everything(look(copyOf(release)));
    const db = openForTest(copyOf(release));
    expect(db.pragma('user_version', { simple: true })).toBe(MIGRATIONS.length);
    expect(everything(db)).toEqual(before);
    expect(new SqliteRepository(db).loadSettings()).toEqual({ ...DEFAULT_SETTINGS, ...changed });
  });

  test('copies the old data to a backup before anything changes', () => {
    const path = copyOf(release);
    openForTest(path);
    const backup = look(`${path}.backup-v${version}`);
    expect(backup.pragma('user_version', { simple: true })).toBe(version);
    expect(backup.pragma('integrity_check', { simple: true })).toBe('ok');
    expect(everything(backup)).toEqual(everything(look(copyOf(release))));
  });

  test('replaces a backup left by an earlier attempt', () => {
    const path = copyOf(release);
    writeFileSync(`${path}.backup-v${version}`, 'stale');
    openForTest(path);
    expect(everything(look(`${path}.backup-v${version}`))).toEqual(everything(look(copyOf(release))));
  });

  test('does not touch the data if the backup cannot be made', () => {
    const path = copyOf(release);
    expect(() => openForTest(path, undefined, `${path}-no-such-folder/backup`)).toThrow();
    expect(look(path).pragma('user_version', { simple: true })).toBe(version);
  });
});

test('a palette whose colours were not changed stays chosen as it was', () => {
  const path = copyOf('0.3.0-before-custom-palettes');
  const before = new Database(path);
  before.exec(`UPDATE settings SET value = -1 WHERE key LIKE 'custom%'`);
  before.close();
  const { palette, customPalettes } = new SqliteRepository(openForTest(path)).loadSettings();
  expect([palette, customPalettes]).toEqual(['retro', DEFAULT_SETTINGS.customPalettes]);
});

test('new and already upgraded databases make no backup', () => {
  const path = tempDatabasePath();
  openForTest(path).close();
  openForTest(path);
  for (let version = 0; version <= MIGRATIONS.length; version++) {
    expect(existsSync(`${path}.backup-v${version}`)).toBe(false);
  }
});
