import { closeSync, fsyncSync, openSync, renameSync, rmSync } from 'node:fs';
import Database from 'better-sqlite3';
import initial from './migrations/001_initial.sql?raw';
import soundAndOverlay from './migrations/002_sound_and_overlay.sql?raw';
import appearance from './migrations/003_appearance.sql?raw';
import customPalettes from './migrations/004_custom_palettes.sql?raw';
import pet from './migrations/005_pet.sql?raw';
import tasks from './migrations/006_tasks.sql?raw';
import endingSounds from './migrations/007_ending_sounds.sql?raw';

/** The SQL text of one migration. */
export type Migration = string;

/** In order. Add new ones at the end; never edit one that has been released. */
export const MIGRATIONS: readonly Migration[] = [initial, soundAndOverlay, appearance, customPalettes, pet, tasks, endingSounds];

/**
 * Opens the database file, creating or upgrading it as needed. Before an
 * upgrade the old data is copied to `<path>.backup-v<old version>`.
 * Throws if the file cannot be used safely.
 */
export function openDatabase(
  path: string,
  migrations: readonly Migration[] = MIGRATIONS,
  backupPrefix = `${path}.backup`,
): Database.Database {
  const db = new Database(path);
  try {
    db.pragma('journal_mode = WAL');
    db.pragma('synchronous = FULL'); // in WAL mode, NORMAL can lose recent commits on power loss
    db.pragma('foreign_keys = ON');
    db.pragma('busy_timeout = 2000');
    migrate(db, migrations, backupPrefix);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

/** PRAGMA user_version counts the migrations already applied. */
function migrate(db: Database.Database, migrations: readonly Migration[], backupPrefix: string): void {
  const applied = db.pragma('user_version', { simple: true }) as number;
  if (applied > migrations.length) {
    throw new Error('This database was created by a newer version of the app.');
  }
  if (applied > 0 && applied < migrations.length) backUp(db, `${backupPrefix}-v${applied}`);

  migrations.slice(applied).forEach((sql, index) => {
    db.transaction(() => {
      db.exec(sql);
      db.pragma(`user_version = ${applied + index + 1}`);
    })();
  });
}

/** Writes a complete copy, and puts it in place only once it is safely on disk. */
function backUp(db: Database.Database, target: string): void {
  const unfinished = `${target}.tmp`;
  rmSync(unfinished, { force: true });
  db.prepare('VACUUM INTO ?').run(unfinished);
  const file = openSync(unfinished, 'r+');
  try {
    fsyncSync(file);
  } finally {
    closeSync(file);
  }
  renameSync(unfinished, target);
}
