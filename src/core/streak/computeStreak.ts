import type { ComputeStreak, DayRecord, IsQualified, LogicalDate } from '../types.js';
import { previousDate } from './logicalDate.js';

export const isQualified: IsQualified = (day) => day.creditedMs >= day.goalMinutes * 60_000;

export const computeStreak: ComputeStreak = (days, today, openSession) => {
  const byDate = new Map(days.map((day) => [day.logicalDate, day]));
  const currentStreak = count(byDate, today);
  const result = { currentStreak, todayQualified: qualifies(byDate, today), pending: null };

  if (openSession === null || openSession.logicalDate >= today) return result;

  // What would the streak be if the open session, begun on an earlier day, finished?
  const { logicalDate, targetMs } = openSession;
  const day = byDate.get(logicalDate);
  if (day === undefined) return result;
  const finished = new Map(byDate).set(logicalDate, { ...day, creditedMs: day.creditedMs + targetMs });
  const streakIfCompleted = count(finished, today);
  return streakIfCompleted > currentStreak ? { ...result, pending: { logicalDate, streakIfCompleted } } : result;
};

/** Consecutive qualified days ending today or, while today is in progress, yesterday. */
function count(byDate: ReadonlyMap<LogicalDate, DayRecord>, today: LogicalDate): number {
  let date = qualifies(byDate, today) ? today : previousDate(today);
  let streak = 0;
  while (qualifies(byDate, date)) {
    streak++;
    date = previousDate(date);
  }
  return streak;
}

function qualifies(byDate: ReadonlyMap<LogicalDate, DayRecord>, date: LogicalDate): boolean {
  const day = byDate.get(date);
  return day !== undefined && isQualified(day);
}
