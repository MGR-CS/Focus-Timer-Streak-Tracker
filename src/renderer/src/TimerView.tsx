import { useState } from 'react';
import { isWithinLimits } from '../../core/settings/settings.js';
import type { AppSnapshot, CommandResult, Settings } from '../../core/types.js';
import { DayProgress } from './DayProgress.js';
import { ProgressBar } from './ProgressBar.js';
import { Room } from './Room.js';
import { TaskPicker } from './TaskPicker.js';
import { describeTimer, formatClock, formatDuration } from './text.js';

interface Props {
  readonly snapshot: AppSnapshot;
  readonly settings: Settings;
  readonly run: (command: Promise<CommandResult>) => Promise<boolean>;
}

export function TimerView({ snapshot, settings, run }: Props) {
  const { timer, breakRemainingMs, breakPaused } = snapshot;
  const { label, clockMs, detail, notice } = describeTimer(snapshot);
  const [length, setLength] = useState(String(settings.defaultSessionMinutes));
  /** Set while asking whether to stop; remembers whether to carry on if the answer is no. */
  const [stopping, setStopping] = useState<{ readonly wasRunning: boolean } | null>(null);

  const minutes = Number(length);
  const lengthOk = length.trim() !== '' && isWithinLimits('defaultSessionMinutes', minutes);
  const active = timer.status === 'RUNNING' || timer.status === 'PAUSED';
  const ended = timer.status === 'COMPLETED' || timer.status === 'ABANDONED';
  const api = window.focusTimer;

  const breakMs = settings.breakMinutes * 60_000;
  const progress =
    timer.status === 'RUNNING' || timer.status === 'PAUSED'
      ? timer.session.elapsedMs / timer.session.targetMs
      : breakRemainingMs !== null
        ? 1 - breakRemainingMs / breakMs
        : 0;

  const start = (): void => {
    setStopping(null);
    void run(api.start(minutes));
  };
  const askToStop = async (): Promise<void> => {
    const wasRunning = timer.status === 'RUNNING';
    if (wasRunning && !(await run(api.pause()))) return;
    setStopping({ wasRunning });
  };
  const keepSession = (): void => {
    if (stopping?.wasRunning) void run(api.resume());
    setStopping(null);
  };

  const mood = `${timer.status === 'PAUSED' || breakPaused ? ' paused' : ''}${breakRemainingMs !== null ? ' break' : ''}`;

  return (
    <>
      <section className={`panel${mood}`} aria-label="Timer">
        <p className="state" role="status">
          {label}
        </p>
        <p className="clock" role="timer">
          {clockMs !== null ? formatClock(clockMs) : lengthOk ? formatClock(minutes * 60_000) : '-:--'}
        </p>
        <ProgressBar
          label={breakRemainingMs === null ? 'This session' : 'This break'}
          fraction={progress}
          text={clockMs === null ? 'Not started' : `${formatClock(clockMs)} left`}
        />
        {detail !== '' && <p className="detail">{detail}</p>}
        {notice !== null && <p className="notice">{notice}</p>}

        <TaskPicker snapshot={snapshot} run={run} />

        {active && stopping !== null ? (
          <div className="controls" role="group" aria-label="Confirm stop">
            <p>
              Stop this session?{' '}
              {settings.countPartialAbandoned
                ? `${formatDuration(timer.session.elapsedMs)} will count toward your day.`
                : `${formatDuration(timer.session.elapsedMs)} will not count toward your day.`}
            </p>
            <button
              type="button"
              className="primary"
              onClick={() => {
                setStopping(null);
                void run(api.abandon());
              }}
            >
              Stop session
            </button>
            <button type="button" autoFocus onClick={keepSession}>
              Keep session
            </button>
          </div>
        ) : active ? (
          <div className="controls">
            <button
              type="button"
              className="primary"
              onClick={() => void run(timer.status === 'RUNNING' ? api.pause() : api.resume())}
            >
              {timer.status === 'RUNNING' ? 'Pause' : 'Resume'}
            </button>
            <button type="button" onClick={() => void askToStop()}>
              Stop
            </button>
          </div>
        ) : breakRemainingMs !== null ? (
          <div className="controls">
            <button
              type="button"
              className="primary"
              onClick={() => void run(breakPaused ? api.resumeBreak() : api.pauseBreak())}
            >
              {breakPaused ? 'Resume break' : 'Pause break'}
            </button>
            <button type="button" onClick={() => void run(api.skipBreak())}>
              Skip break
            </button>
          </div>
        ) : (
          <form
            className="controls"
            onSubmit={(event) => {
              event.preventDefault();
              if (lengthOk) start();
            }}
          >
            <button type="submit" className="primary" disabled={!lengthOk}>
              Start session
            </button>
            <label className="length">
              <input
                type="number"
                min={1}
                max={600}
                value={length}
                aria-invalid={!lengthOk}
                onChange={(event) => setLength(event.target.value)}
              />
              minutes
            </label>
            {ended && (
              <button type="button" onClick={() => void run(api.acknowledge())}>
                Done
              </button>
            )}
            {!lengthOk && <p>Enter a whole number of minutes from 1 to 600.</p>}
          </form>
        )}
      </section>

      <DayProgress snapshot={snapshot} settings={settings} />
      <Room snapshot={snapshot} settings={settings} run={run} />
    </>
  );
}
