/**
 * The only surface between the window and the main process. The window sends
 * intentions and draws snapshots; it never measures time or touches the database.
 */
import type { AppSnapshot, CommandResult, DayRecord, LogicalDate, Settings, TimerState } from '../core/types.js';

export const SNAPSHOT_CHANNEL = 'focus-timer:snapshot';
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
}

export interface FocusTimerApi {
  getSnapshot(): Promise<AppSnapshot>;
  onSnapshot(listener: (snapshot: AppSnapshot) => void): () => void;

  /** From IDLE or COMPLETED; during a break this ends the break. */
  start(targetMinutes: number): Promise<CommandResult>;
  pause(): Promise<CommandResult>;
  resume(): Promise<CommandResult>;
  /** Called only after the user confirms in the UI. */
  abandon(): Promise<CommandResult>;
  acknowledge(): Promise<CommandResult>;
  skipBreak(): Promise<CommandResult>;

  getDays(): Promise<readonly DayRecord[]>;
  getSessions(date: LogicalDate): Promise<readonly SessionLogEntry[]>;

  getSettings(): Promise<Settings>;
  saveSettings(settings: Settings): Promise<CommandResult>;

  /** When there is no pet, or the last one died. */
  adoptPet(name: string): Promise<CommandResult>;
  renamePet(name: string): Promise<CommandResult>;
}
