import type { CustomPalette, DayRecord, Instant, SessionProgress, Settings, TimerState } from '../../../src/core/types.js';

export const minutes = (n: number): number => n * 60_000;

/** A monotonic reading with a matching UTC label. */
export const at = (monoMs: number): Instant => ({
  monoMs,
  utc: new Date(Date.UTC(2026, 11, 24, 1) + monoMs).toISOString(),
});

export const session = (over: Partial<SessionProgress> = {}): SessionProgress => ({
  id: 'session-1',
  logicalDate: '2026-12-24',
  cycle: { cycleId: 'cycle-1', position: 1 },
  targetMs: minutes(50),
  elapsedMs: 0,
  startedAt: at(0).utc,
  lastHeartbeatAt: at(0).utc,
  ...over,
});

export const running = (
  over: Partial<SessionProgress> = {},
  lastTickMonoMs = 0,
): Extract<TimerState, { status: 'RUNNING' }> => ({
  status: 'RUNNING',
  session: session(over),
  lastTickMonoMs,
});

export const paused = (over: Partial<SessionProgress> = {}): Extract<TimerState, { status: 'PAUSED' }> => ({
  status: 'PAUSED',
  session: session(over),
  reason: 'USER',
});

export const day = (logicalDate: string, creditedMinutes: number, goalMinutes = 60): DayRecord => ({
  logicalDate,
  goalMinutes,
  creditedMs: minutes(creditedMinutes),
  sessionCount: creditedMinutes > 0 ? 1 : 0,
});

/** One of the user's own palettes, for now the same as Midnight. */
export const customPalette = (over: Partial<CustomPalette> = {}): CustomPalette => ({
  name: 'Custom 1',
  base: 'midnight',
  page: -1,
  panel: -1,
  text: -1,
  focus: -1,
  rest: -1,
  ...over,
});

export const settings = (over: Partial<Settings> = {}): Settings => ({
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
  plainFont: false,
  petVisible: true,
  holiday: false,
  customPalettes: { custom1: null, custom2: null, custom3: null },
  ...over,
});
