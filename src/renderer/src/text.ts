import { invalidSettings, SETTING_LIMITS } from '../../core/settings/settings.js';
import type { AppSnapshot, LogicalDate, PauseReason, Settings } from '../../core/types.js';

/** Time left, rounded up so that 0:00 appears only at the end. */
export function formatClock(ms: number): string {
  const seconds = Math.ceil(ms / 1_000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** Time done, rounded down so that it never claims more than was logged. */
export function formatDuration(ms: number): string {
  const seconds = Math.floor(ms / 1_000);
  const parts = [];
  if (seconds >= 60 || seconds === 0) parts.push(`${Math.floor(seconds / 60)} min`);
  if (seconds % 60 > 0) parts.push(`${seconds % 60} s`);
  return parts.join(' ');
}

// A logical date has no time zone; reading and printing it as UTC keeps it unshifted.
const DAY = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
const DATE = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const MONTH = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const TIME = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });

export const formatDay = (date: LogicalDate): string => DAY.format(new Date(date));
export const formatDate = (date: LogicalDate): string => DATE.format(new Date(date));
export const formatMonth = (month: string): string => MONTH.format(new Date(`${month}-01`));
export const formatShortMonth = (month: string): string => formatMonth(month).slice(0, 3);
export const formatTime = (utc: string): string => TIME.format(new Date(utc));

export const plural = (n: number, noun: string): string => `${n} ${noun}${n === 1 ? '' : 's'}`;

export interface TimerText {
  readonly label: string;
  /** Null when no time is running down: the next session's length is shown instead. */
  readonly clockMs: number | null;
  /** Usually empty: only what the rest of the screen does not already show. */
  readonly detail: string;
  readonly notice: string | null;
}

/** Only pauses the user did not make need explaining. */
const PAUSE_NOTICE: Record<PauseReason, string | null> = {
  USER: null,
  APP_QUIT: null,
  RESTORED: null,
  SUSPEND: 'Paused because the computer went to sleep. Time asleep was not counted.',
  GAP: 'Paused because the computer slept or stopped responding. That time was not counted.',
  CRASH_RECOVERY: 'The app closed unexpectedly. This session was restored from its last save, at most 10 seconds behind.',
};

export function describeTimer({ timer, today, breakRemainingMs, breakPaused, cycle }: AppSnapshot): TimerText {
  switch (timer.status) {
    case 'IDLE':
      return { label: 'Ready', clockMs: null, detail: '', notice: null };
    case 'RUNNING':
    case 'PAUSED': {
      const { targetMs, elapsedMs, logicalDate } = timer.session;
      return {
        label: timer.status === 'RUNNING' ? 'Focusing' : 'Paused',
        clockMs: targetMs - elapsedMs,
        // Past the start of a new day, this explains why today's goal will not move.
        detail: logicalDate === today.logicalDate ? '' : `Counts toward ${formatDay(logicalDate)}.`,
        notice: timer.status === 'PAUSED' ? PAUSE_NOTICE[timer.reason] : null,
      };
    }
    case 'COMPLETED': {
      const cycleDone = cycle.total > 1 && cycle.position === cycle.total;
      return {
        label: breakRemainingMs === null ? 'Finished' : breakPaused ? 'Break paused' : 'Break',
        clockMs: breakRemainingMs,
        detail: cycleDone ? 'That was the last session of this cycle.' : '',
        notice: null,
      };
    }
    case 'ABANDONED':
      return {
        label: 'Stopped',
        clockMs: null,
        detail: `${formatDuration(timer.session.elapsedMs)}, ${timer.creditedMs > 0 ? 'counted' : 'not counted'}.`,
        notice: null,
      };
  }
}

/** Wording of the time's-up window, for a finished session. */
export function describeOverlay({ breakRemainingMs, breakPaused, cycle }: AppSnapshot): { title: string; detail: string } {
  if (breakRemainingMs !== null) {
    return { title: 'Session done', detail: `${breakPaused ? 'Break paused' : 'Break'}: ${formatClock(breakRemainingMs)} left` };
  }
  if (cycle.position < cycle.total) return { title: 'Break over', detail: 'Ready for the next session?' };
  return { title: 'Session done', detail: cycle.total > 1 ? 'That was the last one of this cycle.' : 'Well done.' };
}

const SETTING_NAMES = {
  defaultSessionMinutes: 'Session length',
  breakCount: 'Number of breaks',
  breakMinutes: 'Break length',
  dailyGoalMinutes: 'Daily goal',
  dayStartMinute: 'Day start',
  soundVolume: 'Volume',
} as const;

export function settingProblems(settings: Settings): string[] {
  return invalidSettings(settings).map((key) => {
    if (key === 'dayStartMinute') return 'Day start must be a time, such as 4:30 AM.';
    const name = key as Exclude<keyof typeof SETTING_NAMES, 'dayStartMinute'>;
    const { min, max } = SETTING_LIMITS[name];
    return `${SETTING_NAMES[name]} must be a whole number from ${min} to ${max}.`;
  });
}
