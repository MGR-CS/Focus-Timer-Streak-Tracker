import { useState } from 'react';
import { TASK_LIMITS } from '../../core/tasks/tasks.js';
import type { CommandResult, TaskView } from '../../core/types.js';
import { WEEKDAY_NAMES } from './taskText.js';

export type Run = (command: Promise<CommandResult>) => Promise<boolean>;

/** Blank means no assigned time. Anything else is checked by the core. */
export const toMinutes = (text: string): number | null => (text.trim() === '' ? null : Number(text));

interface Props {
  readonly task: TaskView;
  readonly run: Run;
  readonly onClose: () => void;
}

export function TaskEditor({ task, run, onClose }: Props) {
  const [name, setName] = useState(task.name);
  const [minutes, setMinutes] = useState(task.minutes === null ? '' : String(task.minutes));
  const [repeatDays, setRepeatDays] = useState(task.repeatDays);
  const [subtask, setSubtask] = useState('');
  const [deleting, setDeleting] = useState(false);
  const isSubtask = task.parentId !== null;
  const api = window.focusTimer;

  const save = async (): Promise<void> => {
    if (await run(api.editTask(task.id, { name, minutes: toMinutes(minutes), repeatDays }))) onClose();
  };
  const addSubtask = async (): Promise<void> => {
    if (await run(api.addTask({ name: subtask, minutes: null, repeatDays: 0 }, task.id))) setSubtask('');
  };

  return (
    <div className="task-editor">
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <label>
          <span>Name</span>
          <input type="text" autoFocus maxLength={TASK_LIMITS.name} value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label>
          <span>Minutes</span>
          <input
            type="number"
            aria-label="Minutes"
            min={1}
            max={TASK_LIMITS.minutes}
            value={minutes}
            placeholder={isSubtask && task.assignedMinutes !== null ? String(task.assignedMinutes) : ''}
            onChange={(event) => setMinutes(event.target.value)}
          />
          <span className="quiet">{isSubtask ? 'blank: an even share' : 'blank: no limit'}</span>
        </label>
        {!isSubtask && (
          <div className="weekdays" role="group" aria-label="Repeat on">
            <span>Repeat on</span>
            {WEEKDAY_NAMES.map((day, index) => (
              <label key={day} title={day}>
                <input
                  type="checkbox"
                  aria-label={day}
                  checked={(repeatDays & (1 << index)) !== 0}
                  onChange={() => setRepeatDays(repeatDays ^ (1 << index))}
                />
                <span aria-hidden="true">{day.slice(0, 1)}</span>
              </label>
            ))}
          </div>
        )}
        <div className="buttons">
          <button type="submit" className="primary">
            Save
          </button>
          <button type="button" onClick={onClose}>
            Close
          </button>
          <button type="button" onClick={() => void run(api.moveTask(task.id, -1))}>
            Move up
          </button>
          <button type="button" onClick={() => void run(api.moveTask(task.id, 1))}>
            Move down
          </button>
          {deleting ? (
            <button type="button" autoFocus onClick={() => void run(api.deleteTask(task.id))}>
              Delete for good
            </button>
          ) : (
            <button type="button" onClick={() => setDeleting(true)}>
              Delete
            </button>
          )}
        </div>
        {deleting && (
          <p className="quiet">{isSubtask ? 'Its time stays with its task.' : 'Its subtasks go too. Your log keeps the time.'}</p>
        )}
      </form>
      {!isSubtask && (
        <form
          className="add"
          onSubmit={(event) => {
            event.preventDefault();
            void addSubtask();
          }}
        >
          <input
            type="text"
            aria-label="New subtask"
            placeholder="New subtask"
            maxLength={TASK_LIMITS.name}
            value={subtask}
            onChange={(event) => setSubtask(event.target.value)}
          />
          <button type="submit" disabled={subtask.trim() === ''}>
            Add subtask
          </button>
        </form>
      )}
    </div>
  );
}
