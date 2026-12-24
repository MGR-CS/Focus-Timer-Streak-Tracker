import type { Settings } from '../types.js';

/** Same values as the INSERT in 001_initial.sql. */
export const DEFAULT_SETTINGS: Settings = {
  defaultSessionMinutes: 25,
  breaksEnabled: true,
  breakCount: 3,
  breakMinutes: 5,
  dailyGoalMinutes: 60,
  dayStartMinute: 0,
  countPartialAbandoned: false,
};

/** Same limits as the CHECK in 001_initial.sql. */
export const SETTING_LIMITS = {
  defaultSessionMinutes: { min: 1, max: 600 },
  breakCount: { min: 1, max: 20 },
  breakMinutes: { min: 1, max: 120 },
  dailyGoalMinutes: { min: 1, max: 1440 },
  dayStartMinute: { min: 0, max: 1439 },
} as const;

type NumericSetting = keyof typeof SETTING_LIMITS;

export function isWithinLimits(key: NumericSetting, value: number): boolean {
  const { min, max } = SETTING_LIMITS[key];
  return Number.isInteger(value) && value >= min && value <= max;
}

/** Names of the settings whose values are not allowed; empty when all are fine. */
export function invalidSettings(settings: Settings): (keyof Settings)[] {
  return (Object.keys(SETTING_LIMITS) as NumericSetting[]).filter((key) => !isWithinLimits(key, settings[key]));
}
