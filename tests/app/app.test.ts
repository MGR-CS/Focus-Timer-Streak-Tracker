import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron, type ElectronApplication, type Page } from 'playwright-core';
import { expect, onTestFinished, test } from 'vitest';
import { openDatabase } from '../../src/main/persistence/database.js';
import { SqliteRepository } from '../../src/main/persistence/sqliteRepository.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const executablePath = createRequire(import.meta.url)('electron') as unknown as string;

/** A private data folder, so the tests never touch your own sessions. */
function dataFolder(): string {
  const folder = mkdtempSync(join(tmpdir(), 'focus-timer-app-'));
  onTestFinished(() => rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  return folder;
}

const args = (folder: string): string[] => [
  root,
  `--user-data-dir=${folder}`,
  ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), // Chromium will not run as root otherwise
];

async function open(folder: string, extraArgs: string[] = []): Promise<{ app: ElectronApplication; page: Page }> {
  const app = await _electron.launch({ executablePath, args: [...args(folder), ...extraArgs] });
  onTestFinished(() => app.close().catch(() => undefined));
  const page = await app.firstWindow();
  page.setDefaultTimeout(10_000);
  await page.getByRole('timer').waitFor();
  return { app, page };
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const clock = async (page: Page): Promise<string> => page.getByRole('timer').innerText();
const state = async (page: Page): Promise<string> => page.locator('.state').innerText();

/** Leaves a session in the database as a crash would: RUNNING, with `leftMs` to go. */
function seedSession(folder: string, leftMs: number, goalMinutes = 60): void {
  const db = openDatabase(join(folder, 'focus-timer.db'));
  const repository = new SqliteRepository(db);
  const now = new Date();
  const pad = (n: number): string => String(n).padStart(2, '0');
  const session = {
    id: 'a'.repeat(36),
    logicalDate: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
    cycle: { cycleId: 'b'.repeat(36), position: 1 },
    targetMs: 25 * 60_000,
    elapsedMs: 0,
    startedAt: now.toISOString(),
    lastHeartbeatAt: now.toISOString(),
  };
  const running = { status: 'RUNNING', session, lastTickMonoMs: 0 } as const;
  repository.createSession(running, goalMinutes);
  repository.saveSession({ ...running, session: { ...session, elapsedMs: session.targetMs - leftMs } });
  db.close();
}

test('start, pause, resume and stop', async () => {
  const { page } = await open(dataFolder());
  expect([await state(page), await clock(page)]).toEqual(['Ready', '25:00']);
  await page.getByText('0 of 3 sessions').waitFor(); // 60 minutes at 25 each

  await button(page, 'Start session').click();
  await page.getByText('Focusing').waitFor();
  await expect.poll(() => clock(page), { timeout: 5_000 }).toBe('24:58');

  await button(page, 'Pause').click();
  await button(page, 'Resume').waitFor();
  const frozen = await clock(page);
  await page.waitForTimeout(2_500);
  expect(await clock(page)).toBe(frozen);

  await button(page, 'Resume').click();
  await expect.poll(() => clock(page), { timeout: 5_000 }).not.toBe(frozen);

  // Stop pauses while it asks. Calling it off carries on, and is what Enter does.
  await button(page, 'Stop').click();
  await button(page, 'Keep session').waitFor();
  expect(await state(page)).toBe('Paused');
  const asked = await clock(page);
  await page.waitForTimeout(2_500);
  expect(await clock(page)).toBe(asked);
  await page.keyboard.press('Enter');
  await page.getByText('Focusing').waitFor();

  // A session that was already paused stays paused.
  await button(page, 'Pause').click();
  await button(page, 'Resume').waitFor();
  await button(page, 'Stop').click();
  await button(page, 'Keep session').click();
  await button(page, 'Resume').waitFor();
  expect(await state(page)).toBe('Paused');

  await button(page, 'Stop').click();
  await button(page, 'Stop session').click();
  await page.getByText('not counted').waitFor();

  await button(page, 'Log').click();
  await page.getByRole('cell', { name: 'Stopped' }).waitFor();
});

test('killing the app mid-session: it reopens paused, at most 10 seconds behind', async () => {
  const folder = dataFolder();
  const first = await open(folder);
  await button(first.page, 'Start session').click();
  await expect.poll(() => clock(first.page), { timeout: 15_000 }).toBe('24:52');
  const gone = new Promise((resolve) => first.app.process().once('exit', resolve));
  first.app.process().kill('SIGKILL');
  await gone;

  const { page } = await open(folder);
  expect(await state(page)).toBe('Paused');
  await page.getByText('closed unexpectedly').waitFor();
  const [minutes, seconds] = (await clock(page)).split(':').map(Number);
  const left = minutes! * 60 + seconds!;
  expect(left).toBeGreaterThanOrEqual(24 * 60 + 51);
  expect(left).toBeLessThanOrEqual(24 * 60 + 52 + 10);
});

test('closing the window saves the session as paused', async () => {
  const folder = dataFolder();
  const first = await open(folder);
  await button(first.page, 'Start session').click();
  await expect.poll(() => clock(first.page), { timeout: 5_000 }).toBe('24:58');
  await first.app.close();

  const { page } = await open(folder);
  expect(await state(page)).toBe('Paused');
  expect(['24:57', '24:58']).toContain(await clock(page));
});

test('finishing a session starts a break, meets the goal and fills the log', async () => {
  const folder = dataFolder();
  seedSession(folder, 2_000, 25);
  const { app, page } = await open(folder);
  // Minimised, because that is when a sound matters most.
  await page.evaluate(`window.notes = 0;
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (when) { window.notes++; start.call(this, when); };`);
  await button(page, 'Resume').click();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.minimize());
  await expect.poll(() => state(page), { timeout: 10_000 }).toBe('Break');
  expect(await page.evaluate('window.notes')).toBe(2);
  expect(await clock(page)).toMatch(/^(5:00|4:5\d)$/);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.restore());
  await page.getByText('Daily goal met').waitFor();
  await page.getByText('1 of 1 session').waitFor();
  await page.getByText('Streak: 1 day').waitFor();

  await button(page, 'Log').click();
  await page.getByText('Goal met: 25 min of 25 min.').waitFor();
  await page.getByRole('cell', { name: 'Finished' }).waitFor();

  await button(page, 'Timer').click();
  await button(page, 'Skip break').click();
  await button(page, 'Start session').click();
  await page.getByText('Focusing').waitFor();
});

test('settings are checked, saved and used, and survive a restart', async () => {
  const folder = dataFolder();
  const first = await open(folder);
  await button(first.page, 'Settings').click();
  await first.page.getByLabel('Session length').fill('0');
  await button(first.page, 'Save settings').click();
  await first.page.getByText('Session length must be a whole number from 1 to 600.').waitFor();

  await first.page.getByLabel('Session length').fill('40');
  await first.page.getByLabel('A new day starts at').fill('04:30');
  await first.page.getByLabel('Take breaks between sessions').uncheck();
  await button(first.page, 'Save settings').click();
  await first.page.getByText('Settings saved.').waitFor();
  await button(first.page, 'Timer').click();
  expect(await clock(first.page)).toBe('40:00');
  await first.app.close();

  const { page } = await open(folder);
  expect(await clock(page)).toBe('40:00');
  await button(page, 'Settings').click();
  expect(await page.getByLabel('A new day starts at').inputValue()).toBe('04:30');
  expect(await page.getByLabel('Take breaks between sessions').isChecked()).toBe(false);
});

test('a sleep signal pauses at once and says why', async () => {
  const { app, page } = await open(dataFolder());
  await button(page, 'Start session').click();
  await page.getByText('Focusing').waitFor();
  await app.evaluate(({ powerMonitor }) => powerMonitor.emit('suspend'));
  await page.getByText('the computer went to sleep').waitFor();
  expect(await state(page)).toBe('Paused');
});

// Windows has no signal that freezes a process.
test.skipIf(process.platform === 'win32')('being frozen for 17 seconds adds no time and pauses', async () => {
  const { app, page } = await open(dataFolder());
  await button(page, 'Start session').click();
  await expect.poll(() => clock(page), { timeout: 5_000 }).toBe('24:58');
  app.process().kill('SIGSTOP');
  await new Promise((resolve) => setTimeout(resolve, 17_000));
  app.process().kill('SIGCONT');
  await page.getByText('That time was not counted.').waitFor();
  expect(['24:57', '24:58']).toContain(await clock(page));
});

test('the window has no access to Node, and a second copy will not open', async () => {
  const folder = dataFolder();
  const { page } = await open(folder);
  expect(await page.evaluate("typeof require + ' ' + typeof process")).toBe('undefined undefined');
  await expect(open(folder)).rejects.toThrow();
  expect(await state(page)).toBe('Ready');
});

test('the app contacts nothing on the internet', async () => {
  const folder = dataFolder();
  const log = join(folder, 'network.json');
  const { app, page } = await open(folder, [`--log-net-log=${log}`]);
  await button(page, 'Start session').click();
  await page.waitForTimeout(8_000);
  await app.close();
  const text = readFileSync(log, 'utf8');
  expect(text).toContain('logEventTypes'); // the log really was written
  expect(text.match(/https?:\/\/[^"\\ ]+/g) ?? []).toEqual([]);
});
