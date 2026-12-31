import { isQualified } from '../streak/computeStreak.js';
import { nextDate } from '../streak/logicalDate.js';
import type { DayRecord, DaysOff, LogicalDate, PetHealth, PetRecord, PetView, SessionProgress, Settings } from '../types.js';

export const MAX_PET_NAME = 20;
export const isPetName = (name: string): boolean => name.trim() !== '' && name.trim().length <= MAX_PET_NAME;

/** Whether the time's-up window has the dog in it. A tombstone stays in the room. */
export const petIsShown = (pet: PetView | null, { petVisible }: Settings): boolean =>
  petVisible && pet !== null && pet.health !== 'dead';

const HEALTH: readonly PetHealth[] = ['happy', 'sad', 'sick', 'dead'];
const DEADLY = 3;

/**
 * Pure. How the pet is, worked out from the log and never stored, so a wrong
 * clock or a late save cannot do lasting harm.
 *
 * A day is missed if its goal was not met. The day of adoption and today are
 * not judged, nor are days off. Meeting a goal, today's included, cures it.
 */
export function checkPet(
  pet: PetRecord,
  days: readonly DayRecord[],
  daysOff: readonly DaysOff[],
  today: LogicalDate,
  openSession: SessionProgress | null,
): PetView {
  const met = new Set(days.filter(isQualified).map((day) => day.logicalDate));
  // A session begun on an earlier day may still save that day, so the pet holds on until it ends.
  const waitingFor = openSession !== null && openSession.logicalDate < today ? openSession.logicalDate : null;
  const isOff = (date: LogicalDate): boolean =>
    date === waitingFor || daysOff.some(({ from, to }) => from <= date && (to === null || date <= to));

  let missedDays = 0;
  for (let date = nextDate(pet.adoptedOn); date < today; date = nextDate(date)) {
    if (met.has(date)) missedDays = 0;
    else if (!isOff(date)) missedDays = Math.min(missedDays + 1, waitingFor === null ? DEADLY : DEADLY - 1);
    if (missedDays === DEADLY) return { ...pet, health: 'dead', missedDays, diedOn: date };
  }
  if (met.has(today)) missedDays = 0;
  return { ...pet, health: HEALTH[missedDays]!, missedDays, diedOn: null };
}
