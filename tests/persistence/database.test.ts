import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { SETTING_LIMITS } from '../../src/core/settings/settings.js';
import { MIGRATIONS } from '../../src/main/persistence/database.js';
import { openForTest, tempDatabasePath } from './support/tempDatabase.js';

describe('openDatabase', () => {
  test('uses WAL, full syncing and foreign keys', () => {
    const db = openForTest(tempDatabasePath());
    expect(db.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(db.pragma('synchronous', { simple: true })).toBe(2); // FULL
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
  });

  test('creates the schema once; reopening keeps the data', () => {
    const path = tempDatabasePath();
    const first = openForTest(path);
    first.exec("INSERT INTO daily_goals VALUES ('2026-12-24', 45)");
    first.close();
    const again = openForTest(path);
    expect(again.pragma('user_version', { simple: true })).toBe(MIGRATIONS.length);
    expect(again.prepare('SELECT goal_minutes FROM daily_goals').pluck().get()).toBe(45);
  });

  test('an existing database gets only the migrations it lacks', () => {
    const path = tempDatabasePath();
    openForTest(path, ['CREATE TABLE a (x)']).close();
    const db = openForTest(path, ['CREATE TABLE a (x)', 'CREATE TABLE b (x)']);
    expect(db.pragma('user_version', { simple: true })).toBe(2);
    expect(db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").pluck().all()).toEqual(['a', 'b']);
  });

  test('a migration that fails leaves the database as it was', () => {
    const path = tempDatabasePath();
    openForTest(path, ['CREATE TABLE a (x)']).close();
    expect(() => openForTest(path, ['CREATE TABLE a (x)', 'CREATE TABLE b (x); nonsense;'])).toThrow();
    const db = openForTest(path, ['CREATE TABLE a (x)']);
    expect(db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").pluck().all()).toEqual(['a']);
  });

  test('a database from a newer version of the app is refused', () => {
    const path = tempDatabasePath();
    const db = openForTest(path);
    db.pragma('user_version = 99');
    db.close();
    expect(() => openForTest(path)).toThrow('newer version');
  });

  test('a file that is not a database is refused and left untouched', () => {
    const path = tempDatabasePath();
    const text = 'not a database, but maybe precious '.repeat(50);
    writeFileSync(path, text);
    expect(() => openForTest(path)).toThrow('not a database');
    expect(readFileSync(path, 'utf8')).toBe(text);
  });
});

describe('the schema refuses bad data even if the code has a bug', () => {
  const T = '2026-12-24T01:00:00.000Z';
  const ID = '1'.repeat(36);

  function withSession() {
    const db = openForTest(tempDatabasePath());
    db.exec(`INSERT INTO daily_goals VALUES ('2026-12-24', 60), ('2026-12-25', 60);
             INSERT INTO sessions (id, logical_date, cycle_id, cycle_position, target_ms, elapsed_ms, status, started_at, last_heartbeat_at)
             VALUES ('${ID}', '2026-12-24', '${ID}', 1, 60000, 5000, 'RUNNING', '${T}', '${T}')`);
    return db;
  }
  const complete = `UPDATE sessions SET status = 'COMPLETED', elapsed_ms = 60000, credited_ms = 60000, completed_at = '${T}'`;

  test.each([
    ['an impossible date', "INSERT INTO daily_goals VALUES ('2026-02-31', 60)", 'CHECK constraint failed: logical_date'],
    ['elapsed time falling', 'UPDATE sessions SET elapsed_ms = 4999', 'illegal session update'],
    ['elapsed time past the target', 'UPDATE sessions SET elapsed_ms = 60001', 'CHECK constraint failed: elapsed_ms'],
    ['fractional milliseconds', 'UPDATE sessions SET elapsed_ms = 5000.5', 'cannot store REAL value'],
    ['moving a session to another day', "UPDATE sessions SET logical_date = '2026-12-25'", 'illegal session update'],
    ['credit before the end', 'UPDATE sessions SET credited_ms = 5000', 'CHECK constraint failed: CASE status'],
    ['completing early', `UPDATE sessions SET status = 'COMPLETED', credited_ms = 5000, completed_at = '${T}'`, 'CHECK constraint failed: CASE status'],
    ['deleting a session', 'DELETE FROM sessions', 'sessions cannot be deleted'],
    ['deleting a day that has sessions', "DELETE FROM daily_goals WHERE logical_date = '2026-12-24'", 'FOREIGN KEY constraint failed'],
    [
      'a second active session',
      `INSERT INTO sessions (id, logical_date, cycle_id, cycle_position, target_ms, status, started_at, last_heartbeat_at)
       VALUES ('${'2'.repeat(36)}', '2026-12-24', '${ID}', 2, 60000, 'PAUSED', '${T}', '${T}')`,
      'UNIQUE constraint failed',
    ],
    ['editing a finished session', `${complete}; UPDATE sessions SET status = 'PAUSED'`, 'finished sessions are immutable'],
    ['completing straight from PAUSED', `UPDATE sessions SET status = 'PAUSED'; ${complete}`, 'illegal session update'],
  ])('%s', (_name, sql, message) => {
    const db = withSession();
    expect(() => db.exec(sql)).toThrow(message);
  });

  test('setting limits are the same in the code and in the schema', () => {
    const db = openForTest(tempDatabasePath());
    const set = db.prepare('UPDATE settings SET value = ? WHERE key = ?');
    for (const [name, { min, max }] of Object.entries(SETTING_LIMITS)) {
      const key = name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
      expect(set.run(min, key).changes).toBe(1);
      expect(set.run(max, key).changes).toBe(1);
      expect(() => set.run(min - 1, key)).toThrow();
      expect(() => set.run(max + 1, key)).toThrow();
    }
  });
});
