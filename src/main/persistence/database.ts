import Database from 'better-sqlite3';
import initial from './migrations/001_initial.sql?raw';

/** The SQL text of one migration. */
export type Migration = string;

/** In order. Add new ones at the end; never edit one that has been released. */
export const MIGRATIONS: readonly Migration[] = [initial];

/** Opens the database file, creating or upgrading it as needed. Throws if it cannot be used safely. */
export function openDatabase(path: string, migrations: readonly Migration[] = MIGRATIONS): Database.Database {
  const db = new Database(path);
  try {
    db.pragma('journal_mode = WAL');
    db.pragma('synchronous = FULL'); // in WAL mode, NORMAL can lose recent commits on power loss
    db.pragma('foreign_keys = ON');
    db.pragma('busy_timeout = 2000');
    migrate(db, migrations);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

/** PRAGMA user_version counts the migrations already applied. */
function migrate(db: Database.Database, migrations: readonly Migration[]): void {
  const applied = db.pragma('user_version', { simple: true }) as number;
  if (applied > migrations.length) {
    throw new Error('This database was created by a newer version of the app.');
  }
  migrations.slice(applied).forEach((sql, index) => {
    db.transaction(() => {
      db.exec(sql);
      db.pragma(`user_version = ${applied + index + 1}`);
    })();
  });
}
