import type { Repository } from '../../../src/core/ports.js';
import type { LogicalDate, SessionProgress, Settings, TimerState } from '../../../src/core/types.js';

export interface Row {
  readonly status: Exclude<TimerState['status'], 'IDLE'>;
  readonly session: SessionProgress;
  readonly creditedMs: number;
}

/** A repository plus what the tests need to look inside it and to break it. */
export interface TestRepository extends Repository {
  readonly rows: readonly Row[];
  /** The most recent row. */
  readonly row: Row;
  readonly goals: ReadonlyMap<LogicalDate, number>;
  readonly settings: Settings;
  /** How many times saveSession succeeded. */
  readonly saves: number;
  /** While true every write throws an error with `failureMessage`. */
  failing: boolean;
  readonly failureMessage: string;
  /** Records an already finished day, for streak history. */
  addDay(logicalDate: LogicalDate, creditedMinutes: number, goalMinutes?: number): void;
  /** Close the database and open it again, as a restart would. */
  reopen(): void;
}
