import { isQualified } from '../../core/streak/computeStreak.js';
import type { DayRecord, LogicalDate } from '../../core/types.js';
import { formatDuration } from './text.js';

/** YYYY-MM. */
export type Month = string;

export const monthOf = (date: LogicalDate): Month => date.slice(0, 7);

export function shiftMonth(month: Month, by: number): Month {
  const date = new Date(`${month}-01`);
  date.setUTCMonth(date.getUTCMonth() + by);
  return monthOf(date.toISOString());
}

/** The twelve months of the year that `month` is in. */
export function monthsOfYear(month: Month): Month[] {
  return Array.from({ length: 12 }, (_, i) => `${month.slice(0, 4)}-${String(i + 1).padStart(2, '0')}`);
}

/** Weeks of seven, Sunday first; null pads the first and last week. */
export function monthWeeks(month: Month): (LogicalDate | null)[][] {
  const first = new Date(`${month}-01`);
  const length = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const cells: (LogicalDate | null)[] = Array.from({ length: first.getUTCDay() }, () => null);
  for (let day = 1; day <= length; day++) cells.push(`${month}-${String(day).padStart(2, '0')}`);
  while (cells.length % 7 !== 0) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, week) => cells.slice(week * 7, week * 7 + 7));
}

/** How far the day got toward its goal: 0 nothing, 1 to 3 by thirds, 4 only when it was met. */
export type DayLevel = 0 | 1 | 2 | 3 | 4;

export function dayLevel(day: DayRecord | undefined): DayLevel {
  if (day === undefined || day.creditedMs === 0) return 0;
  if (isQualified(day)) return 4;
  return (1 + Math.floor((3 * day.creditedMs) / (day.goalMinutes * 60_000))) as DayLevel;
}

export interface DayResult {
  readonly kind: 'met' | 'missed' | 'open' | 'none' | 'future';
  readonly text: string;
}

export function dayResult(day: DayRecord | undefined, date: LogicalDate, today: LogicalDate): DayResult {
  if (date > today) return { kind: 'future', text: 'This day has not started.' };
  if (day === undefined) return { kind: 'none', text: 'No sessions recorded.' };
  const amount = `${formatDuration(day.creditedMs)} of ${day.goalMinutes} min.`;
  if (isQualified(day)) return { kind: 'met', text: `Goal met: ${amount}` };
  if (date === today) return { kind: 'open', text: `In progress: ${amount}` };
  return { kind: 'missed', text: `Goal missed: ${amount}` };
}
