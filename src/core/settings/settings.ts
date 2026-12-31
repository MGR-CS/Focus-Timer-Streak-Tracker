import { CUSTOM_IDS, type CustomPalette, PALETTE_IDS, type PaletteId, type Settings, SOUND_IDS } from '../types.js';

/** Same values as the INSERTs in the migrations. */
export const DEFAULT_SETTINGS: Settings = {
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
  customPalettes: { custom1: null, custom2: null, custom3: null },
  plainFont: false,
  petVisible: true,
  holiday: false,
};

/** Same limits as the CHECK in 007_ending_sounds.sql. */
export const SETTING_LIMITS = {
  defaultSessionMinutes: { min: 1, max: 600 },
  breakCount: { min: 1, max: 20 },
  breakMinutes: { min: 1, max: 120 },
  dailyGoalMinutes: { min: 1, max: 1440 },
  dayStartMinute: { min: 0, max: 1439 },
  soundVolume: { min: 0, max: 100 },
} as const;

export const MAX_PALETTE_NAME = 20;

type NumericSetting = keyof typeof SETTING_LIMITS;

export function isWithinLimits(key: NumericSetting, value: number): boolean {
  const { min, max } = SETTING_LIMITS[key];
  return Number.isInteger(value) && value >= min && value <= max;
}

/** Names of the settings whose values are not allowed; empty when all are fine. */
export function invalidSettings(settings: Settings): (keyof Settings)[] {
  const numbers = (Object.keys(SETTING_LIMITS) as NumericSetting[]).filter((key) => !isWithinLimits(key, settings[key]));
  const { palette, customPalettes } = settings;
  const customsOk = CUSTOM_IDS.every((id) => customPalettes[id] === null || isValidCustom(customPalettes[id]));
  const paletteOk = isReadyMade(palette) || (CUSTOM_IDS.includes(palette) && customPalettes[palette] !== null);
  const sounds = (['sessionSound', 'breakSound'] as const).filter((key) => !SOUND_IDS.includes(settings[key]));
  return [...numbers, ...sounds, ...(customsOk ? [] : (['customPalettes'] as const)), ...(paletteOk ? [] : (['palette'] as const))];
}

export const isReadyMade = (palette: Settings['palette']): palette is PaletteId =>
  (PALETTE_IDS as readonly string[]).includes(palette);

function isValidCustom({ name, base, page, panel, text, focus, rest }: CustomPalette): boolean {
  return (
    name.trim() !== '' &&
    name.length <= MAX_PALETTE_NAME &&
    PALETTE_IDS.includes(base) &&
    [page, panel, text, focus, rest].every((colour) => Number.isInteger(colour) && colour >= -1 && colour <= 0xffffff)
  );
}
