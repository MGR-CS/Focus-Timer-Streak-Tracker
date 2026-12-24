import { describe, expect, test } from 'vitest';
import { dayResult, monthOf, monthWeeks, shiftMonth } from '../../src/renderer/src/calendar.js';
import { day, minutes } from '../core/support/builders.js';

test('a month is laid out in Sunday-first weeks', () => {
  const weeks = monthWeeks('2026-12');
  expect(weeks).toHaveLength(5);
  expect(weeks[0]).toEqual([null, null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']);
  expect(weeks[4]).toEqual(['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', null, null]);
});

test('leap years have a 29 February', () => {
  expect(monthWeeks('2028-02').flat().filter(Boolean)).toHaveLength(29);
});

test('months step across year ends', () => {
  expect(shiftMonth('2026-12', 1)).toBe('2027-01');
  expect(shiftMonth('2027-01', -1)).toBe('2026-12');
  expect(monthOf('2026-12-24')).toBe('2026-12');
});

describe('dayResult', () => {
  const today = '2026-12-24';

  test('a met day', () => {
    expect(dayResult(day('2026-12-23', 75), '2026-12-23', today)).toEqual({
      kind: 'met',
      text: 'Goal met: 75 min of 60 min.',
    });
  });

  test('a missed day says by how much, to the second', () => {
    const short = { ...day('2026-12-23', 0), creditedMs: minutes(60) - 1_000 };
    expect(dayResult(short, '2026-12-23', today)).toEqual({
      kind: 'missed',
      text: 'Goal missed: 59 min 59 s of 60 min.',
    });
  });

  test('today is open until the goal is met', () => {
    expect(dayResult(day(today, 10), today, today)).toEqual({ kind: 'open', text: 'In progress: 10 min of 60 min.' });
    expect(dayResult(day(today, 60), today, today).kind).toBe('met');
  });

  test('a past day without a record, and a future day', () => {
    expect(dayResult(undefined, '2026-12-20', today)).toEqual({ kind: 'none', text: 'No sessions recorded.' });
    expect(dayResult(undefined, '2026-12-25', today).kind).toBe('future');
  });
});
