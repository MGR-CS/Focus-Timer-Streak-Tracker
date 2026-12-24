/** What the core needs from outside. Tests pass fakes; src/main passes real ones. */
import type {
  ActiveSessionRow,
  DayRecord,
  Instant,
  LastSession,
  LocalTime,
  LogicalDate,
  Settings,
  TimerState,
} from './types.js';

export interface Clock {
  /** `monoMs` must be a whole number from a clock that ignores system time changes. */
  now(): Instant;
  local(): LocalTime;
}

/** Every method is one atomic, synchronous transaction, and throws on failure. */
export interface Repository {
  /** The RUNNING or PAUSED row, if any. */
  loadActiveSession(): ActiveSessionRow | null;

  /** The most recently started session, if it has ended. */
  loadLastSession(): LastSession | null;

  /** Insert the session, first creating the day's goal snapshot if missing. */
  createSession(state: Extract<TimerState, { status: 'RUNNING' }>, goalMinutes: number): void;

  /** Write a checkpoint or a transition to the existing row. */
  saveSession(state: Exclude<TimerState, { status: 'IDLE' }>): void;

  /** Create the goal snapshot for a day if missing; never overwrites one. */
  ensureDay(date: LogicalDate, goalMinutes: number): void;

  loadSettings(): Settings;

  /**
   * Save settings. A new daily goal is also applied to `today` and any later
   * snapshot in the same transaction; earlier days are left alone.
   */
  saveSettings(settings: Settings, today: LogicalDate): void;

  /** Rows of daily_log, oldest first. */
  loadDays(): readonly DayRecord[];
}
