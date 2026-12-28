import { isQualified } from '../../core/streak/computeStreak.js';
import type { DayRecord, LogicalDate } from '../../core/types.js';
import { type Month, monthOf, monthsOfYear } from './calendar.js';
import { formatMonth, formatShortMonth } from './text.js';

interface Props {
  /** Any month of the year to show. */
  readonly shown: Month;
  /** The month the calendar is on. */
  readonly current: Month;
  /** Months after this one have not started. */
  readonly latest: Month;
  readonly days: ReadonlyMap<LogicalDate, DayRecord>;
  readonly onPick: (month: Month) => void;
}

/** A year of months, each with how many days met the goal. */
export function MonthPicker({ shown, current, latest, days, onPick }: Props) {
  const met = new Map<Month, number>();
  for (const day of days.values()) {
    const month = monthOf(day.logicalDate);
    if (isQualified(day)) met.set(month, (met.get(month) ?? 0) + 1);
  }

  return (
    <div className="months">
      {monthsOfYear(shown).map((month) => {
        const count = met.get(month) ?? 0;
        return (
          <button
            key={month}
            type="button"
            autoFocus={month === current}
            aria-label={formatMonth(month)}
            aria-current={month === current ? 'true' : undefined}
            title={count > 0 ? `Goal met on ${count} ${count === 1 ? 'day' : 'days'}` : undefined}
            disabled={month > latest}
            onClick={() => onPick(month)}
          >
            {formatShortMonth(month)}
            <small>{count > 0 ? `${count} met` : ''}</small>
          </button>
        );
      })}
    </div>
  );
}
