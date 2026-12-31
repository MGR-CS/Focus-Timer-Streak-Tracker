import { Fragment, useEffect, useRef, useState } from 'react';
import type { AppSnapshot, DayRecord, LogicalDate } from '../../core/types.js';
import type { SessionLogEntry } from '../../shared/ipc.js';
import { dayLevel, dayResult, type Month, monthOf, monthWeeks, shiftMonth } from './calendar.js';
import { ArrowLeft, ArrowRight, Check, Chevron } from './icons.js';
import { MonthPicker } from './MonthPicker.js';
import { formatDay, formatDuration, formatMonth, formatTime, plural } from './text.js';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const RESULT = { RUNNING: 'Running', PAUSED: 'Paused', COMPLETED: 'Finished', ABANDONED: 'Stopped' } as const;

export function LogView({ snapshot }: { readonly snapshot: AppSnapshot }) {
  const { today, streak } = snapshot;
  const [days, setDays] = useState<ReadonlyMap<LogicalDate, DayRecord>>(new Map());
  const [selected, setSelected] = useState(today.logicalDate);
  const [month, setMonth] = useState(monthOf(today.logicalDate));
  const [sessions, setSessions] = useState<readonly SessionLogEntry[]>([]);
  /** The month whose year the picker shows, or null while it is closed. */
  const [picking, setPicking] = useState<Month | null>(null);
  const titleButton = useRef<HTMLButtonElement>(null);

  // Read again whenever a session starts or ends, the goal changes or a new day begins.
  const status = snapshot.timer.status;
  const version = `${today.logicalDate} ${today.creditedMs} ${today.sessionCount} ${today.goalMinutes} ${status} ${snapshot.currentTaskId}`;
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

  const thisMonth = monthOf(today.logicalDate);
  const closePicker = (): void => {
    setPicking(null);
    titleButton.current?.focus();
  };
  // The arrows move by a month, or by a year while the picker is open.
  const unit = picking === null ? 'month' : 'year';
  const atEnd = picking === null ? month >= thisMonth : picking.slice(0, 4) >= thisMonth.slice(0, 4);
  const move = (by: 1 | -1): void => {
    if (picking === null) setMonth(shiftMonth(month, by));
    else setPicking(shiftMonth(picking, by * 12));
  };

  return (
    <section
      className="log"
      aria-label="Daily log"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && picking !== null) closePicker();
      }}
    >
      <header>
        <button
          type="button"
          aria-label={`Previous ${unit}`}
          title={`Previous ${unit}`}
          onClick={() => move(-1)}
        >
          <ArrowLeft />
        </button>
        <h2 aria-live="polite">
          <button
            ref={titleButton}
            type="button"
            aria-expanded={picking !== null}
            title={picking === null ? 'Choose a month' : 'Back to the calendar'}
            onClick={() => setPicking(picking === null ? month : null)}
          >
            {picking === null ? formatMonth(month) : picking.slice(0, 4)}
            <Chevron up={picking !== null} />
          </button>
        </h2>
        <button
          type="button"
          aria-label={`Next ${unit}`}
          title={`Next ${unit}`}
          disabled={atEnd}
          onClick={() => move(1)}
        >
          <ArrowRight />
        </button>
      </header>

      {picking !== null ? (
        <MonthPicker
          shown={picking}
          current={month}
          latest={thisMonth}
          days={days}
          onPick={(picked) => {
            setMonth(picked);
            closePicker();
          }}
        />
      ) : (
        <>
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
                    const level = dayLevel(day);
                    return (
                      <td key={column}>
                        <button
                          type="button"
                          className={`shade-${level}`}
                          disabled={kind === 'future'}
                          aria-pressed={date === selected}
                          aria-current={date === today.logicalDate ? 'date' : undefined}
                          aria-label={`${formatDay(date)}. ${text}`}
                          title={kind === 'future' ? undefined : text}
                          onClick={() => setSelected(date)}
                        >
                          <span>{Number(date.slice(8))}</span>
                          {level === 4 && <Check />}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="legend quiet">
            No sessions
            {([0, 1, 2, 3, 4] as const).map((level) => (
              <i key={level} className={`shade-${level}`} />
            ))}
            Goal met
          </p>
        </>
      )}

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
              <Fragment key={session.id}>
              <tr className={session.tasks.length > 0 ? 'with-tasks' : undefined}>
                <td>{formatTime(session.startedAt)}</td>
                <td>{RESULT[session.status]}</td>
                <td>
                  {session.status === 'RUNNING' ? 'In progress' : formatDuration(session.elapsedMs)}
                </td>
                <td>{formatDuration(session.creditedMs)}</td>
              </tr>
              {session.tasks.length > 0 && (
                <tr>
                  <td colSpan={4} className="quiet">
                    {session.tasks.map(({ name, ms }) => `${name} ${formatDuration(ms)}`).join(', ')}
                  </td>
                </tr>
              )}
              </Fragment>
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
