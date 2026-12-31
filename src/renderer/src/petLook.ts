import type { AppSnapshot, PetView } from '../../core/types.js';
import { formatDate, plural } from './text.js';

export type Pose = 'happy' | 'rest' | 'sad' | 'sick' | 'play' | 'tombstone';

/** What the dog is doing. Focus time is kept still; the ball is only for breaks. */
export function poseOf({ health }: PetView, { timer, breakRemainingMs }: Pick<AppSnapshot, 'timer' | 'breakRemainingMs'>): Pose {
  if (health === 'dead') return 'tombstone';
  if (health === 'sick') return 'sick';
  if (breakRemainingMs !== null) return 'play';
  if (health === 'sad') return 'sad';
  return timer.status === 'RUNNING' ? 'rest' : 'happy';
}

export function petText({ name, health, missedDays, adoptedOn, diedOn }: PetView): { label: string; hint: string } {
  switch (health) {
    case 'happy':
      return { label: name, hint: 'Rename' };
    case 'sad':
      return { label: `${name} is sad`, hint: `Yesterday's goal was not met. Meet today's to cheer ${name} up.` };
    case 'sick':
      return {
        label: `${name} is sick`,
        hint: `${plural(missedDays, 'goal')} in a row were not met. Meet today's to cure ${name}. Missing one more is fatal.`,
      };
    case 'dead':
      return { label: name, hint: `${formatDate(adoptedOn)}\nto ${formatDate(diedOn!)}` };
  }
}
