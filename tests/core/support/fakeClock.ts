import type { Clock } from '../../../src/core/ports.js';
import type { Instant, LocalTime } from '../../../src/core/types.js';

/** A clock the test moves by hand. Local time and UTC are kept equal for readability. */
export class FakeClock implements Clock {
  private monoMs = 1_000_000;
  private wallMs: number;

  constructor(localTime: string) {
    this.wallMs = Date.parse(`${localTime}Z`);
  }

  /** Real time passes: both clocks move. */
  advance(ms: number): void {
    this.monoMs += ms;
    this.wallMs += ms;
  }

  /** The system clock is changed (DST, time zone, manual): no real time passes. */
  setWall(localTime: string): void {
    this.wallMs = Date.parse(`${localTime}Z`);
  }

  /** After a reboot the monotonic clock starts again from a small number. */
  reboot(offMs: number): void {
    this.monoMs = 0;
    this.wallMs += offMs;
  }

  now(): Instant {
    return { monoMs: this.monoMs, utc: new Date(this.wallMs).toISOString() };
  }

  local(): LocalTime {
    const d = new Date(this.wallMs);
    return {
      year: d.getUTCFullYear(),
      month: d.getUTCMonth() + 1,
      day: d.getUTCDate(),
      hour: d.getUTCHours(),
      minute: d.getUTCMinutes(),
    };
  }
}
