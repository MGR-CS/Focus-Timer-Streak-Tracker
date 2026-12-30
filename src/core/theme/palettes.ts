import type { PaletteId } from '../types.js';

/** Every colour the app uses, by role. Each becomes a CSS variable of the same name. */
export interface Theme {
  readonly page: string;
  readonly panel: string;
  /** Inside of inputs. */
  readonly field: string;
  readonly ink: string;
  /** Lower edge of the main button. */
  readonly 'ink-shade': string;
  /** Less important text. */
  readonly quiet: string;
  /** Frames. */
  readonly edge: string;
  readonly alert: string;
  /** Empty part of a bar. */
  readonly track: string;
  readonly focus: string;
  /** Lit top edge of the focus bar. */
  readonly 'focus-hi': string;
  /** The break bar. */
  readonly rest: string;
  readonly 'rest-hi': string;
  /** The panel during a break. */
  readonly 'rest-panel': string;
  /** Lines between sessions on the daily bar. */
  readonly mark: string;
  readonly 'day-0-ink': string;
  /** Calendar shades, up to 4 for a met goal. */
  readonly 'day-1': string;
  readonly 'day-1-ink': string;
  readonly 'day-2': string;
  readonly 'day-2-ink': string;
  readonly 'day-3': string;
  readonly 'day-3-ink': string;
  readonly 'day-4': string;
  readonly 'day-4-ink': string;
  /** The room. */
  readonly wall: string;
  readonly floor: string;
}

export const PALETTE_NAMES: Record<PaletteId, string> = {
  midnight: 'Midnight',
  daylight: 'Daylight',
  dark: 'Dark',
  blossom: 'Blossom',
  retro: 'Retro',
  contrast: 'High contrast',
};

export const PALETTES: Record<PaletteId, Theme> = {
  midnight: {
    page: '#161f2c',
    panel: '#26344a',
    field: '#0e1521',
    ink: '#f3f6fa',
    'ink-shade': '#9fb0c6',
    quiet: '#b4c0d0',
    edge: '#8b9bb2',
    alert: '#ff9fab',
    track: '#0e1521',
    focus: '#3f7fdc',
    'focus-hi': '#7fb0f5',
    rest: '#3fae93',
    'rest-hi': '#86e0c8',
    'rest-panel': '#1d4540',
    mark: '#f3f6fa',
    'day-0-ink': '#f3f6fa',
    'day-1': '#24426b',
    'day-1-ink': '#ffffff',
    'day-2': '#2f66b3',
    'day-2-ink': '#ffffff',
    'day-3': '#5f9bf0',
    'day-3-ink': '#101010',
    'day-4': '#b9d8ff',
    'day-4-ink': '#101010',
    wall: '#4f6390',
    floor: '#8a6346',
  },
  daylight: {
    page: '#eef3f8',
    panel: '#d5e1ee',
    field: '#ffffff',
    ink: '#14233a',
    'ink-shade': '#3f5878',
    quiet: '#445673',
    edge: '#587090',
    alert: '#a32638',
    track: '#ffffff',
    focus: '#2b66b8',
    'focus-hi': '#6ea3e6',
    rest: '#1f7a66',
    'rest-hi': '#5cb8a2',
    'rest-panel': '#c5e3da',
    mark: '#050c17',
    'day-0-ink': '#14233a',
    'day-1': '#c3daf6',
    'day-1-ink': '#101010',
    'day-2': '#7fb0ea',
    'day-2-ink': '#101010',
    'day-3': '#2b66b8',
    'day-3-ink': '#ffffff',
    'day-4': '#0d2f5e',
    'day-4-ink': '#ffffff',
    wall: '#8fb0d4',
    floor: '#a97c56',
  },
  dark: {
    page: '#181818',
    panel: '#2b2b2b',
    field: '#0e0e0e',
    ink: '#f4f4f4',
    'ink-shade': '#a3a3a3',
    quiet: '#c2c2c2',
    edge: '#979797',
    alert: '#ff9fab',
    track: '#0e0e0e',
    focus: '#3f7fdc',
    'focus-hi': '#7fb0f5',
    rest: '#3fae93',
    'rest-hi': '#86e0c8',
    'rest-panel': '#1f403a',
    mark: '#f4f4f4',
    'day-0-ink': '#f4f4f4',
    'day-1': '#2a4263',
    'day-1-ink': '#ffffff',
    'day-2': '#2f66b3',
    'day-2-ink': '#ffffff',
    'day-3': '#5f9bf0',
    'day-3-ink': '#101010',
    'day-4': '#b9d8ff',
    'day-4-ink': '#101010',
    wall: '#505050',
    floor: '#6a5443',
  },
  blossom: {
    page: '#fdf0f5',
    panel: '#f6d3e1',
    field: '#ffffff',
    ink: '#41182d',
    'ink-shade': '#8a5570',
    quiet: '#7a4560',
    edge: '#a0607f',
    alert: '#a11f3a',
    track: '#ffffff',
    focus: '#c23a72',
    'focus-hi': '#ee86ad',
    rest: '#2b7a68',
    'rest-hi': '#6cc0ab',
    'rest-panel': '#cfe8dc',
    mark: '#24091a',
    'day-0-ink': '#41182d',
    'day-1': '#f9cfdf',
    'day-1-ink': '#101010',
    'day-2': '#ee93b6',
    'day-2-ink': '#101010',
    'day-3': '#c23a72',
    'day-3-ink': '#ffffff',
    'day-4': '#6d1740',
    'day-4-ink': '#ffffff',
    wall: '#e3a5bd',
    floor: '#b0785f',
  },
  retro: {
    page: '#cfdca8',
    panel: '#b5c78c',
    field: '#dfe9c0',
    ink: '#1c2b1e',
    'ink-shade': '#48603f',
    quiet: '#34492f',
    edge: '#47603e',
    alert: '#1c2b1e',
    track: '#e6efcb',
    focus: '#5c7850',
    'focus-hi': '#6d8a58',
    rest: '#5c7850',
    'rest-hi': '#6d8a58',
    'rest-panel': '#a3b77a',
    mark: '#0c140d',
    'day-0-ink': '#1c2b1e',
    'day-1': '#b0c387',
    'day-1-ink': '#101010',
    'day-2': '#86a067',
    'day-2-ink': '#101010',
    'day-3': '#4d6b43',
    'day-3-ink': '#ffffff',
    'day-4': '#1c2b1e',
    'day-4-ink': '#ffffff',
    wall: '#a3b77a',
    floor: '#6d8a58',
  },
  contrast: {
    page: '#000000',
    panel: '#1c1c1c',
    field: '#000000',
    ink: '#ffffff',
    'ink-shade': '#bdbdbd',
    quiet: '#ffffff',
    edge: '#ffffff',
    alert: '#ffb3b3',
    track: '#000000',
    focus: '#b38a00',
    'focus-hi': '#ffe45c',
    rest: '#00a3b8',
    'rest-hi': '#6ff0ff',
    'rest-panel': '#002b33',
    mark: '#ffffff',
    'day-0-ink': '#ffffff',
    'day-1': '#4a3b00',
    'day-1-ink': '#ffffff',
    'day-2': '#806700',
    'day-2-ink': '#ffffff',
    'day-3': '#c79a00',
    'day-3-ink': '#000000',
    'day-4': '#ffe45c',
    'day-4-ink': '#000000',
    wall: '#2b2b2b',
    floor: '#4d4d4d',
  },
};
