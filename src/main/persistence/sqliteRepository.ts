import type Database from 'better-sqlite3';
import type { Repository } from '../../core/ports.js';
import type {
  ActiveSessionRow,
  DayRecord,
  LastSession,
  LogicalDate,
  Settings,
  TimerState,
} from '../../core/types.js';
import type { SessionLogEntry } from '../../shared/ipc.js';

type SavedState = Exclude<TimerState, { status: 'IDLE' }>;

/** Column names in the settings table. */
const SETTING_KEYS = {
  defaultSessionMinutes: 'default_session_minutes',
  breaksEnabled: 'breaks_enabled',
  breakCount: 'break_count',
  breakMinutes: 'break_minutes',
  dailyGoalMinutes: 'daily_goal_minutes',
  dayStartMinute: 'day_start_minute',
  countPartialAbandoned: 'count_partial_abandoned',
} as const satisfies Record<keyof Settings, string>;

interface ActiveRow {
  id: string;
  logical_date: string;
  cycle_id: string;
  cycle_position: number;
  target_ms: number;
  elapsed_ms: number;
  status: ActiveSessionRow['status'];
  started_at: string;
  last_heartbeat_at: string;
}

interface LastRow {
  cycle_id: string;
  cycle_position: number;
  status: SavedState['status'];
  logical_date: string;
}

export class SqliteRepository implements Repository {
  private readonly sql;

  constructor(private readonly db: Database.Database) {
    this.sql = prepare(db);
  }

  loadActiveSession(): ActiveSessionRow | null {
    const row = this.sql.activeSession.get();
    if (row === undefined) return null;
    return {
      status: row.status,
      session: {
        id: row.id,
        logicalDate: row.logical_date,
        cycle: { cycleId: row.cycle_id, position: row.cycle_position },
        targetMs: row.target_ms,
        elapsedMs: row.elapsed_ms,
        startedAt: row.started_at,
        lastHeartbeatAt: row.last_heartbeat_at,
      },
    };
  }

  loadLastSession(): LastSession | null {
    const row = this.sql.lastSession.get();
    if (row === undefined || row.status === 'RUNNING' || row.status === 'PAUSED') return null;
    return {
      cycle: { cycleId: row.cycle_id, position: row.cycle_position },
      status: row.status,
      logicalDate: row.logical_date,
    };
  }

  createSession({ session }: Extract<TimerState, { status: 'RUNNING' }>, goalMinutes: number): void {
    this.db.transaction(() => {
      this.sql.ensureDay.run(session.logicalDate, goalMinutes);
      this.sql.insertSession.run({
        id: session.id,
        logicalDate: session.logicalDate,
        cycleId: session.cycle.cycleId,
        cyclePosition: session.cycle.position,
        targetMs: session.targetMs,
        elapsedMs: session.elapsedMs,
        startedAt: session.startedAt,
        lastHeartbeatAt: session.lastHeartbeatAt,
      });
    })();
  }

  saveSession(state: SavedState): void {
    const { session, status } = state;
    const { changes } = this.sql.updateSession.run({
      id: session.id,
      status,
      elapsedMs: session.elapsedMs,
      creditedMs: status === 'COMPLETED' ? session.elapsedMs : status === 'ABANDONED' ? state.creditedMs : 0,
      lastHeartbeatAt: session.lastHeartbeatAt,
      completedAt: status === 'COMPLETED' ? state.completedAt : null,
    });
    if (changes !== 1) throw new Error(`No saved session with id ${session.id}.`);
  }

  ensureDay(date: LogicalDate, goalMinutes: number): void {
    this.sql.ensureDay.run(date, goalMinutes);
  }

  loadSettings(): Settings {
    const values = new Map(this.sql.settings.all().map(({ key, value }) => [key, value]));
    const read = (name: keyof Settings): number => {
      const value = values.get(SETTING_KEYS[name]);
      if (value === undefined) throw new Error(`Setting ${SETTING_KEYS[name]} is missing from the database.`);
      return value;
    };
    return {
      defaultSessionMinutes: read('defaultSessionMinutes'),
      breaksEnabled: read('breaksEnabled') === 1,
      breakCount: read('breakCount'),
      breakMinutes: read('breakMinutes'),
      dailyGoalMinutes: read('dailyGoalMinutes'),
      dayStartMinute: read('dayStartMinute'),
      countPartialAbandoned: read('countPartialAbandoned') === 1,
    };
  }

  saveSettings(settings: Settings, today: LogicalDate): void {
    this.db.transaction(() => {
      const goalChanged = settings.dailyGoalMinutes !== this.loadSettings().dailyGoalMinutes;
      for (const name of Object.keys(SETTING_KEYS) as (keyof Settings)[]) {
        this.sql.updateSetting.run(Number(settings[name]), SETTING_KEYS[name]);
      }
      if (goalChanged) {
        this.sql.ensureDay.run(today, settings.dailyGoalMinutes);
        this.sql.updateGoalsFrom.run(settings.dailyGoalMinutes, today);
      }
    })();
  }

  loadDays(): readonly DayRecord[] {
    return this.sql.days.all();
  }

  /** Every session of one day, oldest first, for the daily log. */
  loadSessions(date: LogicalDate): readonly SessionLogEntry[] {
    return this.sql.sessionsOfDay.all(date);
  }
}

function prepare(db: Database.Database) {
  return {
    activeSession: db.prepare<[], ActiveRow>(
      `SELECT id, logical_date, cycle_id, cycle_position, target_ms, elapsed_ms, status, started_at, last_heartbeat_at
       FROM sessions WHERE status IN ('RUNNING', 'PAUSED')`,
    ),
    // rowid follows insertion order, which a changed system clock cannot disturb.
    lastSession: db.prepare<[], LastRow>(
      `SELECT cycle_id, cycle_position, status, logical_date FROM sessions ORDER BY rowid DESC LIMIT 1`,
    ),
    insertSession: db.prepare(
      `INSERT INTO sessions (id, logical_date, cycle_id, cycle_position, target_ms, elapsed_ms, status, started_at, last_heartbeat_at)
       VALUES (@id, @logicalDate, @cycleId, @cyclePosition, @targetMs, @elapsedMs, 'RUNNING', @startedAt, @lastHeartbeatAt)`,
    ),
    updateSession: db.prepare(
      `UPDATE sessions
       SET status = @status, elapsed_ms = @elapsedMs, credited_ms = @creditedMs,
           last_heartbeat_at = @lastHeartbeatAt, completed_at = @completedAt
       WHERE id = @id`,
    ),
    ensureDay: db.prepare<[LogicalDate, number]>(
      `INSERT INTO daily_goals (logical_date, goal_minutes) VALUES (?, ?) ON CONFLICT (logical_date) DO NOTHING`,
    ),
    updateGoalsFrom: db.prepare<[number, LogicalDate]>(
      `UPDATE daily_goals SET goal_minutes = ? WHERE logical_date >= ?`,
    ),
    settings: db.prepare<[], { key: string; value: number }>(`SELECT key, value FROM settings`),
    updateSetting: db.prepare<[number, string]>(`UPDATE settings SET value = ? WHERE key = ?`),
    days: db.prepare<[], DayRecord>(
      `SELECT logical_date AS logicalDate, goal_minutes AS goalMinutes,
              credited_ms AS creditedMs, session_count AS sessionCount
       FROM daily_log ORDER BY logical_date`,
    ),
    sessionsOfDay: db.prepare<[LogicalDate], SessionLogEntry>(
      `SELECT id, status, cycle_position AS cyclePosition, started_at AS startedAt, completed_at AS completedAt,
              target_ms AS targetMs, elapsed_ms AS elapsedMs, credited_ms AS creditedMs
       FROM sessions WHERE logical_date = ? ORDER BY rowid`,
    ),
  };
}
