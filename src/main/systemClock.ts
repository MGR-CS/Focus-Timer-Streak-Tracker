import type { Clock } from '../core/ports.js';
import type { Instant, LocalTime } from '../core/types.js';

export class SystemClock implements Clock {
  now(): Instant {
    return {
      // Rounding the reading, not each difference, means rounding never adds up.
      monoMs: Number(process.hrtime.bigint() / 1_000_000n),
      utc: new Date().toISOString(),
    };
  }

  local(): LocalTime {
    const now = new Date();
    return {
      year: now.getFullYear(),
      month: now.getMonth() + 1,
      day: now.getDate(),
      hour: now.getHours(),
      minute: now.getMinutes(),
    };
  }
}
