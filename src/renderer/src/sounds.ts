import type { AppSnapshot } from '../../core/types.js';

export type Sound = 'sessionEnd' | 'breakEnd' | 'cycleEnd';

/** A break whose last known time left was more than this was skipped or slept through. */
const LAST_MOMENT_MS = 1_500;

/** Which sound, if any, marks the change from one snapshot to the next. */
export function soundFor(before: AppSnapshot | null, after: AppSnapshot): Sound | null {
  if (before === null || after.timer.status !== 'COMPLETED') return null;
  if (before.timer.status !== 'COMPLETED') return after.breakRemainingMs === null ? 'cycleEnd' : 'sessionEnd';

  const ranOut =
    before.breakRemainingMs !== null && before.breakRemainingMs <= LAST_MOMENT_MS && after.breakRemainingMs === null;
  return ranOut ? 'breakEnd' : null;
}
