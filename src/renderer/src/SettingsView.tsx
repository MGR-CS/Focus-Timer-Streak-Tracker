import { type ReactNode, useState } from 'react';
import { SETTING_LIMITS } from '../../core/settings/settings.js';
import type { CommandResult, Settings } from '../../core/types.js';
import { settingProblems } from './text.js';

interface Props {
  readonly settings: Settings;
  readonly run: (command: Promise<CommandResult>) => Promise<boolean>;
  readonly onSaved: (settings: Settings) => void;
}

type MinuteOrCount = 'defaultSessionMinutes' | 'breakCount' | 'breakMinutes' | 'dailyGoalMinutes';

const toTime = (minute: number): string =>
  Number.isNaN(minute) ? '' : `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
const fromTime = (time: string): number => (time === '' ? Number.NaN : Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)));

export function SettingsView({ settings, run, onSaved }: Props) {
  const [draft, setDraft] = useState(settings);
  const [problems, setProblems] = useState<readonly string[]>([]);
  const [saved, setSaved] = useState(false);

  const change = (part: Partial<Settings>): void => {
    setDraft({ ...draft, ...part });
    setSaved(false);
  };

  const save = async (): Promise<void> => {
    const found = settingProblems(draft);
    setProblems(found);
    if (found.length === 0 && (await run(window.focusTimer.saveSettings(draft)))) {
      onSaved(draft);
      setSaved(true);
    }
  };

  const number = (key: MinuteOrCount, label: string, unit: string, disabled = false): ReactNode => (
    <label>
      <span>{label}</span>
      <input
        type="number"
        min={SETTING_LIMITS[key].min}
        max={SETTING_LIMITS[key].max}
        disabled={disabled}
        value={Number.isNaN(draft[key]) ? '' : draft[key]}
        onChange={(event) => change({ [key]: event.target.value === '' ? Number.NaN : Number(event.target.value) })}
      />
      <span className="quiet">{unit}</span>
    </label>
  );

  return (
    <form
      className="settings"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <fieldset>
        <legend>Sessions and breaks</legend>
        {number('defaultSessionMinutes', 'Session length', 'minutes')}
        <label className="check">
          <input
            type="checkbox"
            checked={draft.breaksEnabled}
            onChange={(event) => change({ breaksEnabled: event.target.checked })}
          />
          <span>Take breaks between sessions</span>
        </label>
        {number('breakCount', 'Number of breaks', 'per cycle', !draft.breaksEnabled)}
        {number('breakMinutes', 'Break length', 'minutes', !draft.breaksEnabled)}
        {draft.breaksEnabled && draft.breakCount >= 1 && (
          <p className="quiet">One cycle is {draft.breakCount + 1} sessions with a break between each.</p>
        )}
      </fieldset>

      <fieldset>
        <legend>Daily goal and streak</legend>
        {number('dailyGoalMinutes', 'Daily goal', 'minutes')}
        <p className="quiet">A new goal applies from today. Earlier days keep the goal they had.</p>
        <label>
          <span>A new day starts at</span>
          <input
            type="time"
            value={toTime(draft.dayStartMinute)}
            onChange={(event) => change({ dayStartMinute: fromTime(event.target.value) })}
          />
        </label>
        <p className="quiet">A session counts entirely toward the day it started, even if it ends after this time.</p>
        <label className="check">
          <input
            type="checkbox"
            checked={draft.countPartialAbandoned}
            onChange={(event) => change({ countPartialAbandoned: event.target.checked })}
          />
          <span>Count the time from sessions I stop early</span>
        </label>
        <p className="quiet">This affects sessions you stop from now on, not earlier ones.</p>
      </fieldset>

      {problems.length > 0 && (
        <ul className="alert" role="alert">
          {problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      )}
      <div className="controls">
        <button type="submit" className="primary">
          Save settings
        </button>
        <p role="status">{saved ? 'Settings saved.' : ''}</p>
      </div>
    </form>
  );
}
