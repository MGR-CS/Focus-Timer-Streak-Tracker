import { type ReactNode, useEffect, useState } from 'react';
import { SETTING_LIMITS } from '../../core/settings/settings.js';
import { type CommandResult, type PetView, type Settings, SOUND_IDS, type SoundId } from '../../core/types.js';
import { AppearanceSettings, withNames } from './AppearanceSettings.js';
import { GiveUpPet } from './GiveUpPet.js';
import { Play } from './icons.js';
import { playEnding, stopEnding } from './playSound.js';
import { settingProblems } from './text.js';

interface Props {
  readonly settings: Settings;
  readonly pet: PetView | null;
  readonly run: (command: Promise<CommandResult>) => Promise<boolean>;
  readonly onSaved: (settings: Settings) => void;
  /** Shows unsaved colours and font on the whole app; null goes back to the saved ones. */
  readonly onPreview: (settings: Settings | null) => void;
}

type MinuteOrCount = 'defaultSessionMinutes' | 'breakCount' | 'breakMinutes' | 'dailyGoalMinutes';

type Switch = 'soundEnds' | 'soundAlmostUp' | 'soundTicking' | 'soundButtons' | 'overlayEnabled' | 'petVisible' | 'holiday';

const toTime = (minute: number): string =>
  Number.isNaN(minute) ? '' : `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
const fromTime = (time: string): number => (time === '' ? Number.NaN : Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)));

export function SettingsView({ settings, pet, run, onSaved, onPreview }: Props) {
  const [draft, setDraft] = useState(settings);
  const [problems, setProblems] = useState<readonly string[]>([]);
  const [saved, setSaved] = useState(false);

  useEffect(() => onPreview(draft), [draft, onPreview]);
  useEffect(() => () => onPreview(null), [onPreview]);
  useEffect(() => stopEnding, []);

  const change = (part: Partial<Settings>): void => {
    setDraft({ ...draft, ...part });
    setSaved(false);
  };

  const save = async (): Promise<void> => {
    // The mute button beside the tabs saves by itself, so never undo it from here.
    const next = { ...draft, soundMuted: settings.soundMuted, customPalettes: withNames(draft.customPalettes) };
    const found = settingProblems(next);
    setProblems(found);
    if (found.length === 0 && (await run(window.focusTimer.saveSettings(next)))) {
      onSaved(next);
      setDraft((current) => (current === draft ? next : current));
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

  const checkbox = (key: Switch, label: string): ReactNode => (
    <label className="check">
      <input type="checkbox" checked={draft[key]} onChange={(event) => change({ [key]: event.target.checked })} />
      <span>{label}</span>
    </label>
  );

  const ending = (key: 'sessionSound' | 'breakSound', label: string, what: 'session' | 'break'): ReactNode => (
    <div className="ending">
      <label>
        <span>{label}</span>
        <select
          aria-label={`Sound when a ${what} ends`}
          value={draft[key]}
          disabled={!draft.soundEnds}
          onChange={(event) => change({ [key]: event.target.value as SoundId })}
        >
          {SOUND_IDS.map((id) => (
            <option key={id} value={id}>
              {id.charAt(0).toUpperCase() + id.slice(1)}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        aria-label={`Play the ${what} sound`}
        title="Play"
        disabled={!draft.soundEnds}
        onClick={() => playEnding(draft[key], what === 'session' ? 'sessionEnd' : 'breakEnd', draft.soundVolume)}
      >
        <Play />
      </button>
    </div>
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

      <fieldset>
        <legend>Alerts and sounds</legend>
        {checkbox('overlayEnabled', "Show a window on top of other apps when time is up")}
        <div className="volume">
          <label>
            <span>Volume</span>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={draft.soundVolume}
              onChange={(event) => change({ soundVolume: Number(event.target.value) })}
            />
            <span className="quiet">{draft.soundVolume}</span>
          </label>
        </div>
        {settings.soundMuted && <p className="quiet">Sounds are muted. Unmute them with the speaker button at the top.</p>}
        {checkbox('soundEnds', 'When a session or break ends')}
        {ending('sessionSound', 'Session ends', 'session')}
        {ending('breakSound', 'Break ends', 'break')}
        {checkbox('soundAlmostUp', 'When one minute is left')}
        {checkbox('soundTicking', 'Ticking while I focus')}
        {checkbox('soundButtons', 'Pointing at and pressing buttons')}
      </fieldset>

      <fieldset>
        <legend>Dog</legend>
        {checkbox('petVisible', 'Show the dog')}
        {checkbox('holiday', 'Holiday: missed days do not harm the dog')}
        <p className="quiet">This starts today and does not protect your streak. Hiding the dog keeps it safe too.</p>
        {pet !== null && pet.health !== 'dead' && <GiveUpPet name={pet.name} run={run} />}
      </fieldset>

      <AppearanceSettings draft={draft} change={change} />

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
