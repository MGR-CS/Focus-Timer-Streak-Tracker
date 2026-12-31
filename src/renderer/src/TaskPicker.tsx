import type { AppSnapshot, CommandResult } from '../../core/types.js';
import { fullName, isOver, timeText } from './taskText.js';

interface Props {
  readonly snapshot: AppSnapshot;
  readonly run: (command: Promise<CommandResult>) => Promise<boolean>;
}

/** The task being worked on and its time. Not shown until there is something to do. */
export function TaskPicker({ snapshot: { tasks, currentTaskId }, run }: Props) {
  // The current one stays in the list even if a new day has moved it to later.
  const choices = tasks.filter((task) => task.state === 'open' || task.id === currentTaskId);
  const current = tasks.find((task) => task.id === currentTaskId);
  if (choices.length === 0) return null;
  return (
    <div className="working-on">
      <label>
        <span>Working on</span>
        <select
          value={currentTaskId ?? ''}
          onChange={(event) => {
            const { value } = event.target;
            void run(window.focusTimer.selectTask(value === '' ? null : Number(value)));
          }}
        >
          <option value="">No task</option>
          {choices.map((task) => (
            <option key={task.id} value={task.id}>
              {fullName(task, tasks)}
            </option>
          ))}
        </select>
      </label>
      {current !== undefined && (
        <strong className={isOver(current) ? 'task-time over' : 'task-time'}>{timeText(current)}</strong>
      )}
    </div>
  );
}
