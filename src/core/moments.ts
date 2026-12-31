import type { AppSnapshot } from './types.js';

/** Something worth a sound. The first three also open the time's-up window. */
export type Moment = 'sessionEnd' | 'breakEnd' | 'cycleEnd' | 'almostUp' | 'tick';

export const ALMOST_UP_MS = 60_000;

/** A break whose last known time left was more than this was skipped or slept through. */
const LAST_MOMENT_MS = 1_500;

/** What, if anything, happened between one snapshot and the next. */
export function momentBetween(before: AppSnapshot | null, after: AppSnapshot): Moment | null {
  if (before === null) return null;

  if (after.timer.status === 'COMPLETED') {
    if (before.timer.status !== 'COMPLETED') return after.breakRemainingMs === null ? 'cycleEnd' : 'sessionEnd';
    if (before.breakRemainingMs === null) return null;
    if (after.breakRemainingMs === null) return before.breakRemainingMs <= LAST_MOMENT_MS ? 'breakEnd' : null;
    return reachedLastMinute(before.breakRemainingMs, after.breakRemainingMs) ? 'almostUp' : null;
  }

  if (before.timer.status === 'RUNNING' && after.timer.status === 'RUNNING') {
    const { elapsedMs: was } = before.timer.session;
    const { elapsedMs: is, targetMs } = after.timer.session;
    if (reachedLastMinute(targetMs - was, targetMs - is)) return 'almostUp';
    if (Math.floor(was / 1_000) !== Math.floor(is / 1_000)) return 'tick';
  }
  return null;
}

/** Time until the session or break under way ends, or null if none is counting down. */
export function timeToEnd({ timer, breakRemainingMs, breakPaused }: AppSnapshot): number | null {
  if (timer.status === 'RUNNING') return timer.session.targetMs - timer.session.elapsedMs;
  return breakPaused ? null : breakRemainingMs;
}

/** Whether the time's-up window should be open. Closing it by hand is up to the caller. */
export function overlayAfter(open: boolean, before: AppSnapshot | null, after: AppSnapshot): boolean {
  const moment = momentBetween(before, after);
  if (moment === 'sessionEnd' || moment === 'breakEnd' || moment === 'cycleEnd') return true;
  if (!open || after.timer.status !== 'COMPLETED') return false;
  const breakWasCutShort = before?.breakRemainingMs != null && after.breakRemainingMs === null;
  return !breakWasCutShort;
}

function reachedLastMinute(beforeMs: number, afterMs: number): boolean {
  return beforeMs > ALMOST_UP_MS && afterMs <= ALMOST_UP_MS;
}
