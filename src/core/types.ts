/**
 * Domain types for the timer and streak engine.
 * src/core imports nothing from Electron, React, Node or SQLite.
 */

/** Calendar day credited, YYYY-MM-DD. */
export type LogicalDate = string;
/** UTC timestamp, YYYY-MM-DDTHH:MM:SS.sssZ. For display and audit, never for arithmetic. */
export type UtcTimestamp = string;

/** Four times a second, so the display changes on time. Elapsed time never depends on this. */
export const TICK_INTERVAL_MS = 250;
export const CHECKPOINT_INTERVAL_MS = 5_000;
/** A tick delta strictly greater than this is a gap: discard it and pause. */
export const GAP_THRESHOLD_MS = 15_000;

/* ---------- Timer state machine ---------- */

/** A cycle is a run of sessions with a break between each: 3 breaks, 4 sessions. */
export interface CycleSlot {
  readonly cycleId: string;
  /** 1 for the first session of the cycle. */
  readonly position: number;
}

export interface SessionProgress {
  readonly id: string;
  readonly logicalDate: LogicalDate;
  readonly cycle: CycleSlot;
  readonly targetMs: number;
  readonly elapsedMs: number;
  readonly startedAt: UtcTimestamp;
  readonly lastHeartbeatAt: UtcTimestamp;
}

export type PauseReason = 'USER' | 'SUSPEND' | 'GAP' | 'APP_QUIT' | 'CRASH_RECOVERY' | 'RESTORED';

/** `status` decides which fields exist, so invalid combinations do not compile. */
export type TimerState =
  | { readonly status: 'IDLE' }
  | {
      readonly status: 'RUNNING';
      readonly session: SessionProgress;
      /** In memory only: monotonic readings mean nothing after a restart. */
      readonly lastTickMonoMs: number;
    }
  | { readonly status: 'PAUSED'; readonly session: SessionProgress; readonly reason: PauseReason }
  | { readonly status: 'COMPLETED'; readonly session: SessionProgress; readonly completedAt: UtcTimestamp }
  | { readonly status: 'ABANDONED'; readonly session: SessionProgress; readonly creditedMs: number };

export type TimerStatus = TimerState['status'];

/** Both clocks read together. Only `monoMs`, a whole number, is used to measure duration. */
export interface Instant {
  readonly monoMs: number;
  readonly utc: UtcTimestamp;
}

export type TimerEvent =
  | {
      readonly type: 'START';
      readonly at: Instant;
      readonly id: string;
      readonly targetMs: number;
      readonly logicalDate: LogicalDate;
      readonly cycle: CycleSlot;
    }
  | { readonly type: 'TICK'; readonly at: Instant }
  | { readonly type: 'PAUSE'; readonly at: Instant; readonly reason: 'USER' | 'SUSPEND' | 'APP_QUIT' }
  | { readonly type: 'RESUME'; readonly at: Instant }
  | { readonly type: 'ABANDON'; readonly at: Instant; readonly creditPartial: boolean }
  /** COMPLETED or ABANDONED back to IDLE, once the user has seen the result. */
  | { readonly type: 'ACKNOWLEDGE' };

export type TransitionResult =
  | {
      readonly ok: true;
      readonly state: TimerState;
      /** PROGRESS: save if a checkpoint is due. TRANSITION: save now. */
      readonly change: 'NONE' | 'PROGRESS' | 'TRANSITION';
    }
  | {
      readonly ok: false;
      readonly error: 'ILLEGAL_TRANSITION' | 'INVALID_TARGET';
      readonly from: TimerStatus;
      readonly event: TimerEvent['type'];
    };

/** Pure: same inputs, same output. Reads no clock and writes nothing. */
export type Transition = (state: TimerState, event: TimerEvent) => TransitionResult;

/** Startup: no row gives IDLE; a RUNNING or PAUSED row always gives PAUSED. */
export type Hydrate = (row: ActiveSessionRow | null) => TimerState;

export interface ActiveSessionRow {
  readonly status: 'RUNNING' | 'PAUSED';
  readonly session: SessionProgress;
}

/* ---------- Breaks and cycles ---------- */

/**
 * Break countdown. OFF unless the timer is COMPLETED. In memory only; never
 * logged or credited, so time asleep simply counts as break time.
 */
export type BreakState =
  | { readonly status: 'OFF' }
  | { readonly status: 'ON'; readonly endsAtMonoMs: number }
  | { readonly status: 'PAUSED'; readonly remainingMs: number };

export interface LastSession {
  readonly cycle: CycleSlot;
  readonly status: 'COMPLETED' | 'ABANDONED';
  readonly logicalDate: LogicalDate;
}

/**
 * Pure. Continues the cycle if breaks are on, the last session was COMPLETED
 * today, and its position <= breakCount. Otherwise position 1 with `newCycleId`.
 */
export type NextCycleSlot = (
  last: LastSession | null,
  settings: Settings,
  today: LogicalDate,
  newCycleId: string,
) => CycleSlot;

/** Pure. Break length after a completed session, or null if none is due. */
export type BreakAfter = (completedPosition: number, settings: Settings) => number | null;

/* ---------- Days and streaks ---------- */

/** Local wall-clock fields; `month` is 1-12. */
export interface LocalTime {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
}

/** A time before the day start gives the previous calendar date. Works on date fields, so DST cannot skew it. */
export type ToLogicalDate = (local: LocalTime, dayStartMinute: number) => LogicalDate;

/** One row of the daily_log view. */
export interface DayRecord {
  readonly logicalDate: LogicalDate;
  readonly goalMinutes: number;
  readonly creditedMs: number;
  readonly sessionCount: number;
}

/** Exact: creditedMs >= goalMinutes * 60_000. Minutes are never rounded first. */
export type IsQualified = (day: DayRecord) => boolean;

export interface StreakResult {
  readonly currentStreak: number;
  readonly todayQualified: boolean;
  /** Set when finishing a session opened on an earlier day would lengthen the streak. */
  readonly pending: { readonly logicalDate: LogicalDate; readonly streakIfCompleted: number } | null;
}

/** Pure. A date missing from `days` is not qualified. */
export type ComputeStreak = (
  days: readonly DayRecord[],
  today: LogicalDate,
  openSession: SessionProgress | null,
) => StreakResult;

/* ---------- Settings ---------- */

/** In the order they are stored: only ever add to the end. The first is made by the app; the rest are files. */
export const SOUND_IDS = ['chime', 'timer', 'helium', 'carbon', 'neon', 'oxygen', 'platinum', 'beeps', 'rooster'] as const;
export type SoundId = (typeof SOUND_IDS)[number];

/** In the order they are stored: only ever add to the end. */
export const PALETTE_IDS = ['midnight', 'daylight', 'dark', 'blossom', 'retro', 'contrast'] as const;
export type PaletteId = (typeof PALETTE_IDS)[number];

export const CUSTOM_IDS = ['custom1', 'custom2', 'custom3'] as const;
export type CustomId = (typeof CUSTOM_IDS)[number];

/** One of the user's own palettes: a ready-made one with up to five colours changed. */
export interface CustomPalette {
  readonly name: string;
  readonly base: PaletteId;
  /** Each 0xRRGGBB, or -1 to use the base's. */
  readonly page: number;
  readonly panel: number;
  readonly text: number;
  readonly focus: number;
  readonly rest: number;
}

export interface Settings {
  readonly defaultSessionMinutes: number;
  readonly breaksEnabled: boolean;
  /** Breaks per cycle; a cycle has breakCount + 1 sessions. */
  readonly breakCount: number;
  readonly breakMinutes: number;
  readonly dailyGoalMinutes: number;
  /** Minutes after local midnight when a new day starts, 0-1439. */
  readonly dayStartMinute: number;
  readonly countPartialAbandoned: boolean;

  /** 0 to 100. Kept while muted. */
  readonly soundVolume: number;
  readonly soundMuted: boolean;
  /** Which sounds play: endings, one minute left, each second of focus, buttons. */
  readonly soundEnds: boolean;
  readonly soundAlmostUp: boolean;
  readonly soundTicking: boolean;
  readonly soundButtons: boolean;
  /** The time's-up window on top of other apps. */
  readonly overlayEnabled: boolean;
  /** What plays when a session or cycle ends, and when a break does. */
  readonly sessionSound: SoundId;
  readonly breakSound: SoundId;

  readonly palette: PaletteId | CustomId;
  /** Null for one that has never been used. */
  readonly customPalettes: Readonly<Record<CustomId, CustomPalette | null>>;
  /** A plain font in place of the pixel ones. */
  readonly plainFont: boolean;

  readonly petVisible: boolean;
  /** Missed days do not harm the pet. The streak is not protected. */
  readonly holiday: boolean;
}

/* ---------- The pet ---------- */

export interface PetRecord {
  readonly name: string;
  readonly adoptedOn: LogicalDate;
}

/** Days on which the pet was on holiday or hidden, first and last included. `to` is null while they last. */
export interface DaysOff {
  readonly from: LogicalDate;
  readonly to: LogicalDate | null;
}

export type PetHealth = 'happy' | 'sad' | 'sick' | 'dead';

export interface PetView extends PetRecord {
  readonly health: PetHealth;
  /** Missed days in a row, up to 3. */
  readonly missedDays: number;
  readonly diedOn: LogicalDate | null;
}

/* ---------- Tasks ---------- */

/** What the user decides about a task. */
export interface TaskDraft {
  readonly name: string;
  /** Assigned time. Null counts up only or, for a subtask, takes a share of its parent's. */
  readonly minutes: number | null;
  /** Days of the week it comes back on: bit 0 is Sunday, 0 is never. A subtask follows its parent. */
  readonly repeatDays: number;
}

export interface TaskRecord extends TaskDraft {
  readonly id: number;
  /** Null for a task that is not a subtask. There is only one level. */
  readonly parentId: number | null;
  /** When it was last ticked off. For a repeating task that holds for that day only. */
  readonly doneOn: LogicalDate | null;
  /** Only a subtask can be: its time still belongs to its parent. */
  readonly deleted: boolean;
}

/** Time spent on a task itself, without its subtasks. */
export interface TaskTime {
  readonly taskId: number;
  readonly totalMs: number;
  readonly todayMs: number;
}

export interface TaskView extends Omit<TaskRecord, 'doneOn' | 'deleted'> {
  /** With a subtask's share worked out. */
  readonly assignedMinutes: number | null;
  /** 'later' is a repeating task on a day it does not come back on. */
  readonly state: 'open' | 'done' | 'later';
  /** With its subtasks. Today's only, if it repeats. */
  readonly spentMs: number;
}

/* ---------- What the app shows ---------- */

export interface AppSnapshot {
  readonly timer: TimerState;
  readonly today: DayRecord;
  readonly streak: StreakResult;
  readonly breakRemainingMs: number | null;
  readonly breakPaused: boolean;
  /** For "Session 2 of 4"; total is 1 when breaks are off. */
  readonly cycle: { readonly position: number; readonly total: number };
  /** Null until one is adopted. A dead one stays until the next is. */
  readonly pet: PetView | null;
  /** Each parent followed by its subtasks. Without tasks finished on earlier days. */
  readonly tasks: readonly TaskView[];
  /** The one that focus time is counted for. */
  readonly currentTaskId: number | null;
  /** Why the latest save failed, or null. It is retried on every tick. */
  readonly saveError: string | null;
}

export type CommandResult =
  | { readonly ok: true; readonly snapshot: AppSnapshot }
  | { readonly ok: false; readonly message: string };
