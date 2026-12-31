import { useEffect, useState } from 'react';
import { TASK_LIMITS } from '../../core/tasks/tasks.js';
import type { AppSnapshot, TaskView } from '../../core/types.js';
import type { DoneTask } from '../../shared/ipc.js';
import { Chevron, Play } from './icons.js';
import { type Run, TaskEditor, toMinutes } from './TaskEditor.js';
import { isOver, repeatText, rowText } from './taskText.js';
import { formatDate, formatDuration } from './text.js';

interface Props {
  readonly snapshot: AppSnapshot;
  readonly run: Run;
}

export function TodoView({ snapshot, run }: Props) {
  const { tasks, currentTaskId, today } = snapshot;
  const [name, setName] = useState('');
  const [minutes, setMinutes] = useState('');
  const [editing, setEditing] = useState<number | null>(null);
  /** Null while that list is closed. */
  const [finished, setFinished] = useState<readonly DoneTask[] | null>(null);
  const api = window.focusTimer;

  const loadFinished = async (): Promise<void> => setFinished(await api.getDoneTasks());
  // A new day moves the tasks ticked yesterday there.
  useEffect(() => {
    setFinished((current) => {
      if (current !== null) void loadFinished();
      return current;
    });
  }, [today.logicalDate]);

  const add = async (): Promise<void> => {
    if (!(await run(api.addTask({ name, minutes: toMinutes(minutes), repeatDays: 0 }, null)))) return;
    setName('');
    setMinutes('');
  };

  const row = (task: TaskView) => {
    const isCurrent = task.id === currentTaskId;
    const parentDone = tasks.find((each) => each.id === task.parentId)?.state === 'done';
    const repeats = repeatText(task.repeatDays);
    return (
      <li key={task.id} className={task.parentId === null ? undefined : 'subtask'}>
        <div className={`task ${task.state}${isCurrent ? ' current' : ''}`}>
          <input
            type="checkbox"
            aria-label={`${task.name} done`}
            checked={task.state === 'done'}
            disabled={task.state === 'later' || parentDone}
            onChange={(event) => void run(api.setTaskDone(task.id, event.target.checked))}
          />
          <button
            type="button"
            className="work"
            aria-label={`Work on ${task.name}`}
            aria-pressed={isCurrent}
            title={isCurrent ? 'Working on this' : 'Work on this'}
            disabled={task.state !== 'open'}
            onClick={() => void run(api.selectTask(isCurrent ? null : task.id))}
          >
            <Play />
          </button>
          <span className="about">
            <span className="name">{task.name}</span>
            {repeats !== '' && <small className="quiet">{repeats}</small>}
          </span>
          <span className={isOver(task) ? 'time over' : 'time'}>{rowText(task)}</span>
          <button
            type="button"
            className="edit"
            aria-label={`Edit ${task.name}`}
            aria-expanded={editing === task.id}
            title="Edit"
            onClick={() => setEditing(editing === task.id ? null : task.id)}
          >
            <Chevron up={editing === task.id} />
          </button>
        </div>
        {editing === task.id && <TaskEditor task={task} run={run} onClose={() => setEditing(null)} />}
      </li>
    );
  };

  const shown = tasks.filter((task) => task.state !== 'later');
  const later = tasks.filter((task) => task.state === 'later');

  return (
    <section className="todo" aria-label="To-do list">
      <form
        className="add"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void add();
        }}
      >
        <input
          type="text"
          aria-label="New task"
          placeholder="New task"
          maxLength={TASK_LIMITS.name}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <input
          type="number"
          aria-label="Minutes for the new task"
          placeholder="min"
          min={1}
          max={TASK_LIMITS.minutes}
          value={minutes}
          onChange={(event) => setMinutes(event.target.value)}
        />
        <button type="submit" className="primary" disabled={name.trim() === ''}>
          Add
        </button>
      </form>

      {tasks.length === 0 && <p className="quiet">No tasks yet. Give one a number of minutes to see how much of them you use.</p>}
      <ul>{shown.map(row)}</ul>
      {later.length > 0 && (
        <>
          <h3>Not today</h3>
          <ul>{later.map(row)}</ul>
        </>
      )}

      <div>
        <button
          type="button"
          className="done-toggle"
          aria-expanded={finished !== null}
          onClick={() => (finished === null ? void loadFinished() : setFinished(null))}
        >
          Done
          <Chevron up={finished !== null} />
        </button>
      </div>
      {finished?.length === 0 && <p className="quiet">Tasks you tick off move here the next day.</p>}
      {finished !== null && finished.length > 0 && (
        <ul>
          {finished.map((task) => (
            <li key={task.id} className="task">
              <span className="about">
                <span className="name">{task.name}</span>
                <small className="quiet">
                  {formatDate(task.doneOn)}
                  {task.spentMs > 0 && `, ${formatDuration(task.spentMs)}`}
                </small>
              </span>
              <button
                type="button"
                aria-label={`Put back ${task.name}`}
                onClick={() => void run(api.setTaskDone(task.id, false)).then(loadFinished)}
              >
                Put back
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
