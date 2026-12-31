import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { type Moment, momentBetween, timeToEnd } from '../../core/moments.js';
import type { AppSnapshot, CommandResult, Settings } from '../../core/types.js';
import { applyTheme } from './applyTheme.js';
import { LogView } from './LogView.js';
import { SettingsView } from './SettingsView.js';
import { Speaker } from './icons.js';
import { holdAudio, playIfOn, stopEnding } from './playSound.js';
import { describeTimer, formatClock } from './text.js';
import { TodoView } from './TodoView.js';
import { TimerView } from './TimerView.js';

const HOLD_AUDIO_MS = 10_000;

/** Whether the user has answered the end of a session or break, so its sound has done its job. */
const movedOn = (before: AppSnapshot, after: AppSnapshot, moment: Moment | null): boolean =>
  before.timer.status === 'COMPLETED' &&
  (after.timer.status !== 'COMPLETED' ||
    (after.breakPaused && !before.breakPaused) ||
    (before.breakRemainingMs !== null && after.breakRemainingMs === null && moment === null));

const VIEWS = ['Timer', 'To-do', 'Log', 'Settings'] as const;
type View = (typeof VIEWS)[number];

export function App() {
  const [snapshot, setSnapshot] = useState<AppSnapshot | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [view, setView] = useState<View>('Timer');
  /** Unsaved colours and font, while the settings page is trying them out. */
  const [preview, setPreview] = useState<Settings | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  /** For event handlers, which outlive the render that made them. */
  const latestSettings = useRef<Settings | null>(null);
  latestSettings.current = settings;

  useEffect(() => {
    let latest: AppSnapshot | null = null;
    const show = (next: AppSnapshot): void => {
      // Played here, not in an effect, so it is on time even while minimised.
      const moment = momentBetween(latest, next);
      if (moment !== null && latestSettings.current !== null) playIfOn(moment, latestSettings.current);
      const left = timeToEnd(next);
      if (latestSettings.current !== null) holdAudio(left !== null && left <= HOLD_AUDIO_MS, latestSettings.current);
      if (latest !== null && movedOn(latest, next, moment)) stopEnding();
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

  const shown = preview ?? settings;
  useLayoutEffect(() => {
    if (shown !== null) applyTheme(shown);
  }, [shown]);

  useEffect(() => {
    if (snapshot === null) return;
    const { label, clockMs } = describeTimer(snapshot);
    // Also the taskbar text, so the time can be read while minimised.
    document.title = clockMs === null ? `${label} - Focus Timer` : `${formatClock(clockMs)} ${label}`;
  }, [snapshot]);

  useEffect(() => {
    const buttonAt = (target: EventTarget | null): Element | null =>
      target instanceof Element ? target.closest('button:not(:disabled)') : null;
    const over = (event: PointerEvent): void => {
      const button = buttonAt(event.target);
      const isNew = button !== null && button !== buttonAt(event.relatedTarget);
      if (isNew && latestSettings.current !== null) playIfOn('hover', latestSettings.current);
    };
    const press = (event: MouseEvent): void => {
      if (buttonAt(event.target) !== null && latestSettings.current !== null) playIfOn('press', latestSettings.current);
    };
    document.addEventListener('pointerover', over);
    document.addEventListener('click', press);
    return () => {
      document.removeEventListener('pointerover', over);
      document.removeEventListener('click', press);
    };
  }, []);

  if (snapshot === null || settings === null) return null;

  const run = async (command: Promise<CommandResult>): Promise<boolean> => {
    const result = await command;
    setRefusal(result.ok ? null : result.message);
    return result.ok;
  };

  const toggleMute = async (): Promise<void> => {
    const next = { ...settings, soundMuted: !settings.soundMuted };
    if (await run(window.focusTimer.saveSettings(next))) setSettings(next);
  };

  return (
    <>
      <nav aria-label="Views">
        {VIEWS.map((name) => (
          <button key={name} type="button" aria-current={name === view ? 'page' : undefined} onClick={() => {
              setRefusal(null);
              setView(name);
            }}>
            {name}
          </button>
        ))}
        <button
          type="button"
          className="mute"
          aria-label="Mute sounds"
          aria-pressed={settings.soundMuted}
          title={settings.soundMuted ? 'Sounds are off' : 'Sounds are on'}
          onClick={() => void toggleMute()}
        >
          <Speaker muted={settings.soundMuted} />
        </button>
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
        {view === 'To-do' && <TodoView snapshot={snapshot} run={run} />}
        {view === 'Log' && <LogView snapshot={snapshot} />}
        {view === 'Settings' && (
          <SettingsView settings={settings} pet={snapshot.pet} run={run} onSaved={setSettings} onPreview={setPreview} />
        )}
      </main>
    </>
  );
}
