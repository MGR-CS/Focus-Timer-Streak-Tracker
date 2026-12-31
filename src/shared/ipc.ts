/**
 * The only surface between the window and the main process. The window sends
 * intentions and draws snapshots; it never measures time or touches the database.
 */
import type { AppSnapshot, CommandResult, DayRecord, LogicalDate, Settings, TaskDraft, TimerState } from '../core/types.js';

export const SNAPSHOT_CHANNEL = 'focus-timer:snapshot';
export const DRAWN_CHANNEL = 'focus-timer:drawn';
export const channel = (name: string): string => `focus-timer:call:${name}`;

export interface SessionLogEntry {
  readonly id: string;
  readonly status: Exclude<TimerState['status'], 'IDLE'>;
  readonly cyclePosition: number;
  readonly startedAt: string;
  readonly completedAt: string | null;
  readonly targetMs: number;
  readonly elapsedMs: number;
  readonly creditedMs: number;
  /** What it was spent on, in the order first worked on. */
  readonly tasks: readonly { readonly name: string; readonly ms: number }[];
}

/** A task finished on an earlier day. */
export interface DoneTask {
  readonly id: number;
  readonly name: string;
  readonly doneOn: LogicalDate;
  readonly spentMs: number;
}

export interface FocusTimerApi {
  getSnapshot(): Promise<AppSnapshot>;
  onSnapshot(listener: (snapshot: AppSnapshot) => void): () => void;
  /** The time's-up window has drawn the latest snapshot, so it may be shown. */
  overlayDrawn(): void;

  /** From IDLE or COMPLETED; during a break this ends the break. */
  start(targetMinutes: number): Promise<CommandResult>;
  pause(): Promise<CommandResult>;
  resume(): Promise<CommandResult>;
  /** Called only after the user confirms in the UI. */
  abandon(): Promise<CommandResult>;
  acknowledge(): Promise<CommandResult>;
  skipBreak(): Promise<CommandResult>;
  pauseBreak(): Promise<CommandResult>;
  resumeBreak(): Promise<CommandResult>;

  getDays(): Promise<readonly DayRecord[]>;
  getSessions(date: LogicalDate): Promise<readonly SessionLogEntry[]>;

  getSettings(): Promise<Settings>;
  saveSettings(settings: Settings): Promise<CommandResult>;

  /** When there is no pet, or the last one died. */
  adoptPet(name: string): Promise<CommandResult>;
  renamePet(name: string): Promise<CommandResult>;
  /** Called only after the user confirms in the UI. */
  giveUpPet(): Promise<CommandResult>;

  addTask(draft: TaskDraft, parentId: number | null): Promise<CommandResult>;
  editTask(id: number, draft: TaskDraft): Promise<CommandResult>;
  setTaskDone(id: number, done: boolean): Promise<CommandResult>;
  deleteTask(id: number): Promise<CommandResult>;
  moveTask(id: number, by: 1 | -1): Promise<CommandResult>;
  /** The task that focus time is counted for from now on, or none. */
  selectTask(id: number | null): Promise<CommandResult>;
  /** Finished before today, newest first. */
  getDoneTasks(): Promise<readonly DoneTask[]>;
}
