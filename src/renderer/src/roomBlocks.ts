import { mix } from '../../core/theme/colour.js';
import type { Theme } from '../../core/theme/palettes.js';
import type { PaletteId } from '../../core/types.js';

/** Size in art pixels, and how many screen pixels each takes. The room can also be drawn wider or narrower. */
export const ROOM = { width: 110, height: 44, scale: 4 };

export type TimeOfDay = 'morning' | 'day' | 'evening' | 'night';

export function timeOfDay(hour: number): TimeOfDay {
  if (hour >= 5 && hour < 8) return 'morning';
  if (hour >= 8 && hour < 17) return 'day';
  if (hour >= 17 && hour < 19) return 'evening';
  return 'night';
}

export interface Block {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly colour: string;
}

interface Sky {
  readonly top: string;
  readonly low: string;
  readonly hills: string;
  /** Sun, moon, stars and clouds. */
  readonly light: string;
}

interface RoomColours {
  readonly wall: string;
  readonly board: string;
  readonly skirting: string;
  readonly floor: string;
  readonly gap: string;
  readonly frame: string;
  readonly sill: string;
  readonly sky: Sky;
  readonly books: readonly [string, string, string];
  readonly plant: string;
  readonly leaf: string;
  readonly rug: string;
  readonly rugMiddle: string;
  readonly bowl: string;
  readonly bowlEdge: string;
  readonly food: string;
}

const SKY: Record<TimeOfDay, Sky> = {
  morning: { top: '#f7b58a', low: '#fde3b0', hills: '#6f8f62', light: '#fff1a8' },
  day: { top: '#6fc0ee', low: '#bfe6f8', hills: '#5fae5f', light: '#fbe06b' },
  evening: { top: '#6b4a86', low: '#f08a5d', hills: '#4a4a5e', light: '#ffd06b' },
  night: { top: '#0f1830', low: '#1a2747', hills: '#142036', light: '#f7e7a0' },
};
/** How much darker the room gets. */
const DUSK: Record<TimeOfDay, number> = { morning: 0.12, day: 0, evening: 0.28, night: 0.45 };

/** Palettes of a few tones name one for each thing, so nothing melts into what is behind it. */
const FEW_TONES: Partial<Record<PaletteId, { room: Omit<RoomColours, 'sky'>; sky: Record<TimeOfDay, Sky> }>> = {
  retro: {
    room: {
      wall: '#a3b77a',
      board: '#93a86b',
      skirting: '#4d6b43',
      floor: '#6d8a58',
      gap: '#5c7850',
      frame: '#1c2b1e',
      sill: '#1c2b1e',
      books: ['#1c2b1e', '#cfdca8', '#4d6b43'],
      plant: '#1c2b1e',
      leaf: '#4d6b43',
      rug: '#1c2b1e',
      rugMiddle: '#4d6b43',
      bowl: '#cfdca8',
      bowlEdge: '#1c2b1e',
      food: '#4d6b43',
    },
    sky: {
      morning: { top: '#b0c387', low: '#cfdca8', hills: '#6d8a58', light: '#f0f6da' },
      day: { top: '#cfdca8', low: '#cfdca8', hills: '#6d8a58', light: '#f0f6da' },
      evening: { top: '#5c7850', low: '#93a86b', hills: '#1c2b1e', light: '#e6efcb' },
      night: { top: '#1c2b1e', low: '#2c4030', hills: '#0c140d', light: '#cfdca8' },
    },
  },
  contrast: {
    room: {
      wall: '#1c1c1c',
      board: '#2e2e2e',
      skirting: '#ffffff',
      floor: '#000000',
      gap: '#4d4d4d',
      frame: '#ffffff',
      sill: '#ffffff',
      books: ['#ffe45c', '#ffffff', '#6ff0ff'],
      plant: '#ffffff',
      leaf: '#6ff0ff',
      rug: '#ffffff',
      rugMiddle: '#806700',
      bowl: '#ffffff',
      bowlEdge: '#6ff0ff',
      food: '#6ff0ff',
    },
    sky: {
      morning: { top: '#5c2e00', low: '#8a4a00', hills: '#a8a8a8', light: '#ffe45c' },
      day: { top: '#00505e', low: '#00505e', hills: '#a8a8a8', light: '#ffe45c' },
      evening: { top: '#2b1840', low: '#5c2e00', hills: '#a8a8a8', light: '#ffe45c' },
      night: { top: '#000000', low: '#000000', hills: '#4d4d4d', light: '#ffffff' },
    },
  },
};

function coloursFor(palette: PaletteId, theme: Theme, time: TimeOfDay): RoomColours {
  const few = FEW_TONES[palette];
  if (few !== undefined) return { ...few.room, sky: few.sky[time] };
  const dim = (colour: string, share = 1): string => mix(colour, '#10142a', DUSK[time] * share);
  const wall = dim(theme.wall);
  const floor = dim(theme.floor, 0.7);
  return {
    wall,
    board: mix(wall, '#000000', 0.1),
    skirting: mix(wall, '#000000', 0.38),
    floor,
    gap: mix(floor, '#000000', 0.18),
    frame: '#caa06a',
    sill: '#a87f4d',
    sky: SKY[time],
    books: ['#d8434e', '#7cc7ee', '#f7cf4a'],
    plant: '#4a9a5a',
    leaf: '#6cbb68',
    rug: '#8d3f4c',
    rugMiddle: '#b8566a',
    bowl: '#7cc7ee',
    bowlEdge: '#4a90b8',
    food: '#b88046',
  };
}

/**
 * The room as coloured blocks, back to front. In a wider or narrower room the
 * shelf keeps to the left, the window and bowl to the right, the rug to the middle.
 */
export function roomBlocks(palette: PaletteId, theme: Theme, time: TimeOfDay, width = ROOM.width): Block[] {
  const c = coloursFor(palette, theme, time);
  const blocks: Block[] = [];
  /** From one corner to the other, both included. */
  const fill = (x0: number, y0: number, x1: number, y1: number, colour: string): void => {
    blocks.push({ x: x0 + shift, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1, colour });
  };
  let shift = 0;
  const right = width - 1;
  const bottom = ROOM.height - 1;

  fill(0, 0, right, 30, c.wall);
  for (let x = 0; x < width; x += 10) fill(x, 0, x, 30, c.board);
  fill(0, 31, right, 33, c.skirting);
  fill(0, 34, right, bottom, c.floor);
  for (const y of [37, 41]) fill(0, y, right, y, c.gap);
  for (let x = 6; x < width; x += 22) {
    fill(x, 34, x, 36, c.gap);
    if (x + 9 <= right) fill(x + 9, 38, x + 9, 40, c.gap);
  }

  // Shelf
  fill(9, 16, 11, 21, c.books[0]);
  fill(12, 15, 14, 21, c.books[1]);
  fill(15, 17, 16, 21, c.books[2]);
  fill(20, 19, 23, 21, c.plant);
  fill(21, 17, 22, 18, c.leaf);
  fill(7, 22, 26, 23, c.frame);

  shift = Math.floor((width - ROOM.width) / 2);
  fill(30, 39, 78, bottom, c.rug);
  fill(32, 40, 76, 42, c.rugMiddle);

  shift = width - ROOM.width;
  // Window: sky, what is in it, hills, then the frame over the top.
  const { sky } = c;
  fill(82, 4, 103, 12, sky.top);
  fill(82, 13, 103, 22, sky.low);
  const lights: Record<TimeOfDay, readonly (readonly [number, number, number, number])[]> = {
    morning: [[90, 16, 95, 16], [89, 17, 96, 19], [84, 8, 88, 8]],
    day: [[85, 6, 89, 10], [95, 9, 101, 10], [97, 8, 100, 8], [84, 17, 89, 17]],
    evening: [[90, 17, 95, 17], [89, 18, 96, 19], [85, 6, 85, 6], [100, 8, 100, 8]],
    night: [[97, 6, 98, 8], [96, 7, 96, 8], [84, 6, 84, 6], [88, 9, 88, 9], [101, 10, 101, 10], [98, 17, 98, 17], [85, 16, 85, 16], [90, 15, 90, 15]],
  };
  lights[time].forEach(([x0, y0, x1, y1], index) => {
    const isCloud = time === 'day' && index > 0;
    fill(x0, y0, x1, y1, isCloud && FEW_TONES[palette] === undefined ? '#ffffff' : sky.light);
  });
  fill(82, 20, 103, 22, sky.hills);
  fill(83, 19, 85, 19, sky.hills);
  fill(99, 19, 100, 19, sky.hills);
  fill(80, 2, 105, 3, c.frame);
  fill(80, 23, 105, 24, c.frame);
  fill(80, 4, 81, 22, c.frame);
  fill(104, 4, 105, 22, c.frame);
  fill(92, 4, 93, 22, c.frame);
  fill(82, 12, 103, 13, c.frame);
  fill(79, 25, 106, 25, c.sill);

  // Bowl
  fill(86, 39, 86, 40, c.bowlEdge);
  fill(87, 38, 98, 41, c.bowl);
  fill(89, 37, 96, 37, c.food);
  return blocks;
}
