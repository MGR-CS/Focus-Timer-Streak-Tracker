import { describe, expect, test } from 'vitest';
import { breakAfter, nextCycleSlot } from '../../src/core/cycle/cycle.js';
import type { LastSession } from '../../src/core/types.js';
import { settings } from './support/builders.js';

const TODAY = '2026-12-24';
const last = (position: number, over: Partial<LastSession> = {}): LastSession => ({
  cycle: { cycleId: 'old', position },
  status: 'COMPLETED',
  logicalDate: TODAY,
  ...over,
});
const FRESH = { cycleId: 'new', position: 1 };

describe('breakAfter', () => {
  test('3 breaks: one after sessions 1, 2 and 3, none after 4', () => {
    expect([1, 2, 3, 4].map((position) => breakAfter(position, settings()))).toEqual([5, 5, 5, null]);
  });

  test('breaks off gives none', () => {
    expect(breakAfter(1, settings({ breaksEnabled: false }))).toBeNull();
  });
});

describe('nextCycleSlot', () => {
  test('continues the cycle after a completed session', () => {
    expect(nextCycleSlot(last(2), settings(), TODAY, 'new')).toEqual({ cycleId: 'old', position: 3 });
  });

  test('the session after the last break is still in the cycle', () => {
    expect(nextCycleSlot(last(3), settings(), TODAY, 'new')).toEqual({ cycleId: 'old', position: 4 });
  });

  test.each<[string, LastSession | null, Parameters<typeof settings>[0]]>([
    ['there is no earlier session', null, {}],
    ['the cycle is finished', last(4), {}],
    ['the last session was stopped', last(2, { status: 'ABANDONED' }), {}],
    ['a new day has started', last(2, { logicalDate: '2026-12-23' }), {}],
    ['breaks were turned off', last(2), { breaksEnabled: false }],
    ['the break count was lowered below the current place', last(3), { breakCount: 2 }],
  ])('starts a new cycle when %s', (_name, previous, over) => {
    expect(nextCycleSlot(previous, settings(over), TODAY, 'new')).toEqual(FRESH);
  });
});
