import { defineConfig } from 'vitest/config';

/** Drives the real, built app. Run with `npm run test:app`. */
export default defineConfig({
  test: { include: ['tests/app/**/*.test.ts'], testTimeout: 60_000, fileParallelism: false },
});
