import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const css = readFileSync(new URL('../../src/renderer/src/styles.css', import.meta.url), 'utf8');
const colours = (block: string): Record<string, string> =>
  Object.fromEntries([...block.matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map((m) => [m[1]!, m[2]!]));
const dark = css.indexOf('@media (prefers-color-scheme: dark)');
const light = colours(css.slice(0, dark));
const themes = { light, dark: { ...light, ...colours(css.slice(dark, css.indexOf('* {'))) } };

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(a: string, b: string): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high! + 0.05) / (low! + 0.05);
}

// WCAG 2 AA asks 4.5 for text and 3 for shapes that carry meaning.
const pairs: [string, string, number][] = [
  ['ink', 'page', 4.5],
  ['ink', 'panel', 4.5],
  ['ink', 'rest-panel', 4.5],
  ['ink', 'field', 4.5],
  ['quiet', 'page', 4.5],
  ['alert', 'page', 4.5],
  ['edge', 'page', 3],
  ['edge', 'panel', 3],
  ['edge', 'rest-panel', 3],
  ['focus', 'track', 3],
  ['rest', 'track', 3],
  ['mark', 'track', 3],
  ['mark', 'focus', 3],
  ['day-0-ink', 'page', 4.5],
  ['day-1-ink', 'day-1', 4.5],
  ['day-2-ink', 'day-2', 4.5],
  ['day-3-ink', 'day-3', 4.5],
  ['day-4-ink', 'day-4', 4.5],
];

for (const [name, theme] of Object.entries(themes)) {
  test.each(pairs)(`${name}: %s on %s is at least %d to 1`, (front, back, least) => {
    expect(contrast(theme[front]!, theme[back]!)).toBeGreaterThanOrEqual(least);
  });

  test(`${name}: each calendar shade is a clear step further from the page`, () => {
    const steps = [1, 2, 3, 4].map((n) => contrast(theme[`day-${n}`]!, theme['page']!));
    for (let i = 1; i < steps.length; i++) expect(steps[i]! / steps[i - 1]!).toBeGreaterThan(1.3);
  });
}
