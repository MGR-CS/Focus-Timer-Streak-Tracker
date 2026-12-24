import { expect, test } from 'vitest';
import { goalPlan } from '../../src/renderer/src/goal.js';
import { minutes } from '../core/support/builders.js';

const plan = (over: Partial<Parameters<typeof goalPlan>[0]> = {}) =>
  goalPlan({ goalMs: minutes(60), creditedMs: 0, done: 0, openTargetMs: null, lengthMs: minutes(25), ...over });

test('a 60-minute goal needs three 25-minute sessions', () => {
  expect(plan()).toEqual({ total: 3, marks: [minutes(25), minutes(50)] });
});

test('sessions that fit exactly need no extra one', () => {
  expect(plan({ goalMs: minutes(50) })).toEqual({ total: 2, marks: [minutes(25)] });
});

test('finished sessions count toward the total', () => {
  expect(plan({ creditedMs: minutes(25), done: 1 })).toEqual({ total: 3, marks: [minutes(50)] });
});

test('one second short of the goal still needs another session', () => {
  expect(plan({ creditedMs: minutes(60) - 1_000, done: 3 }).total).toBe(4);
});

test('an open session counts at its own length', () => {
  expect(plan({ openTargetMs: minutes(50) })).toEqual({ total: 2, marks: [minutes(50)] });
  expect(plan({ openTargetMs: minutes(90) })).toEqual({ total: 1, marks: [] });
});

test('once the goal is met nothing more is needed', () => {
  expect(plan({ creditedMs: minutes(75), done: 3 })).toEqual({ total: 3, marks: [] });
  expect(plan({ creditedMs: minutes(75), done: 3, openTargetMs: minutes(25) })).toEqual({ total: 3, marks: [] });
});
