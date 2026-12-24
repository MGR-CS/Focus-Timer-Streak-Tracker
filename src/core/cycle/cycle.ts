import type { BreakAfter, NextCycleSlot } from '../types.js';

export const breakAfter: BreakAfter = (completedPosition, settings) =>
  settings.breaksEnabled && completedPosition <= settings.breakCount ? settings.breakMinutes : null;

export const nextCycleSlot: NextCycleSlot = (last, settings, today, newCycleId) =>
  last !== null &&
  last.status === 'COMPLETED' &&
  last.logicalDate === today &&
  breakAfter(last.cycle.position, settings) !== null
    ? { cycleId: last.cycle.cycleId, position: last.cycle.position + 1 }
    : { cycleId: newCycleId, position: 1 };
