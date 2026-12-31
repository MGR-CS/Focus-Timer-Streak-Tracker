import type { LogicalDate, ToLogicalDate } from '../types.js';

// Date.UTC is used only as calendar arithmetic; no time zone is involved.
const format = (utcMs: number): LogicalDate => new Date(utcMs).toISOString().slice(0, 10);

export const toLogicalDate: ToLogicalDate = (local, dayStartMinute) => {
  const beforeDayStart = local.hour * 60 + local.minute < dayStartMinute;
  return format(Date.UTC(local.year, local.month - 1, local.day - (beforeDayStart ? 1 : 0)));
};

const DAY_MS = 86_400_000;
export const previousDate = (date: LogicalDate): LogicalDate => format(Date.parse(date) - DAY_MS);
export const nextDate = (date: LogicalDate): LogicalDate => format(Date.parse(date) + DAY_MS);
