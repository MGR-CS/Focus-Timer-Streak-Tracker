import { useEffect, useState } from 'react';
import type { AppSnapshot, CommandResult, Settings } from '../../core/types.js';
import { LogView } from './LogView.js';
import { SettingsView } from './SettingsView.js';
import { playSound } from './playSound.js';
import { soundFor } from './sounds.js';
import { describeTimer, formatClock } from './text.js';
import { TimerView } from './TimerView.js';

const VIEWS = ['Timer', 'Log', 'Settings'] as const;
type View = (typeof VIEWS)[number];

export function App() {
  const [snapshot, setSnapshot] = useState<AppSnapshot | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [view, setView] = useState<View>('Timer');
  const [refusal, setRefusal] = useState<string | null>(null);

  useEffect(() => {
    let latest: AppSnapshot | null = null;
    const show = (next: AppSnapshot): void => {
      // Played here, not in an effect, so it is on time even while minimised.
      const sound = soundFor(latest, next);
      if (sound !== null) playSound(sound);
      latest = next;
      setSnapshot(next);
    };
    const unsubscribe = window.focusTimer.onSnapshot(show);
    void window.focusTimer.getSnapshot().then((first) => {
      // A pushed snapshot is newer than this answer, so never let it be overwritten.
      if (latest === null) show(first);
    });
    void window.focusTimer.getSettings().then(setSettings);
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (snapshot === null) return;
    const { label, clockMs } = describeTimer(snapshot);
    // Also the taskbar text, so the time can be read while minimised.
    document.title = clockMs === null ? `${label} - Focus Timer` : `${formatClock(clockMs)} ${label}`;
  }, [snapshot]);

  if (snapshot === null || settings === null) return null;

  const run = async (command: Promise<CommandResult>): Promise<boolean> => {
    const result = await command;
    setRefusal(result.ok ? null : result.message);
    return result.ok;
  };

  return (
    <>
      <nav aria-label="Views">
        {VIEWS.map((name) => (
          <button key={name} type="button" aria-current={name === view ? 'page' : undefined} onClick={() => setView(name)}>
            {name}
          </button>
        ))}
      </nav>

      {snapshot.saveError !== null && (
        <p className="alert" role="alert">
          Could not save: {snapshot.saveError}. Trying again. Keep the app open until this message is gone.
        </p>
      )}
      {refusal !== null && (
        <p className="alert" role="alert">
          {refusal}
        </p>
      )}

      <main>
        {view === 'Timer' && <TimerView snapshot={snapshot} settings={settings} run={run} />}
        {view === 'Log' && <LogView snapshot={snapshot} />}
        {view === 'Settings' && <SettingsView settings={settings} run={run} onSaved={setSettings} />}
      </main>
    </>
  );
}
