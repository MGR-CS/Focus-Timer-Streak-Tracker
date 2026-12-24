import { expect, test } from 'vitest';
import { DEFAULT_SETTINGS, invalidSettings } from '../../src/core/settings/settings.js';
import type { Settings } from '../../src/core/types.js';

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
  });
});

// Same limits as the CHECK in 001_initial.sql.
test.each<[keyof Settings, number, number]>([
  ['defaultSessionMinutes', 1, 600],
  ['breakCount', 1, 20],
  ['breakMinutes', 1, 120],
  ['dailyGoalMinutes', 1, 1440],
  ['dayStartMinute', 0, 1439],
])('%s accepts %i to %i whole numbers only', (key, min, max) => {
  const problems = (value: number): (keyof Settings)[] => invalidSettings({ ...DEFAULT_SETTINGS, [key]: value });
  expect(problems(min)).toEqual([]);
  expect(problems(max)).toEqual([]);
  for (const bad of [min - 1, max + 1, min + 0.5, Number.NaN]) expect(problems(bad)).toEqual([key]);
});
