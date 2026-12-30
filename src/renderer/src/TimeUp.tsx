import { useEffect, useState } from 'react';
import type { AppSnapshot, CommandResult } from '../../core/types.js';
import { applyTheme } from './applyTheme.js';
import { describeOverlay } from './text.js';

/** The time's-up window. The main process opens it, and closes it when the timer moves on. */
export function TimeUp() {
  const [snapshot, setSnapshot] = useState<AppSnapshot | null>(null);
  const [themed, setThemed] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = window.focusTimer.onSnapshot(setSnapshot);
    void window.focusTimer.getSnapshot().then((first) => setSnapshot((current) => current ?? first));
    void window.focusTimer.getSettings().then((settings) => {
      applyTheme(settings);
      setThemed(true);
    });
    return unsubscribe;
  }, []);

  if (!themed || snapshot?.timer.status !== 'COMPLETED') return null;
  const { timer, breakRemainingMs } = snapshot;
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
    </main>
  );
}
