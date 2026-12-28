import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type Database from 'better-sqlite3';
import { onTestFinished } from 'vitest';
import { type Migration, openDatabase } from '../../../src/main/persistence/database.js';

/** Path for a database in a new folder that is removed when the test ends. */
export function tempDatabasePath(): string {
  const folder = mkdtempSync(join(tmpdir(), 'focus-timer-'));
  onTestFinished(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));
  return join(folder, 'test.db');
}

/** Opens a database that is closed, before its folder is removed, when the test ends. */
export function openForTest(
  path: string,
  migrations?: readonly Migration[],
  backupPrefix?: string,
): Database.Database {
  const db = openDatabase(path, migrations, backupPrefix);
  onTestFinished(() => {
    db.close();
  });
  return db;
}
