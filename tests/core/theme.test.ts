import { describe, expect, test } from 'vitest';
import { contrast, fromHex, toHex } from '../../src/core/theme/colour.js';
import { PALETTES } from '../../src/core/theme/palettes.js';
import { basePalette, resolveTheme } from '../../src/core/theme/theme.js';
import type { Theme } from '../../src/core/theme/palettes.js';
import { type CustomPalette, PALETTE_IDS } from '../../src/core/types.js';
import { customPalette, settings } from './support/builders.js';

// WCAG 2 AA asks 4.5 for text and 3 for shapes that carry meaning.
const PAIRS: [keyof Theme, keyof Theme, number][] = [
  ['ink', 'page', 4.5],
  ['ink', 'panel', 4.5],
  ['ink', 'rest-panel', 4.5],
  ['ink', 'field', 4.5],
  ['quiet', 'page', 4.5],
  ['quiet', 'panel', 4.5],
  ['alert', 'page', 4.5],
  ['edge', 'page', 3],
  ['edge', 'panel', 3],
  ['edge', 'rest-panel', 3],
  ['focus', 'track', 3],
  ['rest', 'track', 3],
  ['day-0-ink', 'page', 4.5],
  ['day-1-ink', 'day-1', 4.5],
  ['day-2-ink', 'day-2', 4.5],
  ['day-3-ink', 'day-3', 4.5],
  ['day-4-ink', 'day-4', 4.5],
];
const unreadable = (theme: Theme): string[] =>
  PAIRS.filter(([front, back, least]) => contrast(theme[front], theme[back]) < least).map(
    ([front, back]) => `${front} on ${back}: ${contrast(theme[front], theme[back]).toFixed(2)}`,
  );

describe('colours', () => {
  test('hex and stored numbers convert both ways', () => {
    expect([toHex(0), toHex(0x0a1b2c), fromHex('#0a1b2c')]).toEqual(['#000000', '#0a1b2c', 0x0a1b2c]);
  });

  test('contrast runs from 1 to 21, in either order', () => {
    expect(contrast('#ffffff', '#ffffff')).toBe(1);
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21);
    expect(contrast('#ffffff', '#000000')).toBeCloseTo(21);
  });
});

describe.each(PALETTE_IDS)('palette %s', (palette) => {
  const theme = PALETTES[palette];

  test('is readable', () => {
    expect(unreadable(theme)).toEqual([]);
    expect(contrast(theme.mark, theme.track)).toBeGreaterThanOrEqual(3);
    expect(contrast(theme.mark, theme.focus)).toBeGreaterThanOrEqual(3);
  });

  test('has clear steps between calendar shades', () => {
    const steps = ([1, 2, 3, 4] as const).map((n) => contrast(theme[`day-${n}`], theme.page));
    for (let i = 1; i < steps.length; i++) expect(steps[i]! / steps[i - 1]!).toBeGreaterThan(1.3);
  });

  test('is used exactly as drawn when nothing is customised', () => {
    expect(resolveTheme(settings({ palette }))).toEqual(theme);
  });
});

describe('custom palettes', () => {
  const using = (over: Partial<CustomPalette>) =>
    settings({ palette: 'custom3', customPalettes: { custom1: null, custom2: null, custom3: customPalette(over) } });

  test.each(PALETTE_IDS)('one based on %s looks the same until a colour is changed', (base) => {
    expect(resolveTheme(using({ base }))).toEqual(PALETTES[base]);
    expect(basePalette(using({ base }))).toBe(base);
  });

  test('replace the palette colour they are named after', () => {
    const theme = resolveTheme(
      using({ page: 0x101820, panel: 0x203040, text: 0xfafafa, focus: 0xe08030, rest: 0x40c0a0 }),
    );
    expect(theme).toMatchObject({ page: '#101820', panel: '#203040', ink: '#fafafa', focus: '#e08030', rest: '#40c0a0' });
  });

  test('a new focus bar color leaves the page alone and recolours the calendar', () => {
    const base = PALETTES.midnight;
    const theme = resolveTheme(using({ focus: 0xe08030 }));
    expect([theme.page, theme.panel, theme.edge, theme.rest]).toEqual([base.page, base.panel, base.edge, base.rest]);
    expect(theme['day-3']).toBe('#e08030');
    expect(theme['day-1']).not.toBe(base['day-1']);
  });

  test('a new break bar color recolours only the break', () => {
    const base = PALETTES.midnight;
    const theme = resolveTheme(using({ rest: 0xc060c0 }));
    expect(theme['rest-panel']).not.toBe(base['rest-panel']);
    expect({ ...theme, rest: '', 'rest-hi': '', 'rest-panel': '', edge: '' }).toEqual({
      ...base,
      rest: '',
      'rest-hi': '',
      'rest-panel': '',
      edge: '',
    });
  });

  test('whatever is chosen, what the app works out is readable if the chosen colors are', () => {
    let seed = 7;
    const random = (n: number): number => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return Math.floor((seed / 2_147_483_648) * n);
    };
    const maybe = (): number => (random(2) === 0 ? -1 : random(0x1000000));
    let checked = 0;
    for (let i = 0; i < 20_000; i++) {
      const chosen = using({
        base: PALETTE_IDS[random(PALETTE_IDS.length)]!,
        page: maybe(),
        panel: maybe(),
        text: maybe(),
        focus: maybe(),
        rest: maybe(),
      });
      const theme = resolveTheme(chosen);
      const { ink, page, panel, focus, rest, track } = theme;
      if (Math.min(contrast(ink, page), contrast(ink, panel)) < 4.5) continue;
      if (Math.min(contrast(focus, track), contrast(rest, track)) < 3) continue;
      checked++;
      const problems = unreadable(theme);
      if (problems.length > 0) throw new Error(`${JSON.stringify(chosen)}\n${problems.join('\n')}`);
    }
    expect(checked).toBeGreaterThan(500);
  });
});
