import { expect, test } from 'vitest';
import { SystemClock } from '../../src/main/systemClock.js';

test('monotonic readings are whole milliseconds that track real time', async () => {
  const clock = new SystemClock();
  const before = clock.now().monoMs;
  await new Promise((resolve) => setTimeout(resolve, 50));
  const passed = clock.now().monoMs - before;
  expect(Number.isSafeInteger(before)).toBe(true);
  expect(passed).toBeGreaterThanOrEqual(45);
  expect(passed).toBeLessThan(5_000);
});

test('UTC and local fields describe the current moment', () => {
  const clock = new SystemClock();
  const now = new Date();
  expect(Math.abs(Date.parse(clock.now().utc) - now.getTime())).toBeLessThan(1_000);
  const { year, month, day, hour, minute } = clock.local();
  expect(Math.abs(new Date(year, month - 1, day, hour, minute).getTime() - now.getTime())).toBeLessThan(61_000);
});
