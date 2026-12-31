import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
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
  const overlayOpens = app.waitForEvent('window');
  await button(page, 'Resume').click();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => !w.isAlwaysOnTop())!.minimize());
  await expect.poll(() => state(page), { timeout: 10_000 }).toBe('Break');
  // Two notes, played three times over so that it lasts.
  expect(await page.evaluate('window.notes')).toBe(6);
  expect(await clock(page)).toMatch(/^(5:00|4:5\d)$/);
  await (await overlayOpens).close();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => !w.isAlwaysOnTop())!.restore());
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

/** What the main process knows about the time's-up window. */
const overlayWindow = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows().find((w) => w.getTitle().startsWith('Time is up'));
    return window ? { visible: window.isVisible(), focused: window.isFocused(), onTop: window.isAlwaysOnTop() } : null;
  });

test("the time's-up window appears on top without taking the keyboard, and drives the timer", async () => {
  const folder = dataFolder();
  seedSession(folder, 2_000);
  const { app, page } = await open(folder);
  await button(page, 'Settings').click();
  await page.getByLabel('Session length').focus();
  await button(page, 'Timer').click();
  const opens = app.waitForEvent('window');
  await button(page, 'Resume').click();
  const overlay = await opens;
  await overlay.getByRole('heading', { name: 'Session done' }).waitFor();
  await overlay.getByText(/^Break: [45]:\d\d left$/).waitFor();
  await expect.poll(() => overlayWindow(app)).toEqual({ visible: true, focused: false, onTop: true });

  // Skipping the break from here closes the window and moves the timer on.
  const closes = overlay.waitForEvent('close');
  // The window can be gone before the click reports back; what follows shows that it worked.
  await button(overlay, 'Skip break').click().catch(() => undefined);
  await closes;
  expect(await state(page)).toBe('Finished');
  expect(await overlayWindow(app)).toBeNull();
});

test("closing the time's-up window leaves the break running, and closing the app closes both", async () => {
  const folder = dataFolder();
  seedSession(folder, 2_000);
  const { app, page } = await open(folder);
  let opens = app.waitForEvent('window');
  await button(page, 'Resume').click();
  const closes = (await opens).waitForEvent('close');
  await button(await opens, 'Close').click().catch(() => undefined);
  await closes;
  await page.waitForTimeout(2_500);
  expect(await state(page)).toBe('Break');
  expect(await overlayWindow(app)).toBeNull();
  await app.close();

  // The next session, with the window left open while the app is closed.
  const again = dataFolder();
  seedSession(again, 2_000);
  const second = await open(again);
  await button(second.page, 'Resume').click();
  await expect.poll(async () => (await overlayWindow(second.app))?.visible, { timeout: 8_000 }).toBe(true);
  const gone = new Promise((resolve) => second.app.process().once('exit', resolve));
  await second.app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()
      .find((w) => !w.isAlwaysOnTop())!
      .close();
  });
  await gone;
});

test("the time's-up window is made ready unseen, and appears with its contents drawn", async () => {
  const folder = dataFolder();
  seedSession(folder, 4_000);
  const { app, page } = await open(folder);
  await app.evaluate(({ app: electron }) => {
    electron.on('browser-window-created', (_event, window) => {
      window.once('show', () => {
        void window.webContents.executeJavaScript('document.body.innerText').then((text: string) => {
          (globalThis as { atShow?: string }).atShow = text;
        });
      });
    });
  });
  await button(page, 'Resume').click();
  await expect.poll(async () => (await overlayWindow(app))?.visible).toBe(false);
  await button(page, 'Pause').click();
  await expect.poll(() => overlayWindow(app)).toBeNull();
  await button(page, 'Resume').click();
  await expect.poll(async () => (await overlayWindow(app))?.visible, { timeout: 8_000 }).toBe(true);
  await expect.poll(() => app.evaluate(() => (globalThis as { atShow?: string }).atShow)).toContain('Session done');
});

test("colours changed just before the end reach the time's-up window", async () => {
  const folder = dataFolder();
  seedSession(folder, 8_000);
  const { app, page } = await open(folder);
  await button(page, 'Resume').click();
  await expect.poll(async () => (await overlayWindow(app))?.visible).toBe(false);
  const colour = "getComputedStyle(document.documentElement).getPropertyValue('--page')";
  const before = await page.evaluate(colour);
  const prepared = app.windows().find((each) => each.url().includes('overlay'))!;
  await expect.poll(() => prepared.evaluate(colour)).toBe(before);
  await page.evaluate("focusTimer.getSettings().then((saved) => focusTimer.saveSettings({ ...saved, palette: 'retro' }))");
  await expect.poll(async () => (await overlayWindow(app))?.visible, { timeout: 12_000 }).toBe(true);
  const overlay = app.windows().find((each) => each.url().includes('overlay'))!;
  await page.reload(); // so that it reads the saved colours too
  await expect.poll(() => page.evaluate(colour)).not.toBe(before);
  expect(await overlay.evaluate(colour)).toBe(await page.evaluate(colour));
});

test('covered windows are not held back', async () => {
  const { app } = await open(dataFolder());
  const switches = await app.evaluate(({ app: electron }) => [
    electron.commandLine.hasSwitch('disable-renderer-backgrounding'),
    electron.commandLine.hasSwitch('disable-backgrounding-occluded-windows'),
    electron.commandLine.getSwitchValue('disable-features').includes('CalculateNativeWinOcclusion'),
  ]);
  expect(switches).toEqual([true, true, true]);
});

test('a break can be paused and resumed', async () => {
  const folder = dataFolder();
  seedSession(folder, 1_500);
  const { page } = await open(folder);
  await button(page, 'Resume').click();
  await button(page, 'Pause break').click();
  await page.getByText('Break paused', { exact: true }).waitFor();
  // Starting the next session is offered only once the break is over.
  expect(await button(page, 'Start session').count()).toBe(0);
  const frozen = await clock(page);
  await page.waitForTimeout(2_200);
  expect(await clock(page)).toBe(frozen);
  await button(page, 'Resume break').click();
  await expect.poll(() => clock(page), { timeout: 4_000 }).not.toBe(frozen);
  expect(await state(page)).toBe('Break');
});

test.each([true, false])("a break can be paused and resumed from the time's-up window, dog: %s", async (withDog) => {
  const folder = dataFolder();
  if (withDog) seedPet(folder, 0);
  seedSession(folder, 4_000);
  const { app, page } = await open(folder);
  await page.evaluate("focusTimer.addTask({ name: 'Read the long chapter on time series and take notes', minutes: null, repeatDays: 0 }, null)");
  if (withDog) await page.evaluate('focusTimer.selectTask(1)');
  await button(page, 'Resume').click();
  await expect.poll(async () => (await overlayWindow(app))?.visible, { timeout: 8_000 }).toBe(true);
  const overlay = app.windows().find((each) => each.url().includes('overlay'))!;
  await button(overlay, 'Pause break').click();
  await overlay.getByText('Break paused:').waitFor();
  await expect.poll(() => state(page)).toBe('Break paused');

  // The longest wording: every button on one line and inside the window, with the dog above them.
  await button(overlay, 'Resume break').waitFor();
  const boxes = await overlay.evaluate(`[...document.querySelectorAll('.controls button')].map((each) => {
    const { top, right } = each.getBoundingClientRect(); return { top, right }; })`) as { top: number; right: number }[];
  expect(new Set(boxes.map(({ top }) => top)).size).toBe(1);
  expect(Math.max(...boxes.map(({ right }) => right))).toBeLessThanOrEqual((await overlay.evaluate('innerWidth') as number) - 20);
  const [dogLeft, dogBottom] = await overlay.evaluate(`(() => { const dog = document.querySelector('canvas')?.getBoundingClientRect();
    return dog ? [dog.left, dog.bottom] : [Infinity, 0]; })()`) as [number, number];
  expect(dogBottom).toBeLessThanOrEqual(boxes[0]!.top + 1);
  // Headings are measured as text, being as wide as the window; a long task name is cut short.
  const textRight = await overlay.evaluate(`Math.max(...[...document.querySelectorAll('.overlay h1, .overlay p')].map((each) => {
    const range = document.createRange(); range.selectNodeContents(each); return range.getBoundingClientRect().right; }),
    document.querySelector('.tick')?.getBoundingClientRect().right ?? 0)`);
  expect(textRight).toBeLessThan(dogLeft);
  if (process.env.SHOTS) await overlay.screenshot({ path: `${process.env.SHOTS}/overlay-${withDog}.png` });

  await button(overlay, 'Resume break').click();
  await button(overlay, 'Pause break').waitFor();
  expect(await state(page)).toBe('Break');
});

/** Records the length of every sound file played, and what is cut off early. */
const listen = (page: Page) =>
  page.evaluate(`window.heard = []; window.peaks = []; window.stopped = 0;
    const { start, stop } = AudioBufferSourceNode.prototype;
    AudioBufferSourceNode.prototype.start = function (...when) {
      heard.push(this.buffer.duration);
      peaks.push(Math.min(...[0, 1, 2, 3].map((second) => this.buffer.getChannelData(0)
        .subarray(second * this.buffer.sampleRate, (second + 1) * this.buffer.sampleRate).reduce((top, v) => Math.max(top, Math.abs(v)), 0))));
      start.apply(this, when); };
    AudioBufferSourceNode.prototype.stop = function (...when) { window.stopped++; stop.apply(this, when); };`);

test('every ending sound can be tried, lasts 4 to 5 seconds, and is heard in every one of them', async () => {
  const { page } = await open(dataFolder());
  await button(page, 'Settings').click();
  await listen(page);
  const names = ['Timer', 'Helium', 'Carbon', 'Neon', 'Oxygen', 'Platinum', 'Beeps', 'Rooster'];
  for (const [index, name] of names.entries()) {
    await page.getByLabel('Sound when a session ends').selectOption(name);
    await button(page, 'Play the session sound').click();
    await expect.poll(() => page.evaluate('heard.length')).toBe(index + 1);
  }
  for (const seconds of (await page.evaluate('heard')) as number[]) {
    expect(seconds).toBeGreaterThan(4);
    expect(seconds).toBeLessThan(5.1);
  }
  for (const peak of (await page.evaluate('peaks')) as number[]) expect(peak).toBeGreaterThan(0.05);
  expect(await page.evaluate('stopped')).toBe(names.length - 1); // each makes way for the next
});

test('the chosen sound plays when a session ends, and stops when the user moves on', async () => {
  const folder = dataFolder();
  seedSession(folder, 2_500);
  const { page } = await open(folder);
  await button(page, 'Settings').click();
  await page.getByLabel('Sound when a session ends').selectOption('Rooster');
  await page.getByLabel('Sound when a break ends').selectOption('Timer');
  await button(page, 'Save settings').click();
  await page.getByText('Settings saved.').waitFor();
  await listen(page);
  await button(page, 'Timer').click();
  await button(page, 'Resume').click();
  await expect.poll(() => page.evaluate('heard.length'), { timeout: 6_000 }).toBe(1);
  expect(await page.evaluate('stopped')).toBe(0);
  await button(page, 'Skip break').click();
  await expect.poll(() => page.evaluate('stopped')).toBe(1);
  await button(page, 'Settings').click();
  expect(await page.getByLabel('Sound when a break ends').locator('option:checked').innerText()).toBe('Timer');
});

test('with the overlay turned off nothing opens, and muting is remembered', async () => {
  const folder = dataFolder();
  seedSession(folder, 3_000);
  const first = await open(folder);
  await button(first.page, 'Settings').click();
  await first.page.getByLabel('Show a window on top').uncheck();
  // Muting while there are unsaved changes must survive saving them.
  await button(first.page, 'Mute sounds').click();
  await button(first.page, 'Save settings').click();
  await first.page.getByText('Settings saved.').waitFor();
  await first.page.evaluate(`window.notes = 0;
    OscillatorNode.prototype.start = function () { window.notes++; };`);
  await button(first.page, 'Timer').click();
  await button(first.page, 'Resume').click();
  await expect.poll(() => state(first.page), { timeout: 10_000 }).toBe('Break');
  await first.page.waitForTimeout(1_500);
  expect(await overlayWindow(first.app)).toBeNull();
  expect(await first.page.evaluate('window.notes')).toBe(0);
  await first.app.close();

  const { page } = await open(folder);
  expect(await button(page, 'Mute sounds').getAttribute('aria-pressed')).toBe('true');
});

test('upgrading the real app from 0.1.0 data keeps the paused session and the log', async () => {
  const folder = dataFolder();
  copyFileSync(join(root, 'tests/persistence/fixtures/v0.1.0.sqlite'), join(folder, 'focus-timer.db'));
  const { page } = await open(folder);
  expect([await state(page), await clock(page)]).toEqual(['Paused', '16:00']);
  await button(page, 'Log').click();
  await page.getByRole('heading', { name: /\d{4}$/ }).waitFor();
  while ((await page.getByRole('heading', { name: /\d{4}$/ }).innerText()) !== 'December 2026') {
    await button(page, 'Previous month').click();
  }
  await page.getByRole('button', { name: /^Tue, Dec 22\. Goal met: 50 min of 50 min/ }).click();
  await expect.poll(() => page.getByRole('cell', { name: 'Finished' }).count()).toBe(2);
  expect(existsSync(join(folder, 'focus-timer.db.backup-v1'))).toBe(true);
});

test('the month name opens a picker that jumps to any month or year', async () => {
  const { page } = await open(dataFolder());
  await button(page, 'Log').click();
  const title = page.getByRole('heading', { level: 2 });
  const now = await title.innerText();
  const year = Number(now.slice(-4));

  await title.getByRole('button').click();
  expect(await title.innerText()).toBe(String(year));
  await button(page, 'Previous year').click();
  await button(page, 'Previous year').click();
  await button(page, `March ${year - 2}`).click();
  expect(await title.innerText()).toBe(`March ${year - 2}`);
  await page.getByRole('button', { name: /Mar 31\. No sessions/ }).waitFor();

  // Escape goes back without moving, and the future cannot be chosen.
  await title.getByRole('button').click();
  await page.keyboard.press('Escape');
  expect(await title.innerText()).toBe(`March ${year - 2}`);
  await title.getByRole('button').click();
  await button(page, 'Next year').click();
  await button(page, 'Next year').click();
  expect(await button(page, 'Next year').isDisabled()).toBe(true);
  await button(page, now).click();
  expect(await title.innerText()).toBe(now);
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

const pageColour = (page: Page) => page.evaluate('getComputedStyle(document.documentElement).backgroundColor');
const MIDNIGHT = 'rgb(22, 31, 44)';
const RETRO = 'rgb(207, 220, 168)';

/** Gives the app a dog adopted some days ago, none of whose goals were met since. */
function seedPet(folder: string, daysAgo: number): void {
  const db = openDatabase(join(folder, 'focus-timer.db'));
  const now = new Date();
  const adoptedOn = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo)).toISOString().slice(0, 10);
  new SqliteRepository(db).adoptPet({ name: 'Mochi', adoptedOn });
  db.close();
}
const dog = (page: Page) => page.getByRole('img', { name: /^Mochi/ });
/** How much of the picture is painted, which also shows that the sprites loaded. */
const painted = (page: Page) =>
  page.evaluate(`(() => {
    const canvas = document.querySelector('canvas[role=img]');
    const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
    return data.filter((value, index) => index % 4 === 3 && value > 0).length;
  })()`);

test('a dog can be adopted, named and renamed, and stays after a restart', async () => {
  const folder = dataFolder();
  const first = await open(folder);
  await button(first.page, 'Adopt a dog').click();
  await button(first.page, 'Not now').click();
  await button(first.page, 'Adopt a dog').click();
  expect(await button(first.page, 'Adopt').isDisabled()).toBe(true);
  await first.page.getByLabel('Name').fill('Moci');
  await button(first.page, 'Adopt').click();
  await button(first.page, 'Moci').click();
  await first.page.getByLabel('Name').fill('Mochi');
  await button(first.page, 'Rename').click();
  await dog(first.page).waitFor();
  await expect.poll(() => painted(first.page)).toBeGreaterThan(200);
  await first.app.close();

  const { page } = await open(folder);
  await button(page, 'Mochi').waitFor();
  await button(page, 'Settings').click();
  await page.getByLabel('Show the dog').uncheck();
  await button(page, 'Save settings').click();
  await page.getByText('Settings saved.').waitFor();
  await button(page, 'Timer').click();
  expect(await dog(page).count()).toBe(0);
  expect(await button(page, 'Adopt a dog').count()).toBe(0);
});

test('a dog is put up for adoption only after a second yes', async () => {
  const folder = dataFolder();
  seedPet(folder, 0);
  const { page } = await open(folder);
  const giveUp = button(page, 'Put Mochi up for adoption');
  const popup = page.getByRole('dialog', { name: 'Put Mochi up for adoption?' });
  await button(page, 'Settings').click();

  await giveUp.click();
  await popup.getByText('You will not see Mochi again.').waitFor();
  // The safe answer has the focus, so pressing Enter by habit does no harm.
  expect(await page.evaluate('document.activeElement.textContent')).toBe('Keep Mochi');
  await page.keyboard.press('Enter');
  await popup.waitFor({ state: 'hidden' });
  await giveUp.click();
  await page.keyboard.press('Escape');
  await popup.waitFor({ state: 'hidden' });
  await button(page, 'Timer').click();
  await dog(page).waitFor();

  await button(page, 'Settings').click();
  await giveUp.click();
  await popup.getByRole('button', { name: 'Say goodbye' }).click();
  await popup.waitFor({ state: 'hidden' });
  await expect.poll(() => giveUp.count()).toBe(0);
  await button(page, 'Timer').click();
  expect(await dog(page).count()).toBe(0);
  await button(page, 'Adopt a dog').waitFor();
});

test('missed days show on the dog, and after three a new one can be adopted and named', async () => {
  for (const [daysAgo, look] of [[2, 'Mochi is sad'], [3, 'Mochi is sick']] as const) {
    const folder = dataFolder();
    seedPet(folder, daysAgo);
    const { app, page } = await open(folder);
    await button(page, look).waitFor();
    await app.close();
  }
  const folder = dataFolder();
  seedPet(folder, 30);
  const { page } = await open(folder);
  await page.getByRole('img', { name: 'Tombstone of Mochi' }).waitFor();
  await expect.poll(() => painted(page)).toBeGreaterThan(200);
  await button(page, 'Adopt a dog').click();
  expect(await page.getByLabel('Name').inputValue()).toBe('');
  await page.getByLabel('Name').fill('Kiko');
  await page.keyboard.press('Enter');
  await button(page, 'Kiko').waitFor();
});

test('the ball is there only during a break, can be moved, and the dog also shows in the time is up window', async () => {
  const folder = dataFolder();
  seedPet(folder, 0);
  seedSession(folder, 2_500);
  const { app, page } = await open(folder);
  const ball = button(page, 'Ball');
  const opens = app.waitForEvent('window');
  await button(page, 'Resume').click();
  await page.getByText('Focusing').waitFor();
  expect(await ball.count()).toBe(0);
  await ball.waitFor();
  const overlay = await opens;
  await dog(overlay).waitFor();
  await expect.poll(() => painted(overlay)).toBeGreaterThan(200);

  // Once it lies still: it drops in, and the dog may push it.
  let from = (await ball.boundingBox())!;
  for (let before = ''; before !== JSON.stringify(from); ) {
    before = JSON.stringify(from);
    await page.waitForTimeout(300);
    from = (await ball.boundingBox())!;
  }
  const room = (await page.locator('.room').boundingBox())!;
  await page.mouse.move(from.x + 10, from.y + 10);
  await page.mouse.down();
  await page.mouse.move(room.x + 60, room.y + 40, { steps: 5 });
  await page.waitForTimeout(400);
  const held = (await ball.boundingBox())!;
  expect(Math.abs(held.x + held.width / 2 - (room.x + 60))).toBeLessThan(6);
  expect(Math.abs(held.y + held.height / 2 - (room.y + 40))).toBeLessThan(6);
  await page.mouse.up();
  await page.waitForTimeout(900);
  expect((await ball.boundingBox())!.y).toBeGreaterThan(held.y + 40);

  await button(page, 'Skip break').click();
  await expect.poll(() => ball.count()).toBe(0);
});

const addTask = async (page: Page, name: string, minutes = ''): Promise<void> => {
  await page.getByLabel('New task', { exact: true }).fill(name);
  await page.getByLabel('Minutes for the new task').fill(minutes);
  await button(page, 'Add').click();
  await page.getByText(name, { exact: true }).waitFor();
};
const taskRow = (page: Page, name: string) => page.locator('.task', { has: page.getByText(name, { exact: true }) });

test('tasks: subtasks share the time, edits are kept, and problems are explained', async () => {
  const folder = dataFolder();
  const first = await open(folder);
  const { page } = first;
  await button(page, 'To-do').click();
  await page.getByText('No tasks yet').waitFor();
  await addTask(page, 'Essay', '60');
  await button(page, 'Edit Essay').click();
  for (const name of ['Outline', 'Write']) {
    await page.getByLabel('New subtask').fill(name);
    await button(page, 'Add subtask').click();
    await page.getByText(name, { exact: true }).waitFor();
  }
  await button(page, 'Close').click();
  expect(await taskRow(page, 'Outline').innerText()).toContain('0/30 min');

  await button(page, 'Edit Outline').click();
  await page.getByLabel('Minutes', { exact: true }).fill('70');
  await button(page, 'Save').click();
  await page.getByText('The subtasks need more than the 60 min of Essay.').waitFor();
  await page.getByLabel('Minutes', { exact: true }).fill('20');
  await button(page, 'Save').click();
  await expect.poll(() => taskRow(page, 'Write').innerText()).toContain('0/40 min');

  await addTask(page, 'Stretch', '10');
  await button(page, 'Edit Stretch').click();
  for (const day of ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']) await page.getByLabel(day).check();
  await button(page, 'Save').click();
  await expect.poll(() => taskRow(page, 'Stretch').innerText()).toContain('Every day');
  await button(page, 'Edit Stretch').click();
  await button(page, 'Move up').click();
  await button(page, 'Close').click();
  await first.app.close();

  const again = (await open(folder)).page;
  await button(again, 'To-do').click();
  await again.getByText('Stretch').waitFor();
  expect(await again.locator('.task .name').allInnerTexts()).toEqual(['Stretch', 'Essay', 'Outline', 'Write']);
  await button(again, 'Edit Essay').click();
  await button(again, 'Delete').click();
  await button(again, 'Delete for good').click();
  await expect.poll(() => again.locator('.task .name').allInnerTexts()).toEqual(['Stretch']);
});

test('the chosen task counts up toward its limit; switching keeps both times, in the log too', async () => {
  const { page } = await open(dataFolder());
  await button(page, 'To-do').click();
  await addTask(page, 'Stats', '1');
  await addTask(page, 'Reading');
  await button(page, 'Work on Stats').click();
  await button(page, 'Timer').click();
  const picker = page.getByLabel('Working on');
  const left = page.locator('.task-time');
  expect(await picker.locator('option:checked').innerText()).toBe('Stats');
  expect(await left.innerText()).toBe('0:00 / 1:00');
  await button(page, 'Start session').click();
  await expect.poll(() => left.innerText(), { timeout: 6_000 }).toBe('0:03 / 1:00');
  await picker.selectOption('Reading');
  await expect.poll(() => left.innerText(), { timeout: 6_000 }).toBe('0:02');
  await picker.selectOption('Stats');
  await expect.poll(() => left.innerText()).toMatch(/^0:0\d \/ 1:00$/);
  await picker.selectOption('No task');
  await expect.poll(() => left.count()).toBe(0);
  await button(page, 'Stop').click();
  await button(page, 'Stop session').click();
  await button(page, 'Log').click();
  await page.getByText(/^Stats \d s, Reading \d s$/).waitFor();
});

test("going over the limit stands out, and the time's-up window can tick the task off", async () => {
  const folder = dataFolder();
  seedSession(folder, 3_000);
  const db = openDatabase(join(folder, 'focus-timer.db'));
  const repository = new SqliteRepository(db);
  repository.addTask({ name: 'Stats homework', minutes: 1, repeatDays: 0 }, null);
  repository.setCurrentTask(1);
  db.prepare('INSERT INTO task_times VALUES (?, 1, 59000)').run('a'.repeat(36));
  db.close();
  const { app, page } = await open(folder);
  expect(await page.locator('.task-time').innerText()).toBe('0:59 / 1:00');
  const opens = app.waitForEvent('window');
  await button(page, 'Resume').click();
  await expect.poll(() => page.locator('.task-time').innerText(), { timeout: 6_000 }).toBe('1:02 / 1:00');
  expect(await page.locator('.task-time.over').count()).toBe(1);
  const overlay = await opens;
  await overlay.getByLabel('Stats homework').click();
  await button(page, 'To-do').click();
  await expect.poll(() => page.getByLabel('Stats homework done').isChecked()).toBe(true);
  expect(await taskRow(page, 'Stats homework').innerText()).toContain('1/1 min');
  expect(await overlay.getByLabel('Stats homework').isChecked()).toBe(true);
});

test('tasks finished on earlier days are in the Done list and can be put back', async () => {
  const folder = dataFolder();
  const db = openDatabase(join(folder, 'focus-timer.db'));
  const repository = new SqliteRepository(db);
  repository.addTask({ name: 'Old one', minutes: null, repeatDays: 0 }, null);
  repository.setTaskDone(1, '2026-01-01');
  db.close();
  const { page } = await open(folder);
  await button(page, 'To-do').click();
  expect(await page.getByText('Old one').count()).toBe(0);
  await button(page, 'Done').click();
  await button(page, 'Put back Old one').click();
  await button(page, 'Edit Old one').waitFor();
});

test('a palette shows at once, is kept only when saved, and reaches the time is up window', async () => {
  const folder = dataFolder();
  seedSession(folder, 2_000);
  const { app, page } = await open(folder);
  expect(await pageColour(page)).toBe(MIDNIGHT);

  await button(page, 'Settings').click();
  await page.getByRole('radio', { name: 'Retro' }).check();
  await expect.poll(() => pageColour(page)).toBe(RETRO);
  await button(page, 'Timer').click();
  await expect.poll(() => pageColour(page)).toBe(MIDNIGHT);

  await button(page, 'Settings').click();
  expect(await page.getByRole('radio', { name: 'Midnight' }).isChecked()).toBe(true);
  await page.getByRole('radio', { name: 'Retro' }).check();
  await button(page, 'Save settings').click();
  await page.getByText('Settings saved.').waitFor();
  await button(page, 'Timer').click();
  expect(await pageColour(page)).toBe(RETRO);

  const opens = app.waitForEvent('window');
  await button(page, 'Resume').click();
  const overlay = await opens;
  await overlay.getByRole('heading', { name: 'Session done' }).waitFor();
  expect(await pageColour(overlay)).toBe(RETRO);
});

test('up to three custom palettes can be colored, named and switched between, and survive a restart', async () => {
  const folder = dataFolder();
  const first = await open(folder);
  const settings = first.page;
  const palette = (page: Page, name: string) => page.getByRole('radio', { name, exact: true });
  const bodyFont = (page: Page) => page.evaluate('getComputedStyle(document.body).fontFamily');
  expect(await bodyFont(settings)).toContain('Jersey 15');
  await button(settings, 'Settings').click();
  // The ready-made ones cannot be changed.
  expect(await settings.getByLabel('Focus bar color').count()).toBe(0);

  // An unused one starts as a copy of the palette it is chosen from.
  await palette(settings, 'Retro').check();
  await palette(settings, 'Custom 1').check();
  await expect.poll(() => pageColour(settings)).toBe(RETRO);
  await settings.getByLabel('Focus bar color').fill('#e08030');
  await settings.getByLabel('Palette name').fill('Orange tea');
  await palette(settings, 'Orange tea').waitFor();

  await palette(settings, 'Custom 2').check();
  await settings.getByLabel('Background').fill('#101010');
  await settings.getByLabel('Palette name').fill('   ');
  await settings.getByLabel('Use a plain font').check();
  await button(settings, 'Save settings').click();
  await settings.getByText('Settings saved.').waitFor();
  // A blank name goes back to the usual one.
  expect(await settings.getByLabel('Palette name').inputValue()).toBe('Custom 2');
  await first.app.close();

  const { page } = await open(folder);
  expect(await pageColour(page)).toBe('rgb(16, 16, 16)');
  expect(await bodyFont(page)).toContain('B612');
  await button(page, 'Settings').click();
  expect(await palette(page, 'Custom 2').isChecked()).toBe(true);
  expect(await page.getByLabel('Focus bar color').inputValue()).toBe('#e08030'); // copied from the first

  await palette(page, 'Orange tea').check();
  await expect.poll(() => pageColour(page)).toBe(RETRO);
  expect(await page.getByLabel('Focus bar color').inputValue()).toBe('#e08030');

  // Reset goes back to the colors it is based on; another base replaces them.
  await button(page, 'Reset colors').click();
  expect(await page.getByLabel('Focus bar color').inputValue()).toBe('#5c7850');
  await page.getByLabel('Based on').selectOption('Blossom');
  expect(await page.getByLabel('Focus bar color').inputValue()).toBe('#c23a72');
  expect(await page.getByLabel('Palette name').inputValue()).toBe('Orange tea');
});

test('the timer page fits its window without scrolling, in both fonts', async () => {
  const folder = dataFolder();
  const db = openDatabase(join(folder, 'focus-timer.db'));
  new SqliteRepository(db).addTask({ name: 'Essay', minutes: 60, repeatDays: 0 }, null);
  db.close();
  const { page } = await open(folder);
  await page.getByLabel('Working on').selectOption('Essay');
  const overflow = () =>
    page.evaluate(`[document.documentElement.scrollHeight - innerHeight, document.documentElement.scrollWidth - innerWidth]
      .map((extra) => Math.max(0, extra))`);
  for (const plain of [false, true]) {
    if (plain) {
      await button(page, 'Settings').click();
      await page.getByLabel('Use a plain font').check();
      await button(page, 'Save settings').click();
      await page.getByText('Settings saved.').waitFor();
      await button(page, 'Timer').click();
    }
    expect(await overflow()).toEqual([0, 0]);
    await button(page, 'Start session').click();
    await button(page, 'Stop').click();
    await button(page, 'Keep session').waitFor();
    expect(await overflow()).toEqual([0, 0]);
    await button(page, 'Stop session').click();
    await button(page, 'Done').click();
  }
});

test('buttons stay where they are when pointed at', async () => {
  const { page } = await open(dataFolder());
  // One that jumps away leaves the pointer behind, then snaps back: only the event shows it.
  await page.evaluate(`window.left = [];
    document.addEventListener('pointerout', (event) => {
      if (event.target.closest('button')) left.push(event.target.closest('button').outerHTML.slice(0, 90));
    });`);
  const moved: unknown[] = [];
  for (const view of ['Timer', 'To-do', 'Log', 'Settings']) {
    await button(page, view).click();
    for (const each of await page.locator('button:enabled').all()) {
      await each.scrollIntoViewIfNeeded();
      const box = (await each.boundingBox())!;
      await page.mouse.move(0, 0);
      await page.waitForTimeout(40);
      await page.evaluate('left.length = 0');
      // Off its icon, which has edges of its own.
      await page.mouse.move(box.x + box.width / 2, box.y + 3);
      await page.waitForTimeout(80);
      moved.push(...((await page.evaluate('left')) as unknown[]));
    }
  }
  expect(moved).toEqual([]);
});

test('no page is wider than the smallest window', async () => {
  const folder = dataFolder();
  const db = openDatabase(join(folder, 'focus-timer.db'));
  const repository = new SqliteRepository(db);
  repository.addTask({ name: 'W'.repeat(60), minutes: 6000, repeatDays: 63 }, null);
  repository.addTask({ name: 'W'.repeat(60), minutes: null, repeatDays: 0 }, null);
  repository.addTask({ name: 'W'.repeat(60), minutes: 30, repeatDays: 0 }, 2);
  repository.setCurrentTask(3);
  repository.adoptPet({ name: 'W'.repeat(20), adoptedOn: '2999-01-01' });
  db.close();
  const { app, page } = await open(folder);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(344, 480));
  for (const font of ['pixel', 'plain']) {
    for (const view of ['Timer', 'To-do', 'Log', 'Settings']) {
      await button(page, view).click();
      expect([font, view, await page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth')]).toEqual([font, view, true]);
    }
    await page.getByRole('radio', { name: 'Custom 1' }).check();
    await page.getByLabel('Palette name').fill('W'.repeat(20));
    expect([font, await page.evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth')]).toEqual([font, true]);
    await page.getByLabel('Palette name').fill('Custom 1');
    await page.getByLabel('Use a plain font').check();
    await button(page, 'Save settings').click();
    await page.getByText('Settings saved.').waitFor();
  }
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
