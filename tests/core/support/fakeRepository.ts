import { DEFAULT_SETTINGS } from '../../../src/core/settings/settings.js';
import type {
  ActiveSessionRow,
  DayRecord,
  DaysOff,
  LastSession,
  LogicalDate,
  PetRecord,
  Settings,
  TaskDraft,
  TaskRecord,
  TaskTime,
  TimerState,
} from '../../../src/core/types.js';
import type { Row, TestRepository } from './testRepository.js';

type SavedState = Exclude<TimerState, { status: 'IDLE' }>;

/** In-memory stand-in that enforces the same rules as 001_initial.sql. */
export class FakeRepository implements TestRepository {
  readonly rows: Row[] = [];
  readonly goals = new Map<LogicalDate, number>();
  settings: Settings;
  private pet: PetRecord | null = null;
  private daysOff: DaysOff[] = [];
  private tasks: TaskRecord[] = [];
  private lastTaskId = 0;
  private currentTask: number | null = null;
  /** By session, then by task. */
  private readonly taskTimes = new Map<string, ReadonlyMap<number, number>>();
  readonly failureMessage = 'disk full';
  failing = false;
  saves = 0;

  constructor(settings: Partial<Settings> = {}) {
    this.settings = { ...DEFAULT_SETTINGS, ...settings };
  }

  get row(): Row {
    const row = this.rows.at(-1);
    if (row === undefined) throw new Error('no session saved');
    return row;
  }

  /** Memory survives a pretend restart as it is. */
  reopen(): void {}

  addDay(logicalDate: LogicalDate, creditedMinutes: number, goalMinutes = 60): void {
    const elapsedMs = creditedMinutes * 60_000;
    const stamp = `${logicalDate}T01:00:00.000Z`;
    this.goals.set(logicalDate, goalMinutes);
    this.rows.push({
      status: 'COMPLETED',
      creditedMs: elapsedMs,
      session: {
        id: `history-${logicalDate}`,
        logicalDate,
        cycle: { cycleId: `history-${logicalDate}`, position: 1 },
        targetMs: elapsedMs,
        elapsedMs,
        startedAt: stamp,
        lastHeartbeatAt: stamp,
      },
    });
  }

  loadActiveSession(): ActiveSessionRow | null {
    for (const { status, session } of this.rows) {
      if (status === 'RUNNING' || status === 'PAUSED') return { status, session };
    }
    return null;
  }

  loadLastSession(): LastSession | null {
    const row = this.rows.at(-1);
    if (row === undefined || row.status === 'RUNNING' || row.status === 'PAUSED') return null;
    return { cycle: row.session.cycle, status: row.status, logicalDate: row.session.logicalDate };
  }

  createSession(state: Extract<TimerState, { status: 'RUNNING' }>, goalMinutes: number): void {
    this.write();
    const { id, cycle } = state.session;
    if (this.loadActiveSession() !== null) throw new Error('a session is already active');
    if (this.rows.some((r) => r.session.id === id)) throw new Error('duplicate session id');
    if (
      this.rows.some(
        ({ session }) => session.cycle.cycleId === cycle.cycleId && session.cycle.position === cycle.position,
      )
    ) {
      throw new Error('duplicate cycle position');
    }
    this.ensureDay(state.session.logicalDate, goalMinutes);
    this.rows.push(this.checked(state));
  }

  saveSession(state: SavedState, taskTimes: ReadonlyMap<number, number> = new Map()): void {
    this.write();
    this.saves++;
    const index = this.rows.findIndex((r) => r.session.id === state.session.id);
    const old = this.rows[index];
    if (old === undefined) throw new Error('no such session');
    if (old.status === 'COMPLETED' || old.status === 'ABANDONED') throw new Error('finished sessions are immutable');
    if (state.session.elapsedMs < old.session.elapsedMs) throw new Error('elapsed time fell');
    if (old.status === 'PAUSED' && state.status === 'COMPLETED') throw new Error('PAUSED cannot become COMPLETED');
    this.rows[index] = this.checked(state);
    this.taskTimes.set(state.session.id, new Map(taskTimes));
  }

  loadTasks(today: LogicalDate): readonly TaskRecord[] {
    const isLive = ({ repeatDays, doneOn }: TaskRecord) => repeatDays !== 0 || doneOn === null || doneOn >= today;
    return this.tasks.filter((task) => isLive(this.tasks.find(({ id }) => id === task.parentId) ?? task));
  }

  loadCurrentTask(): number | null {
    return this.currentTask;
  }

  setCurrentTask(id: number | null): void {
    this.write();
    this.currentTask = id;
  }

  addTask(draft: TaskDraft, parentId: number | null): void {
    this.write();
    this.tasks.push({ ...draft, id: ++this.lastTaskId, parentId, doneOn: null, deleted: false });
  }

  editTask(id: number, draft: TaskDraft): void {
    this.write();
    this.tasks = this.tasks.map((task) => (task.id === id ? { ...task, ...draft } : task));
  }

  setTaskDone(id: number, doneOn: LogicalDate | null): void {
    this.write();
    if (doneOn !== null) this.letGo(id);
    this.tasks = this.tasks.map((task) => (task.id === id ? { ...task, doneOn } : task));
  }

  deleteTask(id: number): void {
    this.write();
    this.letGo(id);
    // A deleted subtask stays, for its time.
    this.tasks = this.tasks
      .filter((task) => task.parentId !== id && (task.id !== id || task.parentId !== null))
      .map((task) => (task.id === id ? { ...task, deleted: true } : task));
  }

  orderTasks(ids: readonly number[]): void {
    this.write();
    this.tasks.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  }

  loadTaskTimes(today: LogicalDate, exceptSession: string | null): readonly TaskTime[] {
    return this.tasks.map(({ id: taskId }) => {
      const spent = this.rows
        .filter(({ session }) => session.id !== exceptSession)
        .map(({ session }) => [session.logicalDate, this.taskTimes.get(session.id)?.get(taskId) ?? 0] as const);
      const sum = (rows: typeof spent) => rows.reduce((total, [, ms]) => total + ms, 0);
      return { taskId, totalMs: sum(spent), todayMs: sum(spent.filter(([date]) => date === today)) };
    });
  }

  loadSessionTaskTimes(sessionId: string): ReadonlyMap<number, number> {
    return this.taskTimes.get(sessionId) ?? new Map();
  }

  private letGo(id: number): void {
    const current = this.tasks.find((task) => task.id === this.currentTask);
    if (current?.id === id || current?.parentId === id) this.currentTask = null;
  }

  ensureDay(date: LogicalDate, goalMinutes: number): void {
    this.write();
    if (!this.goals.has(date)) this.goals.set(date, goalMinutes);
  }

  loadSettings(): Settings {
    return this.settings;
  }

  saveSettings(settings: Settings, today: LogicalDate): void {
    this.write();
    if (settings.dailyGoalMinutes !== this.settings.dailyGoalMinutes) {
      this.goals.set(today, settings.dailyGoalMinutes);
      for (const date of this.goals.keys()) if (date > today) this.goals.set(date, settings.dailyGoalMinutes);
    }
    const open = this.daysOff.at(-1)?.to === null;
    const off = settings.holiday || !settings.petVisible;
    if (off && !open) this.daysOff.push({ from: today, to: null });
    if (!off && open) this.daysOff.push({ ...this.daysOff.pop()!, to: today });
    this.settings = settings;
  }

  loadPet(): PetRecord | null {
    return this.pet;
  }

  adoptPet(pet: PetRecord): void {
    this.write();
    this.pet = pet;
  }

  renamePet(name: string): void {
    this.write();
    this.pet = { ...this.pet!, name };
  }

  giveUpPet(): void {
    this.write();
    this.pet = null;
  }

  loadDaysOff(): readonly DaysOff[] {
    return [...this.daysOff];
  }

  loadDays(): readonly DayRecord[] {
    return [...this.goals].sort().map(([logicalDate, goalMinutes]) => {
      const rows = this.rows.filter((r) => r.session.logicalDate === logicalDate);
      return {
        logicalDate,
        goalMinutes,
        creditedMs: rows.reduce((sum, r) => sum + r.creditedMs, 0),
        sessionCount: rows.length,
      };
    });
  }

  private write(): void {
    if (this.failing) throw new Error(this.failureMessage);
  }

  private checked(state: SavedState): Row {
    const { elapsedMs, targetMs } = state.session;
    if (!Number.isInteger(elapsedMs)) throw new Error('elapsed time must be a whole number');
    if (state.status === 'COMPLETED' && elapsedMs !== targetMs) throw new Error('completed early');
    const creditedMs =
      state.status === 'COMPLETED' ? elapsedMs : state.status === 'ABANDONED' ? state.creditedMs : 0;
    return { status: state.status, session: state.session, creditedMs };
  }
}
