import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { beforeAll, expect, test } from 'vitest';
import { hydrate } from '../../src/core/timer/hydrate.js';
import { SqliteRepository } from '../../src/main/persistence/sqliteRepository.js';
import { openForTest, tempDatabasePath } from './support/tempDatabase.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const outDir = `${root}node_modules/.crash-test`;

beforeAll(async () => {
  await build({
    root,
    configFile: false,
    logLevel: 'error',
    build: {
      ssr: 'tests/persistence/support/crashWorker.ts',
      outDir,
      emptyOutDir: true,
      rolldownOptions: { output: { entryFileNames: 'worker.mjs' } },
    },
  });
}, 30_000);

/** Runs the worker, kills it without warning, and returns the last time it reported. */
function runAndKill(path: string, afterReports: number, extraMs: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [`${outDir}/worker.mjs`, path]);
    let output = '';
    let errors = '';
    let killed = false;
    child.stderr.on('data', (chunk: Buffer) => (errors += chunk));
    child.stdout.on('data', (chunk: Buffer) => {
      output += chunk;
      if (!killed && output.split('\n').length > afterReports) {
        killed = true;
        setTimeout(() => child.kill('SIGKILL'), extraMs);
      }
    });
    child.on('error', reject);
    child.on('close', () => {
      // The final piece may be a line cut short by the kill.
      const reports = output.split('\n').slice(0, -1);
      if (killed && errors === '') resolve(Number(reports.at(-1)));
      else reject(new Error(errors || 'the worker stopped by itself'));
    });
  });
}

test('killing the process again and again never loses more than 10 s, gains time, or damages the file', async () => {
  const path = tempDatabasePath();
  let previous = 0;
  for (let round = 0; round < 10; round++) {
    const reported = await runAndKill(path, 8 + round * 3, round % 4);

    const db = openForTest(path);
    const state = hydrate(new SqliteRepository(db).loadActiveSession());
    expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
    expect(db.prepare('SELECT COUNT(*) FROM sessions').pluck().get()).toBe(1);
    db.close();

    if (state.status !== 'PAUSED') throw new Error(`expected PAUSED, got ${state.status}`);
    expect(state.reason).toBe('CRASH_RECOVERY');
    const { elapsedMs } = state.session;
    expect(elapsedMs).toBeGreaterThanOrEqual(reported - 10_000);
    // One more second may have been saved but not yet reported.
    expect(elapsedMs).toBeLessThanOrEqual(reported + 1_000);
    expect(elapsedMs).toBeGreaterThan(previous);
    previous = elapsedMs;
  }
}, 60_000);
