import { describe, expect, test } from 'vitest';
import type { AppSnapshot, TimerState } from '../../src/core/types.js';
import { describeOverlay, describeTimer, formatClock, formatDay, formatDuration, settingProblems } from '../../src/renderer/src/text.js';
import { at, day, minutes, paused, running, session, settings } from '../core/support/builders.js';

const snapshot = (timer: TimerState, over: Partial<AppSnapshot> = {}): AppSnapshot => ({
  timer,
  today: day('2026-12-24', 0),
  streak: { currentStreak: 0, todayQualified: false, pending: null },
  breakRemainingMs: null,
  breakPaused: false,
  cycle: { position: 2, total: 4 },
  pet: null,
  tasks: [],
  currentTaskId: null,
  saveError: null,
  ...over,
});

test.each([
  [minutes(25), '25:00'],
  [minutes(25) - 1, '25:00'],
  [minutes(25) - 1_000, '24:59'],
  [1, '0:01'],
  [0, '0:00'],
  [minutes(600), '600:00'],
])('formatClock(%i) counts down as %s', (ms, text) => {
  expect(formatClock(ms)).toBe(text);
});

test.each([
  [minutes(60) - 1, '59 min 59 s'],
  [minutes(60), '60 min'],
  [45_900, '45 s'],
  [0, '0 min'],
])('formatDuration(%i) never rounds up: %s', (ms, text) => {
  expect(formatDuration(ms)).toBe(text);
});

test('formatDay names the date whatever time zone the computer is in', () => {
  expect(formatDay('2026-12-24')).toBe('Thu, Dec 24');
});

describe('describeTimer', () => {
  test('running shows only the state and the time left', () => {
    expect(describeTimer(snapshot(running({ elapsedMs: minutes(10) })))).toEqual({
      label: 'Focusing',
      clockMs: minutes(40),
      detail: '',
      notice: null,
    });
  });

  test('the day a session counts toward is named only when it is not today', () => {
    const late = snapshot(running(), { today: day('2026-12-25', 0) });
    expect(describeTimer(late).detail).toBe('Counts toward Thu, Dec 24.');
  });

  test('only pauses the user did not make are explained', () => {
    for (const reason of ['USER', 'APP_QUIT', 'RESTORED'] as const) {
      expect(describeTimer(snapshot({ ...paused(), reason })).notice).toBeNull();
    }
    for (const reason of ['SUSPEND', 'GAP', 'CRASH_RECOVERY'] as const) {
      expect(describeTimer(snapshot({ ...paused(), reason })).notice).toMatch(/\.$/);
    }
  });

  test('a finished session shows its break, or that the cycle is done', () => {
    const done: TimerState = { status: 'COMPLETED', session: session(), completedAt: at(0).utc };
    expect(describeTimer(snapshot(done, { breakRemainingMs: minutes(4) }))).toEqual({
      label: 'Break',
      clockMs: minutes(4),
      detail: '',
      notice: null,
    });
    expect(describeTimer(snapshot(done))).toMatchObject({ label: 'Finished', clockMs: null, detail: '' });
    expect(describeTimer(snapshot(done, { cycle: { position: 4, total: 4 } })).detail).toBe(
      'That was the last session of this cycle.',
    );
  });

  test('a stopped session says whether it counted', () => {
    const stopped = (creditedMs: number): string =>
      describeTimer(snapshot({ status: 'ABANDONED', session: session({ elapsedMs: 65_000 }), creditedMs })).detail;
    expect(stopped(0)).toBe('1 min 5 s, not counted.');
    expect(stopped(65_000)).toBe('1 min 5 s, counted.');
  });
});

test('settingProblems says how to fix each value', () => {
  expect(settingProblems(settings())).toEqual([]);
  expect(settingProblems(settings({ breakCount: 0, dailyGoalMinutes: Number.NaN }))).toEqual([
    'Number of breaks must be a whole number from 1 to 20.',
    'Daily goal must be a whole number from 1 to 1440.',
  ]);
});

test('the time\'s-up window says what ended and what comes next', () => {
  const done: TimerState = { status: 'COMPLETED', session: session(), completedAt: at(0).utc };
  const words = (over: Partial<AppSnapshot>) => describeOverlay(snapshot(done, over));
  expect(words({ breakRemainingMs: 299_000 })).toEqual({ title: 'Session done', detail: 'Break: 4:59 left' });
  expect(words({})).toEqual({ title: 'Break over', detail: 'Ready for the next session?' });
  expect(words({ cycle: { position: 4, total: 4 } }).detail).toBe('That was the last one of this cycle.');
  expect(words({ cycle: { position: 1, total: 1 } })).toEqual({ title: 'Session done', detail: 'Well done.' });
});

test('a paused break says so, on the page and in the time is up window', () => {
  const finished: TimerState = { status: 'COMPLETED', session: session(), completedAt: at(0).utc };
  const paused = snapshot(finished, { breakRemainingMs: 125_000, breakPaused: true });
  expect(describeTimer(paused)).toMatchObject({ label: 'Break paused', clockMs: 125_000 });
  expect(describeOverlay(paused).detail).toBe('Break paused: 2:05 left');
});
