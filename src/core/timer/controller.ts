import { breakAfter, nextCycleSlot } from '../cycle/cycle.js';
import { checkPet, isPetName } from '../pet/pet.js';
import type { Clock, Repository } from '../ports.js';
import { invalidSettings, isWithinLimits } from '../settings/settings.js';
import { computeStreak } from '../streak/computeStreak.js';
import { toLogicalDate } from '../streak/logicalDate.js';
import { movedOrder, NOT_THERE, taskProblem, viewTasks } from '../tasks/tasks.js';
import {
  CHECKPOINT_INTERVAL_MS,
  type AppSnapshot,
  type BreakState,
  type CommandResult,
  type DayRecord,
  type DaysOff,
  type LastSession,
  type LogicalDate,
  type PetRecord,
  type PetView,
  type Settings,
  type TaskDraft,
  type TaskRecord,
  type TaskTime,
  type TaskView,
  type TimerEvent,
  type TimerState,
} from '../types.js';
import { hydrate } from './hydrate.js';
import { transition } from './transition.js';

export interface ControllerDeps {
  readonly clock: Clock;
  readonly repository: Repository;
  /** Returns a new unique id (UUID in the app). */
  readonly newId: () => string;
}

/**
 * Connects the pure rules to a clock and a repository. The host calls tick()
 * every TICK_INTERVAL_MS; how punctual it is does not matter, because elapsed
 * time comes from the clock and not from counting ticks.
 *
 * Saving: Start and Resume take effect only once saved. Everything else takes
 * effect at once and, if saving fails, is retried on every tick, so a disk
 * fault never stops the timer or loses a finished session.
 */
export class TimerController {
  private readonly clock: Clock;
  private readonly repository: Repository;
  private readonly newId: () => string;

  private timer: TimerState;
  private breakState: BreakState = { status: 'OFF' };
  private last: LastSession | null;
  private settings: Settings;

  private today: LogicalDate;
  private days: readonly DayRecord[] = [];
  private daysOff: readonly DaysOff[] = [];
  private pet: PetRecord | null = null;
  /** The last answer from checkPet and what it was worked out from: it goes through every day of the pet's life. */
  private petCheck: { readonly from: readonly unknown[]; readonly view: PetView } | null = null;
  private tasks: readonly TaskRecord[] = [];
  private currentTask: number | null = null;
  /** Time on tasks in every session but this one. */
  private taskTimes: readonly TaskTime[] = [];
  /** This session's time on each task, and how much of the session it covers. */
  private sessionTaskTimes = new Map<number, number>();
  private sharedOutMs = 0;

  /** `days` and the rest no longer match the database, or today has no goal snapshot yet. */
  private daysStale = true;

  /** The timer holds something the database does not. */
  private unsaved = false;
  private lastSavedMonoMs: number;
  private saveError: string | null = null;

  constructor({ clock, repository, newId }: ControllerDeps) {
    this.clock = clock;
    this.repository = repository;
    this.newId = newId;
    this.settings = repository.loadSettings();
    this.last = repository.loadLastSession();
    this.lastSavedMonoMs = clock.now().monoMs;
    this.today = this.currentDate();

    const row = repository.loadActiveSession();
    this.timer = hydrate(row);
    this.unsaved = row?.status === 'RUNNING'; // now PAUSED here, still RUNNING on disk
    if (row !== null) {
      this.sessionTaskTimes = new Map(repository.loadSessionTaskTimes(row.session.id));
      this.sharedOutMs = row.session.elapsedMs;
    }
    this.sync();
  }

  tick(): void {
    const at = this.clock.now();
    if (this.breakState.status === 'ON' && at.monoMs >= this.breakState.endsAtMonoMs) {
      this.breakState = { status: 'OFF' };
    }
    this.apply({ type: 'TICK', at });
  }

  start(targetMinutes: number): CommandResult {
    if (!isWithinLimits('defaultSessionMinutes', targetMinutes)) {
      return refuse('Session length must be a whole number of minutes from 1 to 600.');
    }
    // A finished session is dismissed by starting the next one, once it is safely stored.
    const ended = this.timer.status === 'COMPLETED' || this.timer.status === 'ABANDONED';
    if (ended) {
      this.sync();
      if (this.unsaved) return this.couldNotSave();
    }
    const logicalDate = this.currentDate();
    const result = transition(ended ? { status: 'IDLE' } : this.timer, {
      type: 'START',
      at: this.clock.now(),
      id: this.newId(),
      targetMs: targetMinutes * 60_000,
      logicalDate,
      cycle: nextCycleSlot(this.last, this.settings, logicalDate, this.newId()),
    });
    if (!result.ok || result.state.status !== 'RUNNING') return this.notAllowed('start');

    const { state } = result;
    if (!this.attempt(() => this.repository.createSession(state, this.settings.dailyGoalMinutes))) {
      return this.couldNotSave();
    }
    this.breakState = { status: 'OFF' };
    this.sessionTaskTimes = new Map();
    this.sharedOutMs = 0;
    this.adoptSaved(state);
    this.daysStale = true;
    return this.done();
  }

  pause(): CommandResult {
    return this.apply({ type: 'PAUSE', at: this.clock.now(), reason: 'USER' }) ? this.done() : this.notAllowed('pause');
  }

  /** For sleep signals and quitting, which may arrive in any state. */
  pauseIfRunning(reason: 'SUSPEND' | 'APP_QUIT'): void {
    this.apply({ type: 'PAUSE', at: this.clock.now(), reason });
    this.sync();
  }

  resume(): CommandResult {
    const result = transition(this.timer, { type: 'RESUME', at: this.clock.now() });
    if (!result.ok || result.state.status !== 'RUNNING') return this.notAllowed('resume');
    const { state } = result;
    if (!this.attempt(() => this.repository.saveSession(state, this.sessionTaskTimes))) return this.couldNotSave();
    this.adoptSaved(state);
    return this.done();
  }

  abandon(): CommandResult {
    const creditPartial = this.settings.countPartialAbandoned;
    return this.apply({ type: 'ABANDON', at: this.clock.now(), creditPartial }) ? this.done() : this.notAllowed('stop');
  }

  acknowledge(): CommandResult {
    this.sync();
    if (this.unsaved) return this.couldNotSave();
    if (!this.apply({ type: 'ACKNOWLEDGE' })) return this.notAllowed('dismiss');
    this.breakState = { status: 'OFF' };
    return this.done();
  }

  skipBreak(): CommandResult {
    if (this.breakState.status === 'OFF') return refuse('There is no break to skip.');
    this.breakState = { status: 'OFF' };
    return this.done();
  }

  pauseBreak(): CommandResult {
    if (this.breakState.status !== 'ON') return refuse('There is no break to pause.');
    this.breakState = { status: 'PAUSED', remainingMs: this.breakRemainingMs()! };
    return this.done();
  }

  resumeBreak(): CommandResult {
    if (this.breakState.status !== 'PAUSED') return refuse('There is no paused break.');
    this.breakState = { status: 'ON', endsAtMonoMs: this.clock.now().monoMs + this.breakState.remainingMs };
    return this.done();
  }

  private breakRemainingMs(): number | null {
    const { breakState } = this;
    if (breakState.status === 'OFF') return null;
    if (breakState.status === 'PAUSED') return breakState.remainingMs;
    return Math.max(0, breakState.endsAtMonoMs - this.clock.now().monoMs);
  }

  getSettings(): Settings {
    return this.settings;
  }

  saveSettings(settings: Settings): CommandResult {
    const invalid = invalidSettings(settings);
    if (invalid.length > 0) return refuse(`Invalid value for: ${invalid.join(', ')}.`);

    const today = toLogicalDate(this.clock.local(), settings.dayStartMinute);
    if (!this.attempt(() => this.repository.saveSettings(settings, today))) return this.couldNotSave();
    this.settings = settings;
    this.today = today;
    this.daysStale = true;
    return this.done();
  }

  adoptPet(name: string): CommandResult {
    const current = this.checkedPet();
    if (current !== null && current.health !== 'dead') return refuse(`${current.name} is still here.`);
    if (!isPetName(name)) return refuse(BAD_NAME);
    const pet = { name: name.trim(), adoptedOn: this.currentDate() };
    return this.change(() => this.repository.adoptPet(pet));
  }

  renamePet(name: string): CommandResult {
    const current = this.checkedPet();
    if (current === null || current.health === 'dead') return refuse('There is no pet to rename.');
    if (!isPetName(name)) return refuse(BAD_NAME);
    return this.change(() => this.repository.renamePet(name.trim()));
  }

  addTask(draft: TaskDraft, parentId: number | null): CommandResult {
    const problem = taskProblem(this.liveTasks(), draft, null, parentId);
    if (problem !== null) return refuse(problem);
    return this.change(() => this.repository.addTask(tidied(draft, parentId), parentId));
  }

  editTask(id: number, draft: TaskDraft): CommandResult {
    const task = this.liveTasks().find((each) => each.id === id);
    if (task === undefined) return refuse(NOT_THERE);
    const problem = taskProblem(this.liveTasks(), draft, id, task.parentId);
    if (problem !== null) return refuse(problem);
    return this.change(() => this.repository.editTask(id, tidied(draft, task.parentId)));
  }

  /** Also puts back a task finished on an earlier day. */
  setTaskDone(id: number, done: boolean): CommandResult {
    this.tick(); // time up to this moment still belongs to the current task
    return this.change(() => this.repository.setTaskDone(id, done ? this.currentDate() : null));
  }

  deleteTask(id: number): CommandResult {
    this.tick();
    return this.change(() => this.repository.deleteTask(id));
  }

  moveTask(id: number, by: 1 | -1): CommandResult {
    const order = movedOrder(this.liveTasks(), id, by, this.today);
    return order === null ? this.done() : this.change(() => this.repository.orderTasks(order));
  }

  selectTask(id: number | null): CommandResult {
    this.tick();
    if (id !== null && this.taskViews().find((task) => task.id === id)?.state !== 'open') {
      return refuse('Only a task that is still to do today can be worked on.');
    }
    return this.change(() => this.repository.setCurrentTask(id));
  }

  private liveTasks(): readonly TaskRecord[] {
    return this.tasks.filter((task) => !task.deleted);
  }

  private taskViews(): readonly TaskView[] {
    return viewTasks(this.tasks, this.taskTimes, this.sessionTaskTimes, this.today);
  }

  /** It is gone for good. The window asks twice before calling this. */
  giveUpPet(): CommandResult {
    const current = this.checkedPet();
    if (current === null || current.health === 'dead') return refuse('There is no pet to put up for adoption.');
    return this.change(() => this.repository.giveUpPet());
  }

  private change(write: () => void): CommandResult {
    if (!this.attempt(write)) return this.couldNotSave();
    this.daysStale = true;
    return this.done();
  }

  private checkedPet(): PetView | null {
    if (this.pet === null) return null;
    const { timer } = this;
    const open = timer.status === 'RUNNING' || timer.status === 'PAUSED' ? timer.session : null;
    const from = [this.pet, this.days, this.daysOff, this.today, open?.logicalDate];
    if (this.petCheck === null || from.some((value, index) => value !== this.petCheck!.from[index])) {
      this.petCheck = { from, view: checkPet(this.pet, this.days, this.daysOff, this.today, open) };
    }
    return this.petCheck.view;
  }

  snapshot(): AppSnapshot {
    const { timer, today, settings } = this;
    const open = timer.status === 'RUNNING' || timer.status === 'PAUSED' ? timer.session : null;
    const position =
      timer.status === 'IDLE'
        ? nextCycleSlot(this.last, settings, today, '').position
        : timer.session.cycle.position;
    return {
      timer,
      today: this.days.find((day) => day.logicalDate === today) ?? {
        logicalDate: today,
        goalMinutes: settings.dailyGoalMinutes,
        creditedMs: 0,
        sessionCount: 0,
      },
      streak: computeStreak(this.days, today, open),
      breakRemainingMs: this.breakRemainingMs(),
      breakPaused: this.breakState.status === 'PAUSED',
      cycle: { position, total: Math.max(position, settings.breaksEnabled ? settings.breakCount + 1 : 1) },
      pet: this.checkedPet(),
      tasks: this.taskViews(),
      currentTaskId: this.currentTask,
      saveError: this.saveError,
    };
  }

  /** Runs an event through the state machine. Returns false if it was not legal. */
  private apply(event: TimerEvent): boolean {
    const result = transition(this.timer, event);
    if (!result.ok) return false;
    this.timer = result.state;
    this.shareOutTime();

    if (result.change === 'TRANSITION') {
      this.unsaved = result.state.status !== 'IDLE';
      if (event.type === 'ACKNOWLEDGE') this.daysStale = true; // its time on tasks is now part of the past
      else this.onEnded(event.at.monoMs);
    } else if (result.change === 'PROGRESS' && this.checkpointDue()) {
      this.unsaved = true;
    }
    this.sync();
    return true;
  }

  /** Gives the time since the last event to the current task, if there is one. */
  private shareOutTime(): void {
    if (this.timer.status === 'IDLE') return;
    const { elapsedMs } = this.timer.session;
    const added = elapsedMs - this.sharedOutMs;
    this.sharedOutMs = elapsedMs;
    if (this.currentTask === null || added <= 0) return;
    this.sessionTaskTimes.set(this.currentTask, (this.sessionTaskTimes.get(this.currentTask) ?? 0) + added);
  }

  private onEnded(monoMs: number): void {
    const { timer } = this;
    if (timer.status !== 'COMPLETED' && timer.status !== 'ABANDONED') return;
    const { cycle, logicalDate } = timer.session;
    this.last = { cycle, status: timer.status, logicalDate };
    if (timer.status === 'COMPLETED') {
      const length = breakAfter(cycle.position, this.settings);
      if (length !== null) this.breakState = { status: 'ON', endsAtMonoMs: monoMs + length * 60_000 };
    }
  }

  private checkpointDue(): boolean {
    return this.clock.now().monoMs - this.lastSavedMonoMs >= CHECKPOINT_INTERVAL_MS;
  }

  /** Brings the database and the cached days up to date. Safe to call at any time. */
  private sync(): void {
    const { timer } = this;
    if (this.unsaved && timer.status !== 'IDLE' && this.attempt(() => this.repository.saveSession(timer, this.sessionTaskTimes))) {
      this.adoptSaved(timer);
      if (timer.status === 'COMPLETED' || timer.status === 'ABANDONED') this.daysStale = true;
    }

    const today = this.currentDate();
    if (today !== this.today) {
      this.today = today;
      this.daysStale = true;
    }
    if (this.daysStale) {
      const refreshed = this.attempt(() => {
        this.repository.ensureDay(today, this.settings.dailyGoalMinutes);
        this.days = this.repository.loadDays();
        this.daysOff = this.repository.loadDaysOff();
        this.pet = this.repository.loadPet();
        const sessionId = this.timer.status === 'IDLE' ? null : this.timer.session.id;
        this.taskTimes = this.repository.loadTaskTimes(today, sessionId);
        this.tasks = this.repository.loadTasks(today);
        const current = this.repository.loadCurrentTask();
        this.currentTask = this.liveTasks().some((task) => task.id === current) ? current : null;
        if (sessionId === null) this.sessionTaskTimes = new Map();
      });
      if (refreshed) this.daysStale = false;
    }
    // A refused command leaves nothing to retry, so it must not leave a warning.
    if (!this.unsaved && !this.daysStale) this.saveError = null;
  }

  private adoptSaved(state: TimerState): void {
    this.timer = state;
    this.unsaved = false;
    this.lastSavedMonoMs = this.clock.now().monoMs;
  }

  private attempt(write: () => void): boolean {
    try {
      write();
      this.saveError = null;
      return true;
    } catch (error) {
      this.saveError = error instanceof Error ? error.message : String(error);
      return false;
    }
  }

  private currentDate(): LogicalDate {
    return toLogicalDate(this.clock.local(), this.settings.dayStartMinute);
  }

  private done(): CommandResult {
    this.sync();
    return { ok: true, snapshot: this.snapshot() };
  }

  private notAllowed(action: string): CommandResult {
    return refuse(`Cannot ${action} while the timer is ${this.timer.status.toLowerCase()}.`);
  }

  private couldNotSave(): CommandResult {
    return refuse(`Could not save: ${this.saveError ?? 'unknown error'}`);
  }
}

const tidied = ({ name, minutes, repeatDays }: TaskDraft, parentId: number | null): TaskDraft => ({
  name: name.trim(),
  minutes,
  repeatDays: parentId === null ? repeatDays : 0,
});

const BAD_NAME = 'A name has 1 to 20 characters.';

function refuse(message: string): CommandResult {
  return { ok: false, message };
}
