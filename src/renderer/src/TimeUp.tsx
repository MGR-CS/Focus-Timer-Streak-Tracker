import { useEffect, useState } from 'react';
import { petIsShown } from '../../core/pet/pet.js';
import { basePalette } from '../../core/theme/theme.js';
import type { AppSnapshot, CommandResult, Settings } from '../../core/types.js';
import { applyTheme } from './applyTheme.js';
import { PetPortrait } from './Pet.js';
import { petText, poseOf } from './petLook.js';
import { fullName } from './taskText.js';
import { describeOverlay } from './text.js';

/** The time's-up window. The main process opens it, and closes it when the timer moves on. */
export function TimeUp() {
  const [snapshot, setSnapshot] = useState<AppSnapshot | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  /** What was worked on when this opened. Ticking it off lets go of it, so it is remembered here. */
  const [taskId, setTaskId] = useState<number | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = window.focusTimer.onSnapshot(setSnapshot);
    void window.focusTimer.getSnapshot().then((first) => {
      setTaskId(first.currentTaskId);
      setSnapshot((current) => current ?? first);
    });
    void window.focusTimer.getSettings().then((saved) => {
      applyTheme(saved);
      setSettings(saved);
    });
    return unsubscribe;
  }, []);

  if (settings === null || snapshot?.timer.status !== 'COMPLETED') return null;
  const { timer, breakRemainingMs, pet, tasks } = snapshot;
  const task = tasks.find((each) => each.id === taskId);
  const { title, detail } = describeOverlay(snapshot);

  const run = async (command: Promise<CommandResult>): Promise<void> => {
    const result = await command;
    if (!result.ok) setRefusal(result.message);
  };

  return (
    <main className={breakRemainingMs === null ? 'panel overlay' : 'panel overlay break'}>
      <div role="alert">
        <h1>{title}</h1>
      </div>
      <p>{refusal ?? detail}</p>
      {task !== undefined && (
        <label className="tick">
          <input
            type="checkbox"
            checked={task.state === 'done'}
            onChange={(event) => void run(window.focusTimer.setTaskDone(task.id, event.target.checked))}
          />
          <span>{fullName(task, tasks)}</span>
        </label>
      )}
      <div className="controls">
        {breakRemainingMs === null ? (
          <button
            type="button"
            className="primary"
            onClick={() => void run(window.focusTimer.start(timer.session.targetMs / 60_000))}
          >
            Start session
          </button>
        ) : (
          <button type="button" className="primary" onClick={() => void run(window.focusTimer.skipBreak())}>
            Skip break
          </button>
        )}
        <button type="button" onClick={() => window.close()}>
          Close
        </button>
      </div>
      {pet !== null && petIsShown(pet, settings) && (
        <PetPortrait label={petText(pet).label} pose={poseOf(pet, snapshot)} palette={basePalette(settings)} />
      )}
    </main>
  );
}
