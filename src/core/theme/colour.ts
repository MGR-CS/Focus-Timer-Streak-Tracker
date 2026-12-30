/** Colours are #rrggbb text in themes and whole numbers in settings. */
export const toHex = (value: number): string => `#${value.toString(16).padStart(6, '0')}`;
export const fromHex = (hex: string): number => Number.parseInt(hex.slice(1), 16);

const channels = (hex: string): [number, number, number] => {
  const value = fromHex(hex);
  return [value >> 16, (value >> 8) & 255, value & 255];
};

/** `amount` 0 gives `from`, 1 gives `to`. */
export function mix(from: string, to: string, amount: number): string {
  const [a, b] = [channels(from), channels(to)];
  const [r, g, blue] = a.map((c, i) => Math.round(c + (b[i]! - c) * amount));
  return toHex((r! << 16) | (g! << 8) | blue!);
}

/** WCAG relative luminance: 0 for black, 1 for white. */
export function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/** WCAG contrast ratio, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
