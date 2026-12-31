import { describe, expect, test } from 'vitest';
import { momentBetween, overlayAfter, timeToEnd } from '../../src/core/moments.js';
import type { AppSnapshot, TimerState } from '../../src/core/types.js';
import { at, day, minutes, paused, running, session } from './support/builders.js';

const snapshot = (timer: TimerState, breakRemainingMs: number | null = null): AppSnapshot => ({
  timer,
  today: day('2026-12-24', 0),
  streak: { currentStreak: 0, todayQualified: false, pending: null },
  breakRemainingMs,
  breakPaused: false,
  cycle: { position: 1, total: 4 },
  pet: null,
  tasks: [],
  currentTaskId: null,
  saveError: null,
});
const finished: TimerState = { status: 'COMPLETED', session: session(), completedAt: at(0).utc };
const stopped: TimerState = { status: 'ABANDONED', session: session(), creditedMs: 0 };
/** A 50-minute session with this much left. */
const left = (ms: number): AppSnapshot => snapshot(running({ elapsedMs: minutes(50) - ms }));

describe('momentBetween', () => {
  test.each<[string, AppSnapshot | null, AppSnapshot, string | null]>([
    ['a session that leads to a break', left(500), snapshot(finished, 300_000), 'sessionEnd'],
    ['a session with no break after it', left(500), snapshot(finished), 'cycleEnd'],
    ['a break that runs out', snapshot(finished, 900), snapshot(finished), 'breakEnd'],
    ['a session reaching its last minute', left(60_500), left(59_500), 'almostUp'],
    ['a session with exactly a minute left', left(60_500), left(60_000), 'almostUp'],
    ['a break reaching its last minute', snapshot(finished, 60_500), snapshot(finished, 59_500), 'almostUp'],
    ['a second passing', left(300_000), left(299_000), 'tick'],
    ['a second passing in the last minute', left(59_500), left(58_500), 'tick'],
    ['opening the app', null, snapshot(finished), null],
    ['opening the app mid-session', null, left(300_000), null],
    ['starting a one-minute session', snapshot({ status: 'IDLE' }), left(60_000), null],
    ['a second of the break passing', snapshot(finished, 5_000), snapshot(finished, 4_000), null],
    ['skipping a break', snapshot(finished, 200_000), snapshot(finished), null],
    ['starting the next session during a break', snapshot(finished, 900), left(60_000), null],
    ['pausing', left(300_000), snapshot(paused()), null],
    ['resuming', snapshot(paused()), snapshot(running()), null],
    ['stopping', left(300_000), snapshot(stopped), null],
    ['dismissing a finished session', snapshot(finished), snapshot({ status: 'IDLE' }), null],
  ])('%s', (_name, before, after, moment) => {
    expect(momentBetween(before, after)).toBe(moment);
  });
});

test('timeToEnd is known only while something counts down', () => {
  expect(timeToEnd(left(20_000))).toBe(20_000);
  expect(timeToEnd(snapshot(finished, 9_000))).toBe(9_000);
  expect(timeToEnd({ ...snapshot(finished, 9_000), breakPaused: true })).toBeNull();
  for (const timer of [finished, stopped, paused(), { status: 'IDLE' } as const]) expect(timeToEnd(snapshot(timer))).toBeNull();
});

describe('overlayAfter', () => {
  const inBreak = snapshot(finished, 200_000);

  test('it opens when a session or a break ends', () => {
    expect(overlayAfter(false, left(500), inBreak)).toBe(true);
    expect(overlayAfter(false, left(500), snapshot(finished))).toBe(true);
    expect(overlayAfter(false, snapshot(finished, 900), snapshot(finished))).toBe(true);
  });

  test('it stays while the break runs, and does not come back once closed', () => {
    const later = snapshot(finished, 199_000);
    expect(overlayAfter(true, inBreak, later)).toBe(true);
    expect(overlayAfter(false, inBreak, later)).toBe(false);
  });

  test('it closes by itself when the timer moves on', () => {
    expect(overlayAfter(true, inBreak, snapshot(running()))).toBe(false);
    expect(overlayAfter(true, inBreak, snapshot(finished))).toBe(false); // skipped or slept through
    expect(overlayAfter(true, snapshot(finished), snapshot({ status: 'IDLE' }))).toBe(false);
  });

  test('ticks and the last minute do not open it', () => {
    expect(overlayAfter(false, left(60_500), left(59_500))).toBe(false);
    expect(overlayAfter(false, left(300_000), left(299_000))).toBe(false);
  });
});
