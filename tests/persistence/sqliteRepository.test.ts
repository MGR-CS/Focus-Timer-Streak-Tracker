import { expect, test } from 'vitest';
import { DEFAULT_SETTINGS } from '../../src/core/settings/settings.js';
import type { SessionProgress, Settings } from '../../src/core/types.js';
import { SqliteRepository } from '../../src/main/persistence/sqliteRepository.js';
import { minutes, running, session } from '../core/support/builders.js';
import { openForTest, tempDatabasePath } from './support/tempDatabase.js';

const uuid = (n: number): string => String(n).padStart(36, '0');
const saved = (n: number, over: Partial<SessionProgress> = {}): SessionProgress =>
  session({ id: uuid(n), cycle: { cycleId: uuid(100), position: n }, targetMs: minutes(25), ...over });

function setup() {
  const db = openForTest(tempDatabasePath());
  return { db, repository: new SqliteRepository(db) };
}

test('a new database holds the default settings', () => {
  expect(setup().repository.loadSettings()).toEqual(DEFAULT_SETTINGS);
});

test('every setting survives saving and loading', () => {
  const { repository } = setup();
  const changed: Settings = {
    defaultSessionMinutes: 40,
    breaksEnabled: false,
    breakCount: 7,
    breakMinutes: 12,
    dailyGoalMinutes: 90,
    dayStartMinute: 270,
    countPartialAbandoned: true,
    soundVolume: 80,
    soundMuted: true,
    soundEnds: false,
    soundAlmostUp: false,
    soundTicking: true,
    soundButtons: true,
    overlayEnabled: false,
    sessionSound: 'rooster',
    breakSound: 'timer',
    palette: 'custom2',
    plainFont: true,
    petVisible: false,
    holiday: true,
    customPalettes: {
      custom1: null,
      custom2: { name: "Mark's night", base: 'retro', page: 0, panel: 0x123456, text: 0xffffff, focus: 0xe08030, rest: -1 },
      custom3: { name: 'Custom 3', base: 'contrast', page: -1, panel: -1, text: -1, focus: -1, rest: 1 },
    },
  };
  repository.saveSettings(changed, '2026-12-24');
  expect(repository.loadSettings()).toEqual(changed);
  repository.saveSettings(DEFAULT_SETTINGS, '2026-12-24');
  expect(repository.loadSettings()).toEqual(DEFAULT_SETTINGS);
});

test('an active session comes back exactly as it was saved', () => {
  const { repository } = setup();
  const progress = saved(1, { elapsedMs: 0 });
  repository.createSession({ ...running(), session: progress }, 60);
  expect(repository.loadActiveSession()).toEqual({ status: 'RUNNING', session: progress });
  expect(repository.loadLastSession()).toBeNull();

  const later = { ...progress, elapsedMs: 7_000, lastHeartbeatAt: '2026-12-24T01:00:07.000Z' };
  repository.saveSession({ status: 'PAUSED', session: later, reason: 'USER' });
  expect(repository.loadActiveSession()).toEqual({ status: 'PAUSED', session: later });
});

test('a session that cannot be created leaves no goal row behind', () => {
  const { db, repository } = setup();
  repository.createSession({ ...running(), session: saved(1) }, 60);
  expect(() =>
    repository.createSession({ ...running(), session: saved(2, { logicalDate: '2026-12-30' }) }, 60),
  ).toThrow();
  expect(db.prepare('SELECT logical_date FROM daily_goals').pluck().all()).toEqual(['2026-12-24']);
});

test('saving a session that does not exist is an error, not a silent no-op', () => {
  expect(() => setup().repository.saveSession({ ...running(), session: saved(1) })).toThrow('No saved session');
});

test('the last session is the last one created, even if the system clock went backwards', () => {
  const { repository } = setup();
  for (const [n, startedAt] of [
    [1, '2026-12-24T09:00:00.000Z'],
    [2, '2026-12-24T03:00:00.000Z'],
  ] as const) {
    const progress = saved(n, { startedAt });
    repository.createSession({ ...running(), session: progress }, 60);
    repository.saveSession({ status: 'ABANDONED', session: progress, creditedMs: 0 });
  }
  expect(repository.loadLastSession()).toMatchObject({ status: 'ABANDONED', cycle: { position: 2 } });
});

test('a goal snapshot is never overwritten by later activity on that day', () => {
  const { repository } = setup();
  repository.ensureDay('2026-12-24', 45);
  repository.ensureDay('2026-12-24', 90);
  repository.createSession({ ...running(), session: saved(1) }, 90);
  expect(repository.loadDays()).toMatchObject([{ goalMinutes: 45 }]);
});

test('a new goal reaches today and later days only', () => {
  const { repository } = setup();
  for (const date of ['2026-12-23', '2026-12-24', '2026-12-25']) repository.ensureDay(date, 60);
  repository.saveSettings({ ...DEFAULT_SETTINGS, dailyGoalMinutes: 90 }, '2026-12-24');
  expect(repository.loadDays().map((d) => [d.logicalDate, d.goalMinutes])).toEqual([
    ['2026-12-23', 60],
    ['2026-12-24', 90],
    ['2026-12-25', 90],
  ]);
});

test('saving other settings leaves every goal snapshot alone', () => {
  const { repository } = setup();
  repository.ensureDay('2026-12-24', 45);
  repository.saveSettings({ ...DEFAULT_SETTINGS, breakMinutes: 10 }, '2026-12-24');
  expect(repository.loadDays()).toMatchObject([{ goalMinutes: 45 }]);
});

test('the daily log lists each session of a day in order', () => {
  const { repository } = setup();
  const first = saved(1, { elapsedMs: 0 });
  repository.createSession({ ...running(), session: first }, 60);
  const finished = { ...first, elapsedMs: minutes(25) };
  repository.saveSession({ status: 'COMPLETED', session: finished, completedAt: '2026-12-24T01:25:00.000Z' });
  repository.createSession({ ...running(), session: saved(2) }, 60);

  expect(repository.loadSessions('2026-12-24')).toEqual([
    {
      id: uuid(1),
      status: 'COMPLETED',
      cyclePosition: 1,
      startedAt: first.startedAt,
      completedAt: '2026-12-24T01:25:00.000Z',
      targetMs: minutes(25),
      elapsedMs: minutes(25),
      creditedMs: minutes(25),
      tasks: [],
    },
    expect.objectContaining({ id: uuid(2), status: 'RUNNING', completedAt: null, creditedMs: 0 }),
  ]);
  expect(repository.loadSessions('2026-12-25')).toEqual([]);
});

test('the pet last adopted is the one that counts', () => {
  const { repository } = setup();
  expect(repository.loadPet()).toBeNull();
  repository.adoptPet({ name: 'Mochi', adoptedOn: '2026-12-01' });
  repository.adoptPet({ name: "O'Malley", adoptedOn: '2026-12-01' });
  expect(repository.loadPet()).toEqual({ name: "O'Malley", adoptedOn: '2026-12-01' });
  repository.renamePet('Max');
  expect(repository.loadPet()).toEqual({ name: 'Max', adoptedOn: '2026-12-01' });
});

test('days off run from the day the holiday, or hiding the pet, starts to the day it ends', () => {
  const { repository } = setup();
  const save = (over: Partial<Settings>, today: string) => repository.saveSettings({ ...DEFAULT_SETTINGS, ...over }, today);
  expect(repository.loadDaysOff()).toEqual([]);
  save({ holiday: true }, '2026-12-05');
  save({ holiday: true, breakCount: 2 }, '2026-12-06');
  expect(repository.loadDaysOff()).toEqual([{ from: '2026-12-05', to: null }]);
  save({ holiday: true, petVisible: false }, '2026-12-07');
  save({ holiday: false, petVisible: false }, '2026-12-08');
  save({}, '2026-12-09');
  save({ petVisible: false }, '2026-12-09');
  expect(repository.loadDaysOff()).toEqual([
    { from: '2026-12-05', to: '2026-12-09' },
    { from: '2026-12-09', to: null },
  ]);
  // The clock may have been set back in between.
  save({}, '2026-12-02');
  expect(repository.loadDaysOff().at(-1)).toEqual({ from: '2026-12-09', to: '2026-12-09' });
});

test('the log names the tasks of each session, even after they are renamed or deleted', () => {
  const { repository } = setup();
  repository.addTask({ name: 'Essay', minutes: 60, repeatDays: 0 }, null);
  repository.addTask({ name: 'Outlin', minutes: null, repeatDays: 0 }, 1);
  const progress = saved(1, { elapsedMs: 0 });
  repository.createSession({ ...running(), session: progress }, 60);
  const later = { ...progress, elapsedMs: minutes(15) };
  repository.saveSession({ status: 'PAUSED', session: later, reason: 'USER' }, new Map([[1, minutes(5)], [2, minutes(10)]]));
  repository.editTask(2, { name: 'Outline', minutes: null, repeatDays: 0 });
  repository.deleteTask(1);
  expect(repository.loadTasks(progress.logicalDate)).toEqual([]);
  expect(repository.loadSessions(progress.logicalDate)[0]!.tasks).toEqual([
    { name: 'Essay', ms: minutes(5) },
    { name: 'Essay: Outline', ms: minutes(10) },
  ]);
});

test('time on tasks is fixed once the session has ended', () => {
  const { repository, db } = setup();
  repository.addTask({ name: 'Essay', minutes: 60, repeatDays: 0 }, null);
  const progress = saved(1, { elapsedMs: 0 });
  repository.createSession({ ...running(), session: progress }, 60);
  const ended = { status: 'ABANDONED', session: { ...progress, elapsedMs: 5_000 }, creditedMs: 0 } as const;
  repository.saveSession(ended, new Map([[1, 5_000]]));
  for (const sql of ['UPDATE task_times SET ms = 9000', 'DELETE FROM task_times']) {
    expect(() => db.exec(sql)).toThrow('time in finished sessions is immutable');
  }
});

test('finished tasks of earlier days are listed newest first, and can be put back', () => {
  const { repository } = setup();
  for (const name of ['A', 'B', 'C', 'Daily']) {
    repository.addTask({ name, minutes: null, repeatDays: name === 'Daily' ? 127 : 0 }, null);
  }
  repository.setTaskDone(1, '2026-12-20');
  repository.setTaskDone(2, '2026-12-22');
  repository.setTaskDone(3, '2026-12-24');
  repository.setTaskDone(4, '2026-12-20');
  const names = () => repository.loadDoneTasks('2026-12-24').map((task) => task.name);
  expect(names()).toEqual(['B', 'A']);
  repository.setTaskDone(1, null);
  expect(names()).toEqual(['B']);
  expect(repository.loadTasks('2026-12-24').map((task) => task.name)).toEqual(['A', 'C', 'Daily']);
});
