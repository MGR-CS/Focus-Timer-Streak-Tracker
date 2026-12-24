import { describe, expect, test } from 'vitest';
import { hydrate } from '../../src/core/timer/hydrate.js';
import { transition } from '../../src/core/timer/transition.js';
import type { TimerEvent, TimerState, TimerStatus } from '../../src/core/types.js';
import { at, minutes, paused, running, session } from './support/builders.js';

/** Applies an event that must be legal and returns the new state. */
function apply(state: TimerState, event: TimerEvent): TimerState {
  const result = transition(state, event);
  if (!result.ok) throw new Error(`${result.from} rejected ${result.event}`);
  return result.state;
}

const start = (targetMs = minutes(50)): TimerEvent => ({
  type: 'START',
  at: at(0),
  id: 'session-1',
  targetMs,
  logicalDate: '2026-12-24',
  cycle: { cycleId: 'cycle-1', position: 1 },
});

describe('legal and illegal transitions', () => {
  const states: Record<TimerStatus, TimerState> = {
    IDLE: { status: 'IDLE' },
    RUNNING: running(),
    PAUSED: paused(),
    COMPLETED: { status: 'COMPLETED', session: session({ elapsedMs: minutes(50) }), completedAt: at(0).utc },
    ABANDONED: { status: 'ABANDONED', session: session(), creditedMs: 0 },
  };
  const events: Record<TimerEvent['type'], TimerEvent> = {
    START: start(),
    TICK: { type: 'TICK', at: at(1_000) },
    PAUSE: { type: 'PAUSE', at: at(1_000), reason: 'USER' },
    RESUME: { type: 'RESUME', at: at(1_000) },
    ABANDON: { type: 'ABANDON', at: at(1_000), creditPartial: false },
    ACKNOWLEDGE: { type: 'ACKNOWLEDGE' },
  };
  // Every state and event pair. null = must be rejected.
  const table: Record<TimerStatus, Record<TimerEvent['type'], TimerStatus | null>> = {
    IDLE: { START: 'RUNNING', TICK: 'IDLE', PAUSE: null, RESUME: null, ABANDON: null, ACKNOWLEDGE: null },
    RUNNING: { START: null, TICK: 'RUNNING', PAUSE: 'PAUSED', RESUME: null, ABANDON: 'ABANDONED', ACKNOWLEDGE: null },
    PAUSED: { START: null, TICK: 'PAUSED', PAUSE: null, RESUME: 'RUNNING', ABANDON: 'ABANDONED', ACKNOWLEDGE: null },
    COMPLETED: { START: null, TICK: 'COMPLETED', PAUSE: null, RESUME: null, ABANDON: null, ACKNOWLEDGE: 'IDLE' },
    ABANDONED: { START: null, TICK: 'ABANDONED', PAUSE: null, RESUME: null, ABANDON: null, ACKNOWLEDGE: 'IDLE' },
  };
  const pairs = (Object.keys(table) as TimerStatus[]).flatMap((from) =>
    (Object.keys(events) as TimerEvent['type'][]).map((event) => ({ from, event, to: table[from][event] })),
  );

  test.each(pairs)('$from + $event -> $to', ({ from, event, to }) => {
    const result = transition(states[from], events[event]);
    if (to === null) {
      expect(result).toEqual({ ok: false, error: 'ILLEGAL_TRANSITION', from, event });
    } else {
      expect(result.ok && result.state.status).toBe(to);
    }
  });

  test.each([0, -1, 1.5, Number.NaN])('START rejects a target of %s ms', (targetMs) => {
    expect(transition({ status: 'IDLE' }, start(targetMs))).toMatchObject({ ok: false, error: 'INVALID_TARGET' });
  });
});

describe('measuring time', () => {
  test('a new session starts at zero', () => {
    expect(apply({ status: 'IDLE' }, start())).toEqual(running());
  });

  test('a tick adds the monotonic delta and moves the heartbeat', () => {
    expect(apply(running(), { type: 'TICK', at: at(1_007) })).toEqual(
      running({ elapsedMs: 1_007, lastHeartbeatAt: at(1_007).utc }, 1_007),
    );
  });

  test('a changed system clock does not affect elapsed time', () => {
    const jumped = { monoMs: 1_000, utc: '2031-01-01T00:00:00.000Z' };
    expect(apply(running(), { type: 'TICK', at: jumped })).toMatchObject({ session: { elapsedMs: 1_000 } });
  });

  test('pausing between ticks keeps the partial tick', () => {
    expect(apply(running({ elapsedMs: 5_000 }, 5_000), { type: 'PAUSE', at: at(5_400), reason: 'USER' })).toMatchObject({
      status: 'PAUSED',
      reason: 'USER',
      session: { elapsedMs: 5_400 },
    });
  });

  test('PRD: a 3-hour pause at 22:00 left resumes from exactly 22:00', () => {
    const elapsedMs = minutes(50) - minutes(22);
    const threeHoursOn = minutes(28) + 3 * 60 * minutes(1);
    const resumed = apply(paused({ elapsedMs }), { type: 'RESUME', at: at(threeHoursOn) });
    expect(resumed).toMatchObject({ status: 'RUNNING', session: { elapsedMs } });
    expect(apply(resumed, { type: 'TICK', at: at(threeHoursOn + 1_000) })).toMatchObject({
      session: { elapsedMs: elapsedMs + 1_000 },
    });
  });
});

describe('gap detection', () => {
  test('a delta of exactly 15 000 ms is credited', () => {
    expect(apply(running(), { type: 'TICK', at: at(15_000) })).toMatchObject({
      status: 'RUNNING',
      session: { elapsedMs: 15_000 },
    });
  });

  test('a delta of 15 001 ms is discarded and pauses at the last heartbeat', () => {
    const before = running({ elapsedMs: 60_000, lastHeartbeatAt: at(60_000).utc }, 60_000);
    expect(apply(before, { type: 'TICK', at: at(75_001) })).toEqual({
      status: 'PAUSED',
      session: before.session,
      reason: 'GAP',
    });
  });

  test('a monotonic reading that goes backwards is treated as a gap', () => {
    expect(apply(running({ elapsedMs: 9_000 }, 9_000), { type: 'TICK', at: at(8_999) })).toMatchObject({
      status: 'PAUSED',
      reason: 'GAP',
      session: { elapsedMs: 9_000 },
    });
  });

  test('pressing Pause just after waking does not credit the time asleep', () => {
    expect(
      apply(running({ elapsedMs: 9_000 }, 9_000), { type: 'PAUSE', at: at(minutes(60)), reason: 'USER' }),
    ).toMatchObject({ status: 'PAUSED', reason: 'GAP', session: { elapsedMs: 9_000 } });
  });

  test('stopping just after waking does not credit the time asleep', () => {
    expect(
      apply(running({ elapsedMs: 9_000 }, 9_000), { type: 'ABANDON', at: at(minutes(60)), creditPartial: true }),
    ).toMatchObject({ status: 'ABANDONED', creditedMs: 9_000, session: { elapsedMs: 9_000 } });
  });

  test('a gap long enough to pass the target does not complete the session', () => {
    const before = running({ elapsedMs: minutes(49) }, 0);
    expect(apply(before, { type: 'TICK', at: at(minutes(10)) })).toMatchObject({ status: 'PAUSED' });
  });
});

describe('finishing', () => {
  const almost = running({ elapsedMs: minutes(50) - 500 }, 0);

  test('reaching the target completes, with elapsed clamped to the target', () => {
    expect(apply(almost, { type: 'TICK', at: at(1_000) })).toEqual({
      status: 'COMPLETED',
      session: { ...almost.session, elapsedMs: minutes(50), lastHeartbeatAt: at(1_000).utc },
      completedAt: at(1_000).utc,
    });
  });

  test('one millisecond short of the target keeps running', () => {
    expect(apply(almost, { type: 'TICK', at: at(499) }).status).toBe('RUNNING');
  });

  test.each<TimerEvent>([
    { type: 'PAUSE', at: at(1_000), reason: 'USER' },
    { type: 'ABANDON', at: at(1_000), creditPartial: false },
  ])('$type after the target was reached completes instead', (event) => {
    expect(apply(almost, event).status).toBe('COMPLETED');
  });

  test('stopping credits partial time only when asked to', () => {
    const stop = (creditPartial: boolean): TimerState =>
      apply(paused({ elapsedMs: 9_000 }), { type: 'ABANDON', at: at(1), creditPartial });
    expect(stop(false)).toMatchObject({ creditedMs: 0, session: { elapsedMs: 9_000 } });
    expect(stop(true)).toMatchObject({ creditedMs: 9_000 });
  });
});

describe('change tells the caller when to save', () => {
  test.each<[TimerState, TimerEvent, string]>([
    [running(), { type: 'TICK', at: at(1_000) }, 'PROGRESS'],
    [running(), { type: 'TICK', at: at(60_000) }, 'TRANSITION'],
    [running(), { type: 'PAUSE', at: at(1_000), reason: 'USER' }, 'TRANSITION'],
    [paused(), { type: 'TICK', at: at(1_000) }, 'NONE'],
  ])('case %#', (state, event, change) => {
    expect(transition(state, event)).toMatchObject({ ok: true, change });
  });
});

test('random event sequences never lose progress, overrun or invent time', () => {
  let seed = 42;
  const random = (n: number): number => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return Math.floor((seed / 2_147_483_648) * n);
  };
  for (let run = 0; run < 300; run++) {
    const target = minutes(5);
    let mono = 0;
    let state = apply({ status: 'IDLE' }, start(target));
    let previous = 0;
    let allowed = 0;
    for (let step = 0; step < 100 && (state.status === 'RUNNING' || state.status === 'PAUSED'); step++) {
      const delta = random(20) === 0 ? 15_001 + random(1_000_000) : random(15_001);
      mono += delta;
      if (state.status === 'RUNNING' && delta <= 15_000) allowed += delta;
      const event = ([
        { type: 'TICK', at: at(mono) },
        { type: 'TICK', at: at(mono) },
        { type: 'PAUSE', at: at(mono), reason: 'USER' },
        { type: 'RESUME', at: at(mono) },
      ] as const)[random(4)]!;
      const result = transition(state, event);
      if (!result.ok) {
        // A rejected event is not a heartbeat, so apply a tick to keep the sum comparable.
        state = apply(state, { type: 'TICK', at: at(mono) });
      } else {
        state = result.state;
      }
      if (state.status === 'IDLE') throw new Error('session vanished');
      const { elapsedMs } = state.session;
      expect(elapsedMs).toBeGreaterThanOrEqual(previous);
      expect(elapsedMs).toBe(Math.min(allowed, target));
      previous = elapsedMs;
    }
  }
});

describe('hydrate', () => {
  test('no saved session gives IDLE', () => {
    expect(hydrate(null)).toEqual({ status: 'IDLE' });
  });

  test('a RUNNING row means a crash: it loads PAUSED with its saved time', () => {
    const saved = session({ elapsedMs: 123_000 });
    expect(hydrate({ status: 'RUNNING', session: saved })).toEqual({
      status: 'PAUSED',
      session: saved,
      reason: 'CRASH_RECOVERY',
    });
  });

  test('a PAUSED row loads PAUSED', () => {
    const saved = session({ elapsedMs: 123_000 });
    expect(hydrate({ status: 'PAUSED', session: saved })).toEqual({
      status: 'PAUSED',
      session: saved,
      reason: 'RESTORED',
    });
  });
});
