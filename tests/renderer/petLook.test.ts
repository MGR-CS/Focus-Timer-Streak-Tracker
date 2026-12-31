import { describe, expect, test } from 'vitest';
import type { AppSnapshot, PetHealth, PetView } from '../../src/core/types.js';
import { petText, poseOf } from '../../src/renderer/src/petLook.js';
import { at, day, paused, running, session } from '../core/support/builders.js';

const pet = (health: PetHealth): PetView => ({
  name: 'Mochi',
  adoptedOn: '2026-12-03',
  health,
  missedDays: ['happy', 'sad', 'sick', 'dead'].indexOf(health),
  diedOn: health === 'dead' ? '2027-01-02' : null,
});
const snapshot = (over: Partial<AppSnapshot>): AppSnapshot => ({
  timer: { status: 'IDLE' },
  today: day('2026-12-24', 0),
  streak: { currentStreak: 0, todayQualified: false, pending: null },
  breakRemainingMs: null,
  breakPaused: false,
  cycle: { position: 1, total: 4 },
  pet: null,
  tasks: [],
  currentTaskId: null,
  saveError: null,
  ...over,
});
const idle = snapshot({});
const focusing = snapshot({ timer: running() });
const onPause = snapshot({ timer: paused() });
const onBreak = snapshot({
  timer: { status: 'COMPLETED', session: session(), completedAt: at(0).utc },
  breakRemainingMs: 60_000,
});

describe('what the dog does', () => {
  test.each([
    ['happy', idle, 'happy'],
    ['happy', focusing, 'rest'],
    ['happy', onPause, 'happy'],
    ['happy', onBreak, 'play'],
    ['sad', idle, 'sad'],
    ['sad', focusing, 'sad'],
    ['sad', onBreak, 'play'],
    ['sick', focusing, 'sick'],
    ['sick', onBreak, 'sick'],
    ['dead', onBreak, 'tombstone'],
  ] as const)('%s', (health, when, pose) => {
    expect(poseOf(pet(health), when)).toBe(pose);
  });
});

test('its label names it, and says only what is wrong', () => {
  expect(petText(pet('happy'))).toEqual({ label: 'Mochi', hint: 'Rename' });
  expect(petText(pet('sad'))).toEqual({
    label: 'Mochi is sad',
    hint: "Yesterday's goal was not met. Meet today's to cheer Mochi up.",
  });
  expect(petText(pet('sick'))).toEqual({
    label: 'Mochi is sick',
    hint: "2 goals in a row were not met. Meet today's to cure Mochi. Missing one more is fatal.",
  });
  expect(petText(pet('dead'))).toEqual({ label: 'Mochi', hint: 'Dec 3, 2026\nto Jan 2, 2027' });
});
