import { DEFAULT_SETTINGS } from '../../../src/core/settings/settings.js';
import type {
  ActiveSessionRow,
  DayRecord,
  DaysOff,
  LastSession,
  LogicalDate,
  PetRecord,
  Settings,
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

  saveSession(state: SavedState): void {
    this.write();
    this.saves++;
    const index = this.rows.findIndex((r) => r.session.id === state.session.id);
    const old = this.rows[index];
    if (old === undefined) throw new Error('no such session');
    if (old.status === 'COMPLETED' || old.status === 'ABANDONED') throw new Error('finished sessions are immutable');
    if (state.session.elapsedMs < old.session.elapsedMs) throw new Error('elapsed time fell');
    if (old.status === 'PAUSED' && state.status === 'COMPLETED') throw new Error('PAUSED cannot become COMPLETED');
    this.rows[index] = this.checked(state);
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
