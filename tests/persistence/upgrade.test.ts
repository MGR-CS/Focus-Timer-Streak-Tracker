import { copyFileSync, existsSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { expect, onTestFinished, test } from 'vitest';
import { MIGRATIONS } from '../../src/main/persistence/database.js';
import { SqliteRepository } from '../../src/main/persistence/sqliteRepository.js';
import { openForTest, tempDatabasePath } from './support/tempDatabase.js';

/** Made by the released 0.1.0 code: three days, changed settings, one session left paused. */
const RELEASED = fileURLToPath(new URL('./fixtures/v0.1.0.sqlite', import.meta.url));

function copyOfReleased(): string {
  const path = tempDatabasePath();
  copyFileSync(RELEASED, path);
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

test('upgrading from 0.1.0 keeps every session, goal and setting', () => {
  const path = copyOfReleased();
  const before = everything(look(copyOfReleased()));
  const db = openForTest(path);
  expect(db.pragma('user_version', { simple: true })).toBe(MIGRATIONS.length);
  expect(everything(db)).toEqual(before);
  expect(new SqliteRepository(db).loadSettings()).toEqual({
    // as the user had set them
    defaultSessionMinutes: 25,
    breaksEnabled: true,
    breakCount: 2,
    breakMinutes: 7,
    dailyGoalMinutes: 50,
    dayStartMinute: 270,
    countPartialAbandoned: false,
    // new in 0.2.0
    soundVolume: 50,
    soundMuted: false,
    soundEnds: true,
    soundAlmostUp: true,
    soundTicking: false,
    soundButtons: false,
    overlayEnabled: true,
  });
});

test('the old data is copied to a backup before anything changes', () => {
  const path = copyOfReleased();
  openForTest(path);
  const backup = look(`${path}.backup-v1`);
  expect(backup.pragma('user_version', { simple: true })).toBe(1);
  expect(backup.pragma('integrity_check', { simple: true })).toBe('ok');
  expect(everything(backup)).toEqual(everything(look(copyOfReleased())));
});

test('a backup left by an earlier attempt is replaced', () => {
  const path = copyOfReleased();
  writeFileSync(`${path}.backup-v1`, 'stale');
  openForTest(path);
  expect(everything(look(`${path}.backup-v1`))).toEqual(everything(look(copyOfReleased())));
});

test('if the backup cannot be made, the data is not touched', () => {
  const path = copyOfReleased();
  expect(() => openForTest(path, undefined, `${path}-no-such-folder/backup`)).toThrow();
  expect(look(path).pragma('user_version', { simple: true })).toBe(1);
});

test('new and already upgraded databases make no backup', () => {
  const path = tempDatabasePath();
  openForTest(path).close();
  openForTest(path);
  for (let version = 0; version <= MIGRATIONS.length; version++) {
    expect(existsSync(`${path}.backup-v${version}`)).toBe(false);
  }
});
