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

/** Weeks of seven, Sunday first; null pads the first and last week. */
export function monthWeeks(month: Month): (LogicalDate | null)[][] {
  const first = new Date(`${month}-01`);
  const length = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const cells: (LogicalDate | null)[] = Array.from({ length: first.getUTCDay() }, () => null);
  for (let day = 1; day <= length; day++) cells.push(`${month}-${String(day).padStart(2, '0')}`);
  while (cells.length % 7 !== 0) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, week) => cells.slice(week * 7, week * 7 + 7));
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
