import { expect, test } from 'vitest';
import type { TaskView } from '../../src/core/types.js';
import { isOver, repeatText, rowText, timeText } from '../../src/renderer/src/taskText.js';

const task = (assignedMinutes: number | null, spentMs: number): TaskView => ({
  id: 1,
  parentId: null,
  name: 'Essay',
  minutes: assignedMinutes,
  repeatDays: 0,
  assignedMinutes,
  state: 'open',
  spentMs,
});

// Assigned minutes, time spent, then: on the timer page, in the list, over the limit or not.
test.each([
  [5, 0, '0:00 / 5:00', '0/5 min', false],
  [5, 134_999, '2:14 / 5:00', '2/5 min', false],
  [5, 300_000, '5:00 / 5:00', '5/5 min', false],
  [5, 300_999, '5:00 / 5:00', '5/5 min', false],
  [5, 301_000, '5:01 / 5:00', '5/5 min', true],
  [5, 420_000, '7:00 / 5:00', '7/5 min', true],
  [90, 0, '0:00 / 90:00', '0/90 min', false],
  [null, 0, '0:00', '', false],
  [null, 45_000, '0:45', '0 min', false],
  [null, 420_000, '7:00', '7 min', false],
])('%o min with %i ms spent: %s, %s', (minutes, spent, clock, row, over) => {
  const shown = task(minutes, spent);
  expect([timeText(shown), rowText(shown), isOver(shown)]).toEqual([clock, row, over]);
});

test.each([
  [0, ''],
  [127, 'Every day'],
  [62, 'Weekdays'],
  [65, 'Weekends'],
  [0b0101010, 'Mon, Wed, Fri'],
])('repeating on %i reads %o', (days, text) => {
  expect(repeatText(days)).toBe(text);
});
