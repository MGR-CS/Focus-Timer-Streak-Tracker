import { isReadyMade } from '../settings/settings.js';
import type { CustomPalette, PaletteId, Settings } from '../types.js';
import { contrast, luminance, mix, toHex } from './colour.js';
import { PALETTES, type Theme } from './palettes.js';

const TEXT = 4.5;
const SHAPE = 3;

const chosen = (value: number, fallback: string): string => (value < 0 ? fallback : toHex(value));

/** The colours to draw with. */
export function resolveTheme({ palette, customPalettes }: Settings): Theme {
  if (isReadyMade(palette)) return PALETTES[palette];
  const custom = customPalettes[palette];
  return custom === null ? PALETTES.midnight : customTheme(custom);
}

/** The ready-made palette in use, or the one that the user's own is based on. */
export function basePalette({ palette, customPalettes }: Settings): PaletteId {
  return isReadyMade(palette) ? palette : (customPalettes[palette]?.base ?? 'midnight');
}

/** The base, with the changed colours in place and everything that depends on them worked out again. */
export function customTheme(custom: CustomPalette): Theme {
  const base = PALETTES[custom.base];
  const page = chosen(custom.page, base.page);
  const panel = chosen(custom.panel, base.panel);
  const ink = chosen(custom.text, base.ink);
  const focus = chosen(custom.focus, base.focus);
  const rest = chosen(custom.rest, base.rest);
  const surfacesChanged = page !== base.page || panel !== base.panel || ink !== base.ink;

  let theme: Theme = { ...base, page, panel, ink, focus, rest };
  if (surfacesChanged) theme = { ...theme, ...surfaces(theme) };
  if (surfacesChanged || focus !== base.focus) theme = { ...theme, ...focusColours(theme) };
  if (surfacesChanged || rest !== base.rest) theme = { ...theme, ...breakColours(theme) };
  return theme;
}

function surfaces({ page, panel, ink, alert }: Theme): Partial<Theme> {
  // Inputs and grooves step away from the text colour, so text on them gains contrast.
  const away = luminance(ink) > luminance(page) ? '#000000' : '#ffffff';
  const field = mix(page, away, 0.45);
  return {
    field,
    track: field,
    quiet: firstReadable([0.7, 0.8, 0.9, 1], (k) => mix(page, ink, k), [page, panel], TEXT),
    edge: firstReadable([0.5, 0.6, 0.7, 0.8, 0.9, 1], (k) => mix(page, ink, k), [page, panel], SHAPE),
    alert: firstReadable([0, 0.25, 0.5, 0.75, 1], (k) => mix(alert, ink, k), [page], TEXT),
    'ink-shade': mix(ink, page, 0.4),
    'day-0-ink': ink,
    wall: mix(panel, ink, 0.22),
  };
}

function focusColours({ page, ink, focus, track }: Theme): Partial<Theme> {
  const beyond = luminance(ink) > luminance(page) ? '#ffffff' : '#000000';
  const shades = [mix(page, focus, 0.3), mix(page, focus, 0.65), focus, mix(focus, beyond, 0.6)] as const;
  const inkOn = (shade: string): string => bestOf(['#ffffff', '#000000'], [shade]);
  return {
    'focus-hi': mix(focus, '#ffffff', 0.4),
    mark: bestOf(['#ffffff', '#cccccc', '#999999', '#666666', '#333333', '#000000'], [track, focus]),
    'day-1': shades[0],
    'day-1-ink': inkOn(shades[0]),
    'day-2': shades[1],
    'day-2-ink': inkOn(shades[1]),
    'day-3': shades[2],
    'day-3-ink': inkOn(shades[2]),
    'day-4': shades[3],
    'day-4-ink': inkOn(shades[3]),
  };
}

function breakColours({ panel, ink, edge, rest }: Theme): Partial<Theme> {
  const tinted = [0.35, 0.28, 0.21, 0.14, 0.07]
    .map((k) => mix(panel, rest, k))
    .find((colour) => contrast(ink, colour) >= TEXT && contrast(edge, colour) >= SHAPE);
  return { 'rest-hi': mix(rest, '#ffffff', 0.4), 'rest-panel': tinted ?? panel };
}

/** The first candidate with enough contrast against every background, or else the last. */
function firstReadable(
  steps: readonly number[],
  candidate: (step: number) => string,
  backgrounds: readonly string[],
  least: number,
): string {
  const step = steps.find((k) => backgrounds.every((back) => contrast(candidate(k), back) >= least));
  return candidate(step ?? steps.at(-1)!);
}

/** The candidate whose weakest contrast against the backgrounds is strongest. */
function bestOf(candidates: readonly string[], backgrounds: readonly string[]): string {
  const weakest = (colour: string): number => Math.min(...backgrounds.map((back) => contrast(colour, back)));
  return candidates.reduce((best, colour) => (weakest(colour) > weakest(best) ? colour : best));
}
