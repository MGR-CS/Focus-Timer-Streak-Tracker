import type { LogicalDate, ToLogicalDate } from '../types.js';

// Date.UTC is used only as calendar arithmetic; no time zone is involved.
const format = (utcMs: number): LogicalDate => new Date(utcMs).toISOString().slice(0, 10);

export const toLogicalDate: ToLogicalDate = (local, dayStartMinute) => {
  const beforeDayStart = local.hour * 60 + local.minute < dayStartMinute;
  return format(Date.UTC(local.year, local.month - 1, local.day - (beforeDayStart ? 1 : 0)));
};

export function previousDate(date: LogicalDate): LogicalDate {
  return format(Date.parse(date) - 86_400_000);
}
