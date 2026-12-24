import {
  GAP_THRESHOLD_MS,
  type Instant,
  type SessionProgress,
  type TimerEvent,
  type TimerState,
  type Transition,
  type TransitionResult,
} from '../types.js';

type Running = Extract<TimerState, { status: 'RUNNING' }>;
type Ended = Extract<TimerState, { status: 'COMPLETED' }>;

/** The timer state machine. Any event a state does not list is rejected. */
export const transition: Transition = (state, event) => {
  if (event.type === 'TICK' && state.status !== 'RUNNING') return { ok: true, state, change: 'NONE' };

  switch (state.status) {
    case 'IDLE':
      return event.type === 'START' ? start(state, event) : illegal(state, event);

    case 'RUNNING':
      return whileRunning(state, event);

    case 'PAUSED':
      if (event.type === 'RESUME') {
        return moved({
          status: 'RUNNING',
          session: { ...state.session, lastHeartbeatAt: event.at.utc },
          lastTickMonoMs: event.at.monoMs,
        });
      }
      if (event.type === 'ABANDON') return moved(abandoned(state.session, event.creditPartial));
      return illegal(state, event);

    case 'COMPLETED':
    case 'ABANDONED':
      return event.type === 'ACKNOWLEDGE' ? moved({ status: 'IDLE' }) : illegal(state, event);
  }
};

function start(state: TimerState, event: Extract<TimerEvent, { type: 'START' }>): TransitionResult {
  if (!Number.isSafeInteger(event.targetMs) || event.targetMs <= 0) {
    return { ok: false, error: 'INVALID_TARGET', from: state.status, event: event.type };
  }
  return moved({
    status: 'RUNNING',
    session: {
      id: event.id,
      logicalDate: event.logicalDate,
      cycle: event.cycle,
      targetMs: event.targetMs,
      elapsedMs: 0,
      startedAt: event.at.utc,
      lastHeartbeatAt: event.at.utc,
    },
    lastTickMonoMs: event.at.monoMs,
  });
}

/** TICK, PAUSE and ABANDON all bring elapsed time up to date before anything else. */
function whileRunning(state: Running, event: TimerEvent): TransitionResult {
  if (event.type !== 'TICK' && event.type !== 'PAUSE' && event.type !== 'ABANDON') return illegal(state, event);

  const advanced = advance(state, event.at);
  if (advanced !== 'GAP' && advanced.status === 'COMPLETED') return moved(advanced);

  // After a gap, fall back to the last verified heartbeat.
  const { session } = advanced === 'GAP' ? state : advanced;

  if (event.type === 'ABANDON') return moved(abandoned(session, event.creditPartial));
  if (advanced === 'GAP') return moved({ status: 'PAUSED', session, reason: 'GAP' });
  if (event.type === 'PAUSE') return moved({ status: 'PAUSED', session, reason: event.reason });
  return { ok: true, state: advanced, change: 'PROGRESS' };
}

/** Adds the time since the last tick, unless it is too large to be trusted. */
function advance(state: Running, at: Instant): Running | Ended | 'GAP' {
  const delta = at.monoMs - state.lastTickMonoMs;
  if (delta < 0 || delta > GAP_THRESHOLD_MS) return 'GAP';

  const { targetMs } = state.session;
  const elapsedMs = Math.min(state.session.elapsedMs + delta, targetMs);
  const session = { ...state.session, elapsedMs, lastHeartbeatAt: at.utc };
  return elapsedMs === targetMs
    ? { status: 'COMPLETED', session, completedAt: at.utc }
    : { status: 'RUNNING', session, lastTickMonoMs: at.monoMs };
}

function abandoned(session: SessionProgress, creditPartial: boolean): TimerState {
  return { status: 'ABANDONED', session, creditedMs: creditPartial ? session.elapsedMs : 0 };
}

function moved(state: TimerState): TransitionResult {
  return { ok: true, state, change: 'TRANSITION' };
}

function illegal(state: TimerState, event: TimerEvent): TransitionResult {
  return { ok: false, error: 'ILLEGAL_TRANSITION', from: state.status, event: event.type };
}
