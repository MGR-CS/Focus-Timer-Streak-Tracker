import { useEffect, useLayoutEffect, useState } from 'react';
import { petIsShown } from '../../core/pet/pet.js';
import { basePalette } from '../../core/theme/theme.js';
import type { AppSnapshot, CommandResult, Settings } from '../../core/types.js';
import { applyTheme } from './applyTheme.js';
import { PetPortrait } from './Pet.js';
import { loadSprites } from './sprites.js';
import { petText, poseOf } from './petLook.js';
import { fullName } from './taskText.js';
import { describeOverlay } from './text.js';

/**
 * The time's-up window. The main process loads it shortly before the end, shows
 * it once this has drawn something, and closes it when the timer moves on.
 */
export function TimeUp() {
  const [snapshot, setSnapshot] = useState<AppSnapshot | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  /** What was last worked on. Ticking it off lets go of it, so it is remembered here. */
  const [taskId, setTaskId] = useState<number | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);

  useEffect(() => {
    const show = (next: AppSnapshot): void => {
      const ended = next.timer.status === 'COMPLETED';
      setTaskId((before) => next.currentTaskId ?? (ended ? before : null));
      setSnapshot(next);
    };
    let pushed = false;
    const unsubscribe = window.focusTimer.onSnapshot((next) => {
      pushed = true;
      show(next);
    });
    void window.focusTimer.getSnapshot().then((first) => {
      if (!pushed) show(first);
    });
    void window.focusTimer.getSettings().then((saved) => {
      applyTheme(saved);
      // Fetched now, or they would be missing from the first picture.
      for (const font of ["1em 'Jersey 15'", "1em 'B612'", "700 1em 'B612'"]) void document.fonts.load(font);
      void loadSprites(basePalette(saved));
      setSettings(saved);
    });
    return unsubscribe;
  }, []);

  const isReady = settings !== null && snapshot?.timer.status === 'COMPLETED';
  useLayoutEffect(() => {
    if (isReady) void document.fonts.ready.then(() => window.focusTimer.overlayDrawn());
  }, [isReady, snapshot]);

  if (settings === null || snapshot?.timer.status !== 'COMPLETED') return null;
  const { timer, breakRemainingMs, breakPaused, pet, tasks } = snapshot;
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
          <>
            <button type="button" className="primary" onClick={() => void run(window.focusTimer.skipBreak())}>
              Skip break
            </button>
            <button
              type="button"
              onClick={() => void run(breakPaused ? window.focusTimer.resumeBreak() : window.focusTimer.pauseBreak())}
            >
              {breakPaused ? 'Resume break' : 'Pause break'}
            </button>
          </>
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
