import { useEffect, useState } from 'react';
import type { AppSnapshot, Settings } from '../../core/types.js';
import type { SessionLogEntry } from '../../shared/ipc.js';
import { goalPlan } from './goal.js';
import { ProgressBar } from './ProgressBar.js';
import { plural } from './text.js';

interface Props {
  readonly snapshot: AppSnapshot;
  readonly settings: Settings;
}

/** The daily goal, counted in sessions: how many are done and how many it takes. */
export function DayProgress({ snapshot, settings }: Props) {
  const { today, streak, timer } = snapshot;
  const [sessions, setSessions] = useState<readonly SessionLogEntry[]>([]);

  useEffect(() => {
    let current = true;
    void window.focusTimer.getSessions(today.logicalDate).then((rows) => {
      if (current) setSessions(rows);
    });
    return () => {
      current = false;
    };
  }, [today.logicalDate, today.creditedMs, today.sessionCount]);

  const goalMs = today.goalMinutes * 60_000;
  const counted = sessions.filter((session) => session.creditedMs > 0);
  const open = timer.status === 'RUNNING' || timer.status === 'PAUSED' ? timer.session : null;
  const { total, marks } = goalPlan({
    goalMs,
    creditedMs: today.creditedMs,
    done: counted.length,
    openTargetMs: open?.logicalDate === today.logicalDate ? open.targetMs : null,
    lengthMs: settings.defaultSessionMinutes * 60_000,
  });

  // A line at the end of every session, finished or still needed.
  let reached = 0;
  const ends = counted.map((session) => (reached += session.creditedMs)).filter((end) => end < goalMs);
  const minutes = `${Math.floor(today.creditedMs / 60_000)} of ${today.goalMinutes} min`;
  const count = `${counted.length} of ${plural(total, 'session')}`;

  return (
    <section className="day" aria-label="Today">
      <div className="split">
        <h2>{streak.todayQualified ? 'Daily goal met' : 'Daily goal'}</h2>
        <strong>{count}</strong>
      </div>
      <ProgressBar
        label="Daily goal"
        fraction={today.creditedMs / goalMs}
        text={`${count}, ${minutes}`}
        marks={[...new Set([...ends, ...marks])].map((end) => end / goalMs)}
      />
      <div className="split quiet">
        <span>{minutes}</span>
        <span>
          Streak: {plural(streak.currentStreak, 'day')}
          {streak.pending !== null && `, ${streak.pending.streakIfCompleted} if you finish`}
        </span>
      </div>
    </section>
  );
}
