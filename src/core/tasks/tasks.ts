import type { LogicalDate, TaskDraft, TaskRecord, TaskTime, TaskView } from '../types.js';

export const TASK_LIMITS = { name: 60, minutes: 6_000, everyDay: 127 } as const;

/** Bit 0 is Sunday. */
const isDue = (repeatDays: number, date: LogicalDate): boolean => (repeatDays & (1 << new Date(date).getUTCDay())) !== 0;

/**
 * Pure. The to-do list as it stands today: each parent followed by its subtasks.
 * `open` is the time in the session under way, which `times` leaves out.
 */
export function viewTasks(
  records: readonly TaskRecord[],
  times: readonly TaskTime[],
  open: ReadonlyMap<number, number>,
  today: LogicalDate,
): TaskView[] {
  const timeOf = new Map(times.map((time) => [time.taskId, time]));
  // A repeating task starts afresh each day, so only today's time and tick count.
  const spentOn = (id: number, repeats: boolean): number => {
    const saved = timeOf.get(id);
    return (saved === undefined ? 0 : repeats ? saved.todayMs : saved.totalMs) + (open.get(id) ?? 0);
  };
  const isDone = ({ doneOn }: TaskRecord, repeats: boolean): boolean => (repeats ? doneOn === today : doneOn !== null);

  return records
    .filter((task) => task.parentId === null)
    .flatMap((parent) => {
      const parts = records.filter((task) => task.parentId === parent.id);
      const children = parts.filter((task) => !task.deleted);
      const repeats = parent.repeatDays !== 0;
      const state = isDone(parent, repeats) ? 'done' : repeats && !isDue(parent.repeatDays, today) ? 'later' : 'open';
      const shares = shareOut(parent.minutes, children);
      const subtasks = children.map((child, index): TaskView => {
        const { doneOn: _doneOn, deleted: _deleted, ...rest } = child;
        return {
          ...rest,
          assignedMinutes: shares[index]!,
          state: state === 'open' && isDone(child, repeats) ? 'done' : state,
          spentMs: spentOn(child.id, repeats),
        };
      });
      const { doneOn: _doneOn, deleted: _deleted, ...rest } = parent;
      const spentMs = parts.reduce((sum, part) => sum + spentOn(part.id, repeats), spentOn(parent.id, repeats));
      return [{ ...rest, assignedMinutes: parent.minutes, state, spentMs }, ...subtasks];
    });
}

/** Minutes for each subtask: its own, or an even share of what the others leave. */
function shareOut(total: number | null, children: readonly TaskRecord[]): (number | null)[] {
  if (total === null) return children.map((child) => child.minutes);
  let sharing = children.filter((child) => child.minutes === null).length;
  let left = children.reduce((rest, child) => rest - (child.minutes ?? 0), total);
  return children.map((child) => {
    if (child.minutes !== null) return child.minutes;
    const share = Math.ceil(left / sharing);
    left -= share;
    sharing--;
    return share;
  });
}

/** Why a task cannot be saved like this, or null. `records` has no deleted ones, and `id` is null for a new one. */
export function taskProblem(
  records: readonly TaskRecord[],
  { name, minutes, repeatDays }: TaskDraft,
  id: number | null,
  parentId: number | null,
): string | null {
  if (name.trim() === '' || name.trim().length > TASK_LIMITS.name) {
    return `A task needs a name of at most ${TASK_LIMITS.name} characters.`;
  }
  if (minutes !== null && !(Number.isInteger(minutes) && minutes >= 1 && minutes <= TASK_LIMITS.minutes)) {
    return `Minutes must be a whole number from 1 to ${TASK_LIMITS.minutes}, or blank.`;
  }
  if (!(Number.isInteger(repeatDays) && repeatDays >= 0 && repeatDays <= TASK_LIMITS.everyDay)) return 'Choose days of the week.';

  const parent = records.find((task) => task.id === parentId);
  if (parentId !== null && parent === undefined) return NOT_THERE;
  if (parent !== undefined && parent.parentId !== null) return 'A subtask cannot have subtasks.';

  // The group as it would be: every subtask needs its minutes, or at least one.
  const head = parent ?? { id, name: name.trim(), minutes };
  if (head.minutes === null) return null;
  const others = records.filter((task) => task.parentId !== null && task.parentId === head.id && task.id !== id);
  const needed = [...others.map((task) => task.minutes), ...(parent === undefined ? [] : [minutes])];
  return needed.reduce<number>((sum, each) => sum + (each ?? 1), 0) > head.minutes
    ? `The subtasks need more than the ${head.minutes} min of ${head.name}.`
    : null;
}
export const NOT_THERE = 'That task is no longer there.';

/** The ids of a task and its siblings after moving it one place, or null if it cannot move. */
export function movedOrder(records: readonly TaskRecord[], id: number, by: 1 | -1, today: LogicalDate): number[] | null {
  const task = records.find((each) => each.id === id);
  if (task === undefined) return null;
  const siblings = records.filter((each) => each.parentId === task.parentId);
  // Tasks waiting for another day are listed apart, so step over them, and they over the rest.
  const isLater = ({ repeatDays }: TaskRecord): boolean => repeatDays !== 0 && !isDue(repeatDays, today);
  const from = siblings.indexOf(task);
  let to = from + by;
  while (siblings[to] !== undefined && isLater(siblings[to]!) !== isLater(task)) to += by;
  if (siblings[to] === undefined) return null;
  const order = siblings.map((each) => each.id);
  [order[from], order[to]] = [order[to]!, order[from]!];
  return order;
}
