import { describe, expect, test } from 'vitest';
import { computeStreak, isQualified } from '../../src/core/streak/computeStreak.js';
import { previousDate, toLogicalDate } from '../../src/core/streak/logicalDate.js';
import type { LocalTime } from '../../src/core/types.js';
import { day, minutes, session } from './support/builders.js';

const local = (month: number, date: number, hour: number, minute: number, year = 2026): LocalTime => ({
  year,
  month,
  day: date,
  hour,
  minute,
});

describe('toLogicalDate', () => {
  test.each([
    ['midnight start, 23:59', local(12, 24, 23, 59), 0, '2026-12-24'],
    ['midnight start, 00:00', local(12, 25, 0, 0), 0, '2026-12-25'],
    ['04:30 start, 04:29', local(12, 25, 4, 29), 270, '2026-12-24'],
    ['04:30 start, 04:30', local(12, 25, 4, 30), 270, '2026-12-25'],
    ['back across a month', local(3, 1, 1, 0), 270, '2026-02-28'],
    ['back across a leap day', local(3, 1, 1, 0, 2028), 270, '2028-02-29'],
    ['back across a year', local(1, 1, 1, 0, 2027), 270, '2026-12-31'],
    ['latest possible start, 23:58', local(12, 25, 23, 58), 1439, '2026-12-24'],
  ])('%s', (_name, time, dayStart, expected) => {
    expect(toLogicalDate(time, dayStart)).toBe(expected);
  });

  test('previousDate steps one calendar day', () => {
    expect(previousDate('2026-03-01')).toBe('2026-02-28');
  });
});

describe('isQualified', () => {
  test('exactly the goal qualifies; one millisecond less does not', () => {
    const exact = day('2026-12-24', 60);
    expect(isQualified(exact)).toBe(true);
    expect(isQualified({ ...exact, creditedMs: minutes(60) - 1 })).toBe(false);
  });
});

describe('computeStreak', () => {
  const history = [day('2026-12-21', 60), day('2026-12-22', 90), day('2026-12-23', 60)];

  test('no history is a streak of 0', () => {
    expect(computeStreak([], '2026-12-24', null)).toEqual({ currentStreak: 0, todayQualified: false, pending: null });
  });

  test('today qualified counts today', () => {
    expect(computeStreak([...history, day('2026-12-24', 60)], '2026-12-24', null)).toMatchObject({
      currentStreak: 4,
      todayQualified: true,
    });
  });

  test('today in progress keeps the streak that ended yesterday', () => {
    expect(computeStreak([...history, day('2026-12-24', 10)], '2026-12-24', null)).toMatchObject({
      currentStreak: 3,
      todayQualified: false,
    });
  });

  test('PRD: neither today nor yesterday qualified gives 0', () => {
    expect(computeStreak([...history, day('2026-12-24', 59)], '2026-12-25', null).currentStreak).toBe(0);
  });

  test('a day that is missing altogether breaks the streak', () => {
    const days = [day('2026-12-21', 60), day('2026-12-23', 60), day('2026-12-24', 60)];
    expect(computeStreak(days, '2026-12-24', null).currentStreak).toBe(2);
  });

  test('PRD: each day is judged by its own goal snapshot', () => {
    const days = [day('2026-12-22', 30, 30), day('2026-12-23', 60, 60), day('2026-12-24', 120, 120)];
    expect(computeStreak(days, '2026-12-24', null).currentStreak).toBe(3);
  });

  test('the order of the rows does not matter', () => {
    expect(computeStreak([...history].reverse(), '2026-12-24', null).currentStreak).toBe(3);
  });

  test('rows dated after today are ignored', () => {
    expect(computeStreak([...history, day('2026-12-25', 60)], '2026-12-24', null).currentStreak).toBe(3);
  });

  test('streaks run across month and year ends', () => {
    const days = [day('2026-12-30', 60), day('2026-12-31', 60), day('2027-01-01', 60)];
    expect(computeStreak(days, '2027-01-01', null).currentStreak).toBe(3);
  });
});

describe('pending streak', () => {
  // Three good days, then 40 of 60 minutes on the 24th. It is now the 25th.
  const days = [day('2026-12-22', 60), day('2026-12-23', 60), day('2026-12-24', 40), day('2026-12-25', 0)];

  test("an open session that can still meet yesterday's goal is reported", () => {
    const open = session({ logicalDate: '2026-12-24', targetMs: minutes(25) });
    expect(computeStreak(days, '2026-12-25', open)).toEqual({
      currentStreak: 0,
      todayQualified: false,
      pending: { logicalDate: '2026-12-24', streakIfCompleted: 3 },
    });
  });

  test('a session too short to meet the goal is not reported', () => {
    const open = session({ logicalDate: '2026-12-24', targetMs: minutes(19) });
    expect(computeStreak(days, '2026-12-25', open).pending).toBeNull();
  });

  test("today's own session is ordinary progress, not pending", () => {
    const open = session({ logicalDate: '2026-12-25', targetMs: minutes(60) });
    expect(computeStreak(days, '2026-12-25', open).pending).toBeNull();
  });

  test('nothing is pending when that day already qualified', () => {
    const met = [day('2026-12-24', 60), day('2026-12-25', 0)];
    const open = session({ logicalDate: '2026-12-24', targetMs: minutes(25) });
    expect(computeStreak(met, '2026-12-25', open)).toMatchObject({ currentStreak: 1, pending: null });
  });
});
