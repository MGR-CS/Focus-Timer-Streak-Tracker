import type { Hydrate } from '../types.js';

/** Turns the saved row, if any, into the state the app opens in. */
export const hydrate: Hydrate = (row) =>
  row === null
    ? { status: 'IDLE' }
    : {
        status: 'PAUSED',
        session: row.session,
        // A clean exit always saves PAUSED, so RUNNING means the app was cut off.
        reason: row.status === 'RUNNING' ? 'CRASH_RECOVERY' : 'RESTORED',
      };
