import { useEffect, useState } from 'react';
import type { AppSnapshot, DayRecord, LogicalDate } from '../../core/types.js';
import type { SessionLogEntry } from '../../shared/ipc.js';
import { dayResult, monthOf, monthWeeks, shiftMonth } from './calendar.js';
import { formatDay, formatDuration, formatMonth, formatTime, plural } from './text.js';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const RESULT = { RUNNING: 'Running', PAUSED: 'Paused', COMPLETED: 'Finished', ABANDONED: 'Stopped' } as const;

export function LogView({ snapshot }: { readonly snapshot: AppSnapshot }) {
  const { today, streak } = snapshot;
  const [days, setDays] = useState<ReadonlyMap<LogicalDate, DayRecord>>(new Map());
  const [selected, setSelected] = useState(today.logicalDate);
  const [month, setMonth] = useState(monthOf(today.logicalDate));
  const [sessions, setSessions] = useState<readonly SessionLogEntry[]>([]);

  // Read again whenever a session starts or ends, the goal changes or a new day begins.
  const status = snapshot.timer.status;
  const version = `${today.logicalDate} ${today.creditedMs} ${today.sessionCount} ${today.goalMinutes} ${status}`;
  useEffect(() => {
    let current = true;
    void window.focusTimer.getDays().then((rows) => {
      if (current) setDays(new Map(rows.map((day) => [day.logicalDate, day])));
    });
    void window.focusTimer.getSessions(selected).then((rows) => {
      if (current) setSessions(rows);
    });
    return () => {
      current = false;
    };
  }, [selected, version]);

  const result = dayResult(days.get(selected), selected, today.logicalDate);

  return (
    <section className="log" aria-label="Daily log">
      <header>
        <h2>{formatMonth(month)}</h2>
        <button type="button" onClick={() => setMonth(shiftMonth(month, -1))}>
          Earlier
        </button>
        <button type="button" disabled={month >= monthOf(today.logicalDate)} onClick={() => setMonth(shiftMonth(month, 1))}>
          Later
        </button>
      </header>

      <table className="calendar">
        <thead>
          <tr>
            {WEEKDAYS.map((name) => (
              <th key={name} scope="col">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {monthWeeks(month).map((week, row) => (
            <tr key={row}>
              {week.map((date, column) => {
                if (date === null) return <td key={column} />;
                const day = days.get(date);
                const { kind, text } = dayResult(day, date, today.logicalDate);
                return (
                  <td key={column}>
                    <button
                      type="button"
                      className={kind}
                      disabled={kind === 'future'}
                      aria-pressed={date === selected}
                      aria-current={date === today.logicalDate ? 'date' : undefined}
                      aria-label={`${formatDay(date)}. ${text}`}
                      onClick={() => setSelected(date)}
                    >
                      <span>{Number(date.slice(8))}</span>
                      <small>{day === undefined ? '' : `${Math.floor(day.creditedMs / 60_000)}/${day.goalMinutes}`}</small>
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="quiet">Minutes counted / daily goal. Filled days met the goal.</p>

      <h3>{formatDay(selected)}</h3>
      <p>{result.text}</p>
      {sessions.length > 0 && (
        <table className="sessions">
          <thead>
            <tr>
              <th scope="col">Started</th>
              <th scope="col">Result</th>
              <th scope="col">Focused</th>
              <th scope="col">Counted</th>
            </tr>
          </thead>
          <tbody>
            {sessions.map((session) => (
              <tr key={session.id}>
                <td>{formatTime(session.startedAt)}</td>
                <td>{RESULT[session.status]}</td>
                <td>
                  {session.status === 'RUNNING' ? 'In progress' : formatDuration(session.elapsedMs)}
                </td>
                <td>{formatDuration(session.creditedMs)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="quiet">
        Current streak: {plural(streak.currentStreak, 'day')}. A session counts toward the day it started.
      </p>
    </section>
  );
}
