import { describe, expect, test } from 'vitest';
import { movedOrder, taskProblem, viewTasks } from '../../src/core/tasks/tasks.js';
import type { TaskRecord, TaskTime } from '../../src/core/types.js';
import { minutes } from './support/builders.js';

const TODAY = '2026-12-31'; // a Thursday
const THURSDAY = 1 << 4;
const FRIDAY = 1 << 5;
const task = (id: number, over: Partial<TaskRecord> = {}): TaskRecord => ({
  id,
  parentId: null,
  name: `Task ${id}`,
  minutes: null,
  repeatDays: 0,
  doneOn: null,
  deleted: false,
  ...over,
});
const spent = (taskId: number, total: number, today = 0): TaskTime => ({ taskId, totalMs: minutes(total), todayMs: minutes(today) });
const view = (tasks: TaskRecord[], times: TaskTime[] = [], open = new Map<number, number>()) =>
  new Map(viewTasks(tasks, times, open, TODAY).map((shown) => [shown.id, shown]));

describe('subtasks share their parent’s time', () => {
  const shares = (parent: number | null, ...own: (number | null)[]) => {
    const shown = view([task(1, { minutes: parent }), ...own.map((m, i) => task(i + 2, { parentId: 1, minutes: m }))]);
    return own.map((_, i) => shown.get(i + 2)!.assignedMinutes);
  };

  test('evenly, in whole minutes that add up', () => {
    expect(shares(60, null, null)).toEqual([30, 30]);
    expect(shares(50, null, null, null)).toEqual([17, 17, 16]);
  });

  test('after those with minutes of their own', () => {
    expect(shares(60, 20, null, null)).toEqual([20, 20, 20]);
    expect(shares(60, 20, 30)).toEqual([20, 30]);
  });

  test('or have none if the parent has none', () => {
    expect(shares(null, null, 15)).toEqual([null, 15]);
  });

  test('time on a subtask is also time on its parent, never the other way round', () => {
    const shown = view([task(1, { minutes: 60 }), task(2, { parentId: 1 })], [spent(1, 5), spent(2, 10)]);
    expect([shown.get(1)!.spentMs, shown.get(2)!.spentMs]).toEqual([minutes(15), minutes(10)]);
  });
});

test('time in the open session is added to what was saved', () => {
  const shown = view([task(1), task(2, { parentId: 1 })], [spent(2, 10)], new Map([[2, 5_000]]));
  expect([shown.get(1)!.spentMs, shown.get(2)!.spentMs]).toEqual([605_000, 605_000]);
});

describe('repeating tasks', () => {
  test('count only the time spent today; others count all of it', () => {
    const shown = view([task(1, { repeatDays: 127 }), task(2, { parentId: 1 }), task(3)], [spent(1, 50, 5), spent(2, 20, 10), spent(3, 50, 5)]);
    expect([1, 2, 3].map((id) => shown.get(id)!.spentMs / 60_000)).toEqual([15, 10, 50]);
  });

  test('are ticked for one day only, subtasks included', () => {
    const states = (doneOn: string) => {
      const shown = view([task(1, { repeatDays: 127, doneOn }), task(2, { parentId: 1, doneOn })]);
      return [shown.get(1)!.state, shown.get(2)!.state];
    };
    expect(states(TODAY)).toEqual(['done', 'done']);
    expect(states('2026-12-30')).toEqual(['open', 'open']);
  });

  test('wait for their days', () => {
    const shown = view([task(1, { repeatDays: THURSDAY }), task(2, { repeatDays: FRIDAY }), task(3, { parentId: 2 })]);
    expect([1, 2, 3].map((id) => shown.get(id)!.state)).toEqual(['open', 'later', 'later']);
  });
});

test('other tasks stay ticked', () => {
  const shown = view([task(1, { doneOn: '2026-12-01' }), task(2), task(3, { parentId: 2, doneOn: '2026-12-01' })]);
  expect([1, 2, 3].map((id) => shown.get(id)!.state)).toEqual(['done', 'open', 'done']);
});

test('each parent is followed by its subtasks', () => {
  const ids = viewTasks([task(5), task(2), task(9, { parentId: 2 }), task(7, { parentId: 5 })], [], new Map(), TODAY).map((t) => t.id);
  expect(ids).toEqual([5, 7, 2, 9]);
});

describe('what a task may be', () => {
  const parent = task(1, { name: 'Essay', minutes: 30 });
  const existing = [parent, task(2, { parentId: 1, minutes: 20 })];
  const draft = { name: 'New', minutes: null, repeatDays: 0 };

  test.each([
    ['a plain one', draft, null, null, null],
    ['no name', { ...draft, name: '  ' }, null, null, 'A task needs a name of at most 60 characters.'],
    ['a long name', { ...draft, name: 'x'.repeat(61) }, null, null, 'A task needs a name of at most 60 characters.'],
    ['no time at all', { ...draft, minutes: 0 }, null, null, 'Minutes must be a whole number from 1 to 6000, or blank.'],
    ['part of a minute', { ...draft, minutes: 1.5 }, null, null, 'Minutes must be a whole number from 1 to 6000, or blank.'],
    ['a subtask that fits exactly', { ...draft, minutes: 10 }, null, 1, null],
    ['a subtask that does not', { ...draft, minutes: 11 }, null, 1, 'The subtasks need more than the 30 min of Essay.'],
    ['a subtask of a subtask', draft, null, 2, 'A subtask cannot have subtasks.'],
    ['a parent cut below its subtasks', { ...draft, name: 'Essay', minutes: 19 }, 1, null, 'The subtasks need more than the 19 min of Essay.'],
    ['a parent with no limit', { ...draft, name: 'Essay' }, 1, null, null],
    ['a subtask made longer', { ...draft, minutes: 31 }, 2, 1, 'The subtasks need more than the 30 min of Essay.'],
  ] as const)('%s', (_name, over, id, parentId, problem) => {
    expect(taskProblem(existing, over, id, parentId)).toBe(problem);
  });
});

describe('moving', () => {
  const tasks = [task(1), task(2, { repeatDays: FRIDAY }), task(3), task(4, { parentId: 3 }), task(5, { parentId: 3 })];
  test.each([
    [3, -1, [3, 2, 1]], // past the one that is not shown today
    [1, 1, [3, 2, 1]],
    [1, -1, null],
    [5, -1, [5, 4]],
    [5, 1, null],
    [2, 1, null],
  ] as const)('task %i by %i', (id, by, order) => {
    expect(movedOrder(tasks, id, by, TODAY)).toEqual(order);
  });
});
