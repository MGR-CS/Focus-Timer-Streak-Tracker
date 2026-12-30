import { describe, expect, test } from 'vitest';
import { PALETTES } from '../../src/core/theme/palettes.js';
import { PALETTE_IDS } from '../../src/core/types.js';
import { ROOM, roomBlocks, timeOfDay } from '../../src/renderer/src/roomBlocks.js';

test.each([
  [0, 'night'],
  [4, 'night'],
  [5, 'morning'],
  [7, 'morning'],
  [8, 'day'],
  [16, 'day'],
  [17, 'evening'],
  [18, 'evening'],
  [19, 'night'],
  [23, 'night'],
] as const)('at %i:00 the window shows %s', (hour, time) => {
  expect(timeOfDay(hour)).toBe(time);
});

describe.each(PALETTE_IDS)('the room in %s', (palette) => {
  test.each(
    (['morning', 'day', 'evening', 'night'] as const).flatMap((time) => [86, 110, 475].map((width) => [time, width] as const)),
  )('%s fills a room %i wide with valid blocks', (time, roomWidth) => {
    const blocks = roomBlocks(palette, PALETTES[palette], time, roomWidth);
    const covered = new Set<number>();
    for (const { x, y, width, height, colour } of blocks) {
      expect(colour).toMatch(/^#[0-9a-f]{6}$/);
      expect(width > 0 && height > 0 && x >= 0 && y >= 0).toBe(true);
      expect(x + width <= roomWidth && y + height <= ROOM.height).toBe(true);
      for (let row = y; row < y + height; row++) for (let col = x; col < x + width; col++) covered.add(row * roomWidth + col);
    }
    expect(covered.size).toBe(roomWidth * ROOM.height);
  });
});

test('the time of day changes what the window shows', () => {
  const at = (time: 'day' | 'night') => JSON.stringify(roomBlocks('midnight', PALETTES.midnight, time));
  expect(at('day')).not.toBe(at('night'));
});
