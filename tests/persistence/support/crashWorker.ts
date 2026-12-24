/**
 * A child process that runs the real core on a real database until it is
 * killed. Each turn of the loop is one second of timer time.
 */
import { randomUUID } from 'node:crypto';
import { writeSync } from 'node:fs';
import { TimerController } from '../../../src/core/timer/controller.js';
import type { CommandResult } from '../../../src/core/types.js';
import { openDatabase } from '../../../src/main/persistence/database.js';
import { SqliteRepository } from '../../../src/main/persistence/sqliteRepository.js';

const path = process.argv[2];
if (path === undefined) throw new Error('usage: crashWorker <database>');

let monoMs = 0;
const controller = new TimerController({
  clock: {
    now: () => ({ monoMs, utc: new Date(Date.UTC(2026, 11, 24) + monoMs).toISOString() }),
    local: () => ({ year: 2026, month: 12, day: 24, hour: 9, minute: 0 }),
  },
  repository: new SqliteRepository(openDatabase(path)),
  newId: randomUUID,
});

const begun: CommandResult =
  controller.snapshot().timer.status === 'IDLE' ? controller.start(600) : controller.resume();
if (!begun.ok) throw new Error(begun.message);

setInterval(() => {
  monoMs += 1_000;
  controller.tick();
  const { timer, saveError } = controller.snapshot();
  if (timer.status !== 'RUNNING' || saveError !== null) throw new Error(`${timer.status} ${saveError}`);
  writeSync(1, `${timer.session.elapsedMs}\n`);
}, 1);
