import { describe, expect, test } from 'vitest';
import type { AppSnapshot, TimerState } from '../../src/core/types.js';
import { soundFor } from '../../src/renderer/src/sounds.js';
import { at, day, paused, running, session } from '../core/support/builders.js';

const snapshot = (timer: TimerState, breakRemainingMs: number | null = null): AppSnapshot => ({
  timer,
  today: day('2026-12-24', 0),
  streak: { currentStreak: 0, todayQualified: false, pending: null },
  breakRemainingMs,
  cycle: { position: 1, total: 4 },
  saveError: null,
});
const finished: TimerState = { status: 'COMPLETED', session: session(), completedAt: at(0).utc };
const stopped: TimerState = { status: 'ABANDONED', session: session(), creditedMs: 0 };

describe('soundFor', () => {
  test('a session that leads to a break', () => {
    expect(soundFor(snapshot(running()), snapshot(finished, 300_000))).toBe('sessionEnd');
  });

  test('a session with no break after it finishes the whole cycle', () => {
    expect(soundFor(snapshot(running()), snapshot(finished))).toBe('cycleEnd');
  });

  test('a break that runs out', () => {
    expect(soundFor(snapshot(finished, 900), snapshot(finished))).toBe('breakEnd');
  });

  test.each<[string, AppSnapshot | null, AppSnapshot]>([
    ['opening the app', null, snapshot(finished)],
    ['a second passing', snapshot(running()), snapshot(running({ elapsedMs: 1_000 }))],
    ['a second of the break passing', snapshot(finished, 5_000), snapshot(finished, 4_000)],
    ['skipping a break', snapshot(finished, 200_000), snapshot(finished)],
    ['starting the next session during a break', snapshot(finished, 900), snapshot(running())],
    ['pausing', snapshot(running()), snapshot(paused())],
    ['stopping', snapshot(running()), snapshot(stopped)],
    ['dismissing a finished session', snapshot(finished), snapshot({ status: 'IDLE' })],
  ])('%s is silent', (_name, before, after) => {
    expect(soundFor(before, after)).toBeNull();
  });
});
