import type Database from 'better-sqlite3';
import type { LogicalDate, Settings, TimerState } from '../../../src/core/types.js';
import { SqliteRepository } from '../../../src/main/persistence/sqliteRepository.js';
import type { Row, TestRepository } from '../../core/support/testRepository.js';
import { openForTest, tempDatabasePath } from './tempDatabase.js';

/** The real repository on a real file, with a window for the tests to look through. */
export class SqliteTestRepository implements TestRepository {
  readonly failureMessage = 'attempt to write a readonly database';
  saves = 0;

  private readonly path = tempDatabasePath();
  private db: Database.Database;
  private real: SqliteRepository;

  constructor(settings: Partial<Settings>) {
    [this.db, this.real] = this.open();
    this.real.saveSettings({ ...this.real.loadSettings(), ...settings }, '1970-01-01');
    this.db.exec('DELETE FROM daily_goals'); // left by a changed goal in the line above
  }

  private open(): [Database.Database, SqliteRepository] {
    const db = openForTest(this.path);
    db.pragma('synchronous = OFF'); // these tests check behaviour, not power loss
    return [db, new SqliteRepository(db)];
  }

  reopen(): void {
    this.db.close();
    [this.db, this.real] = this.open();
  }

  /** SQLite itself refuses the writes, so the real error path is exercised. */
  set failing(on: boolean) {
    this.db.pragma(`query_only = ${on ? 'ON' : 'OFF'}`);
  }

  get failing(): boolean {
    return this.db.pragma('query_only', { simple: true }) === 1;
  }

  get rows(): readonly Row[] {
    const rows = this.db.prepare('SELECT * FROM sessions ORDER BY rowid').all() as Record<string, never>[];
    return rows.map((r) => ({
      status: r['status']!,
      creditedMs: r['credited_ms']!,
      session: {
        id: r['id']!,
        logicalDate: r['logical_date']!,
        cycle: { cycleId: r['cycle_id']!, position: r['cycle_position']! },
        targetMs: r['target_ms']!,
        elapsedMs: r['elapsed_ms']!,
        startedAt: r['started_at']!,
        lastHeartbeatAt: r['last_heartbeat_at']!,
      },
    }));
  }

  get row(): Row {
    const row = this.rows.at(-1);
    if (row === undefined) throw new Error('no session saved');
    return row;
  }

  get goals(): ReadonlyMap<LogicalDate, number> {
    return new Map(this.db.prepare('SELECT logical_date, goal_minutes FROM daily_goals').raw().all() as [string, number][]);
  }

  get settings(): Settings {
    return this.real.loadSettings();
  }

  addDay(logicalDate: LogicalDate, creditedMinutes: number, goalMinutes = 60): void {
    const ms = creditedMinutes * 60_000;
    const stamp = `${logicalDate}T01:00:00.000Z`;
    const id = `history-${logicalDate}`.padEnd(36, '-');
    this.db.prepare('INSERT INTO daily_goals VALUES (?, ?)').run(logicalDate, goalMinutes);
    this.db
      .prepare(
        `INSERT INTO sessions (id, logical_date, cycle_id, cycle_position, target_ms, elapsed_ms, credited_ms,
                               status, started_at, last_heartbeat_at, completed_at)
         VALUES (?, ?, ?, 1, ?, ?, ?, 'COMPLETED', ?, ?, ?)`,
      )
      .run(id, logicalDate, id, ms, ms, ms, stamp, stamp, stamp);
  }

  saveSession(state: Exclude<TimerState, { status: 'IDLE' }>, taskTimes?: ReadonlyMap<number, number>): void {
    this.real.saveSession(state, taskTimes);
    this.saves++;
  }

  loadActiveSession = (): ReturnType<TestRepository['loadActiveSession']> => this.real.loadActiveSession();
  loadLastSession = (): ReturnType<TestRepository['loadLastSession']> => this.real.loadLastSession();
  createSession: TestRepository['createSession'] = (state, goal) => this.real.createSession(state, goal);
  ensureDay: TestRepository['ensureDay'] = (date, goal) => this.real.ensureDay(date, goal);
  loadSettings = (): Settings => this.real.loadSettings();
  saveSettings: TestRepository['saveSettings'] = (settings, today) => this.real.saveSettings(settings, today);
  loadTasks: TestRepository['loadTasks'] = (...args) => this.real.loadTasks(...args);
  loadCurrentTask: TestRepository['loadCurrentTask'] = (...args) => this.real.loadCurrentTask(...args);
  setCurrentTask: TestRepository['setCurrentTask'] = (...args) => this.real.setCurrentTask(...args);
  addTask: TestRepository['addTask'] = (...args) => this.real.addTask(...args);
  editTask: TestRepository['editTask'] = (...args) => this.real.editTask(...args);
  setTaskDone: TestRepository['setTaskDone'] = (...args) => this.real.setTaskDone(...args);
  deleteTask: TestRepository['deleteTask'] = (...args) => this.real.deleteTask(...args);
  orderTasks: TestRepository['orderTasks'] = (...args) => this.real.orderTasks(...args);
  loadTaskTimes: TestRepository['loadTaskTimes'] = (...args) => this.real.loadTaskTimes(...args);
  loadSessionTaskTimes: TestRepository['loadSessionTaskTimes'] = (...args) => this.real.loadSessionTaskTimes(...args);
  loadPet: TestRepository['loadPet'] = () => this.real.loadPet();
  adoptPet: TestRepository['adoptPet'] = (pet) => this.real.adoptPet(pet);
  renamePet: TestRepository['renamePet'] = (name) => this.real.renamePet(name);
  giveUpPet: TestRepository['giveUpPet'] = () => this.real.giveUpPet();
  loadDaysOff: TestRepository['loadDaysOff'] = () => this.real.loadDaysOff();
  loadDays = (): ReturnType<TestRepository['loadDays']> => this.real.loadDays();
}
