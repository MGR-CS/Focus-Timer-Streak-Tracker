import { describe, expect, test } from 'vitest';
import { DEFAULT_SETTINGS, invalidSettings } from '../../src/core/settings/settings.js';
import type { CustomPalette, Settings } from '../../src/core/types.js';
import { customPalette, settings } from './support/builders.js';

test('the defaults are valid and match the agreed values', () => {
  expect(invalidSettings(DEFAULT_SETTINGS)).toEqual([]);
  expect(DEFAULT_SETTINGS).toEqual({
    defaultSessionMinutes: 25,
    breaksEnabled: true,
    breakCount: 3,
    breakMinutes: 5,
    dailyGoalMinutes: 60,
    dayStartMinute: 0,
    countPartialAbandoned: false,
    soundVolume: 50,
    soundMuted: false,
    soundEnds: true,
    soundAlmostUp: true,
    soundTicking: false,
    soundButtons: false,
    overlayEnabled: true,
    sessionSound: 'chime',
    breakSound: 'chime',
    palette: 'midnight',
    plainFont: false,
    petVisible: true,
    holiday: false,
    customPalettes: { custom1: null, custom2: null, custom3: null },
  });
});

// Same limits as the CHECK in 007_ending_sounds.sql.
test.each<[keyof Settings, number, number]>([
  ['defaultSessionMinutes', 1, 600],
  ['breakCount', 1, 20],
  ['breakMinutes', 1, 120],
  ['dailyGoalMinutes', 1, 1440],
  ['dayStartMinute', 0, 1439],
  ['soundVolume', 0, 100],
])('%s accepts %i to %i whole numbers only', (key, min, max) => {
  const problems = (value: number): (keyof Settings)[] => invalidSettings({ ...DEFAULT_SETTINGS, [key]: value });
  expect(problems(min)).toEqual([]);
  expect(problems(max)).toEqual([]);
  for (const bad of [min - 1, max + 1, min + 0.5, Number.NaN]) expect(problems(bad)).toEqual([key]);
});

describe('custom palettes', () => {
  const problems = (over: Partial<CustomPalette>) =>
    invalidSettings(settings({ customPalettes: { custom1: null, custom2: customPalette(over), custom3: null } }));

  test.each<Partial<CustomPalette>>([
    { name: 'x' },
    { name: 'x'.repeat(20) },
    { page: -1, panel: 0, text: 0xffffff },
    { base: 'retro' },
  ])('%o is accepted', (over) => {
    expect(problems(over)).toEqual([]);
  });

  test.each<Partial<CustomPalette>>([
    { name: '' },
    { name: '  ' },
    { name: 'x'.repeat(21) },
    { page: -2 },
    { panel: 0x1000000 },
    { text: 0.5 },
    { focus: Number.NaN },
    { base: 'custom1' as CustomPalette['base'] },
  ])('%o is not', (over) => {
    expect(problems(over)).toEqual(['customPalettes']);
  });

  test('one can be chosen only if it exists', () => {
    const customPalettes = { custom1: null, custom2: customPalette(), custom3: null };
    expect(invalidSettings(settings({ customPalettes, palette: 'custom2' }))).toEqual([]);
    expect(invalidSettings(settings({ customPalettes, palette: 'custom1' }))).toEqual(['palette']);
  });
});

test('an unknown sound is not accepted', () => {
  expect(invalidSettings(settings({ sessionSound: 'rooster', breakSound: 'horn' as Settings['breakSound'] }))).toEqual(['breakSound']);
});

test('an unknown palette is not accepted', () => {
  expect(invalidSettings({ ...DEFAULT_SETTINGS, palette: 'sunset' as Settings['palette'] })).toEqual(['palette']);
});
