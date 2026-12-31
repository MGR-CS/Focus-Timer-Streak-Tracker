import { TASK_LIMITS } from '../../core/tasks/tasks.js';
import type { TaskView } from '../../core/types.js';
import { formatClock } from './text.js';

export const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

const wholeSeconds = (ms: number): number => Math.floor(ms / 1_000) * 1_000;

/** Time spent out of the assigned time, such as 2:14 / 5:00. It goes on past it: 7:00 / 5:00. */
export function timeText({ assignedMinutes, spentMs }: TaskView): string {
  const spent = formatClock(wholeSeconds(spentMs));
  return assignedMinutes === null ? spent : `${spent} / ${formatClock(assignedMinutes * 60_000)}`;
}

/** The same in whole minutes, for the list. Nothing for a task with no limit that was never worked on. */
export function rowText({ assignedMinutes, spentMs }: TaskView): string {
  const spent = Math.floor(spentMs / 60_000);
  if (assignedMinutes !== null) return `${spent}/${assignedMinutes} min`;
  return spentMs === 0 ? '' : `${spent} min`;
}

export const isOver = ({ assignedMinutes, spentMs }: TaskView): boolean =>
  assignedMinutes !== null && wholeSeconds(spentMs) > assignedMinutes * 60_000;

export function repeatText(repeatDays: number): string {
  if (repeatDays === TASK_LIMITS.everyDay) return 'Every day';
  if (repeatDays === 0b0111110) return 'Weekdays';
  if (repeatDays === 0b1000001) return 'Weekends';
  return WEEKDAY_NAMES.filter((_, day) => (repeatDays & (1 << day)) !== 0)
    .map((name) => name.slice(0, 3))
    .join(', ');
}

/** A subtask with its parent's name in front, for where it is shown alone. */
export function fullName(task: TaskView, tasks: readonly TaskView[]): string {
  const parent = tasks.find((each) => each.id === task.parentId);
  return parent === undefined ? task.name : `${parent.name}: ${task.name}`;
}
