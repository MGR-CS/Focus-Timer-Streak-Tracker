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
  TaskDraft,
  TaskRecord,
  TaskTime,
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

  /** Write a checkpoint or a transition to the existing row, with the session's time on each task so far. */
  saveSession(state: Exclude<TimerState, { status: 'IDLE' }>, taskTimes?: ReadonlyMap<number, number>): void;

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
  /** Leaves no pet at all: earlier ones, long dead, must not come back in its place. */
  giveUpPet(): void;
  loadDaysOff(): readonly DaysOff[];

  /** In the user's order. Without deleted tasks (but with deleted subtasks of the others), and those finished before `today` that do not repeat. */
  loadTasks(today: LogicalDate): readonly TaskRecord[];
  loadCurrentTask(): number | null;
  setCurrentTask(id: number | null): void;
  /** Adds it after the others. */
  addTask(draft: TaskDraft, parentId: number | null): void;
  editTask(id: number, draft: TaskDraft): void;
  /** Ticking off a task lets go of it, or of its subtask, as the current one. So does deleting it. */
  setTaskDone(id: number, doneOn: LogicalDate | null): void;
  /** Subtasks go with it. Its time and name stay in the log. */
  deleteTask(id: number): void;
  orderTasks(ids: readonly number[]): void;
  /** Time on every task, leaving out one session. */
  loadTaskTimes(today: LogicalDate, exceptSession: string | null): readonly TaskTime[];
  loadSessionTaskTimes(sessionId: string): ReadonlyMap<number, number>;
}
