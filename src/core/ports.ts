/** What the core needs from outside. Tests pass fakes; src/main passes real ones. */
import type {
  ActiveSessionRow,
  DayRecord,
  DaysOff,
  Instant,
  LastSession,
  LocalTime,
  LogicalDate,
  PetRecord,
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
   * snapshot in the same transaction; earlier days are left alone. Going on
   * holiday, or hiding the pet, begins days off that last until neither is so.
   */
  saveSettings(settings: Settings, today: LogicalDate): void;

  /** Rows of daily_log, oldest first. */
  loadDays(): readonly DayRecord[];

  /** The pet adopted last, alive or not. */
  loadPet(): PetRecord | null;
  adoptPet(pet: PetRecord): void;
  /** Renames the pet adopted last. */
  renamePet(name: string): void;
  loadDaysOff(): readonly DaysOff[];
}
