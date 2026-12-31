import type { PetView } from '../../core/types.js';
import type { Pose } from './petLook.js';

type Preview = { readonly pet: PetView | null; readonly pose: Pose };

const dog = (health: PetView['health'], missedDays: number): PetView => ({
  name: 'Preview',
  adoptedOn: '2026-12-03',
  health,
  missedDays,
  diedOn: health === 'dead' ? '2026-12-28' : null,
});

/** Every look, for `npm run dev` only: nothing here is saved, and the built app leaves it out. */
export const PREVIEWS: Readonly<Record<string, Preview>> = {
  'No dog': { pet: null, pose: 'happy' },
  Happy: { pet: dog('happy', 0), pose: 'happy' },
  Focusing: { pet: dog('happy', 0), pose: 'rest' },
  Break: { pet: dog('happy', 0), pose: 'play' },
  Sad: { pet: dog('sad', 1), pose: 'sad' },
  'Sad, break': { pet: dog('sad', 1), pose: 'play' },
  Sick: { pet: dog('sick', 2), pose: 'sick' },
  Tombstone: { pet: dog('dead', 3), pose: 'tombstone' },
};

