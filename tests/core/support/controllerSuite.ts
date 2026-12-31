import { describe, expect, test } from 'vitest';
import { TimerController } from '../../../src/core/timer/controller.js';
import type { AppSnapshot, CommandResult, Settings } from '../../../src/core/types.js';
import { minutes, settings } from './builders.js';
import { FakeClock } from './fakeClock.js';
import type { TestRepository } from './testRepository.js';

/** Everything the controller must do, whichever repository it saves to. */
export function describeController(createRepository: (settings: Partial<Settings>) => TestRepository): void {
  /** The whole core, driven the way the app will drive it: one tick a second. */
  function setup(over: Partial<Settings> = {}, localTime = '2026-12-24T09:00:00') {
    const clock = new FakeClock(localTime);
    const repository = createRepository(over);
    let ids = 0;
    const open = (): TimerController =>
      new TimerController({ clock, repository, newId: () => String(++ids).padStart(36, '0') });
    const app = {
      clock,
      repository,
      controller: open(),
      /** Time passes with the app awake. */
      run(ms: number): void {
        for (let left = ms; left > 0; left -= 1_000) {
          clock.advance(Math.min(left, 1_000));
          app.controller.tick();
        }
      },
      /** The process dies without warning and the app is opened again later. */
      crashAndReopen(offMs: number): void {
        clock.reboot(offMs);
        repository.reopen();
        app.controller = open();
      },
      get snapshot(): AppSnapshot {
        return app.controller.snapshot();
      },
      get status(): string {
        return app.snapshot.timer.status;
      },
      get elapsed(): number {
        const { timer } = app.snapshot;
        if (timer.status === 'IDLE') throw new Error('no session');
        return timer.session.elapsedMs;
      },
    };
    return app;
  }

  function ok(result: CommandResult): AppSnapshot {
    if (!result.ok) throw new Error(result.message);
    return result.snapshot;
  }

  describe('PRD section 5: pausing', () => {
    test('a 50-minute timer paused at 22:00 left for 3 hours still has 22:00 left', () => {
      const app = setup();
      ok(app.controller.start(50));
      app.run(minutes(28));
      ok(app.controller.pause());
      app.run(minutes(180));
      expect(app.elapsed).toBe(minutes(28));
      ok(app.controller.resume());
      app.run(minutes(22) - 1_000);
      expect(app.status).toBe('RUNNING');
      app.run(1_000);
      expect(app.status).toBe('COMPLETED');
    });
  });

  describe('PRD section 5: sleep, crash and power loss', () => {
    test('waking after sleep pauses at the last tick and adds none of the time asleep', () => {
      const app = setup();
      ok(app.controller.start(50));
      app.run(minutes(10));
      app.clock.advance(minutes(120));
      app.controller.tick();
      expect(app.snapshot.timer).toMatchObject({ status: 'PAUSED', reason: 'GAP' });
      expect(app.elapsed).toBe(minutes(10));
      expect(app.repository.row).toMatchObject({ status: 'PAUSED', session: { elapsedMs: minutes(10) } });
    });

    test('a sleep signal pauses at once, and the tick after waking changes nothing', () => {
      const app = setup();
      ok(app.controller.start(50));
      app.run(minutes(10));
      app.controller.pauseIfRunning('SUSPEND');
      app.clock.advance(minutes(120));
      app.controller.tick();
      expect(app.snapshot.timer).toMatchObject({ status: 'PAUSED', reason: 'SUSPEND' });
      expect(app.elapsed).toBe(minutes(10));
    });

    test('a sleep signal with nothing running is harmless', () => {
      const app = setup();
      app.controller.pauseIfRunning('SUSPEND');
      expect(app.status).toBe('IDLE');
    });

    test.each([1, 4, 5, 9, 59, 61, 599])('a crash %i s in loses at most 10 s and never gains', (seconds) => {
      const app = setup();
      ok(app.controller.start(50));
      app.run(seconds * 1_000);
      app.crashAndReopen(minutes(300));
      expect(app.snapshot.timer).toMatchObject({ status: 'PAUSED', reason: 'CRASH_RECOVERY' });
      expect(app.elapsed).toBeLessThanOrEqual(seconds * 1_000);
      expect(app.elapsed).toBeGreaterThanOrEqual(seconds * 1_000 - 10_000);
      expect(app.repository.row.status).toBe('PAUSED');
    });

    test('a recovered session can be resumed and finished', () => {
      const app = setup();
      ok(app.controller.start(25));
      app.run(minutes(10));
      app.crashAndReopen(minutes(60));
      ok(app.controller.resume());
      app.run(minutes(15));
      expect(app.status).toBe('COMPLETED');
      expect(app.snapshot.today.creditedMs).toBe(minutes(25));
    });

    test('a normal quit loses nothing', () => {
      const app = setup();
      ok(app.controller.start(25));
      app.run(8_000);
      app.clock.advance(300);
      app.controller.pauseIfRunning('APP_QUIT');
      app.crashAndReopen(minutes(60));
      expect(app.elapsed).toBe(8_300);
    });
  });

  describe('PRD section 5: days and streaks', () => {
    test('goal met at 23:50, checked at 00:01: the streak is intact', () => {
      const app = setup({}, '2026-12-24T22:50:00');
      app.repository.addDay('2026-12-23', 60);
      ok(app.controller.start(60));
      app.run(minutes(60));
      expect(app.snapshot.streak).toMatchObject({ currentStreak: 2, todayQualified: true });
      ok(app.controller.acknowledge());
      app.run(minutes(11));
      expect(app.snapshot.today).toMatchObject({ logicalDate: '2026-12-25', creditedMs: 0 });
      expect(app.snapshot.streak).toMatchObject({ currentStreak: 2, todayQualified: false });
    });

    test('a session from 23:45 to 00:15 counts entirely toward the day it started', () => {
      const app = setup({ dailyGoalMinutes: 30 }, '2026-12-24T23:45:00');
      app.repository.addDay('2026-12-23', 60);
      ok(app.controller.start(30));
      app.run(minutes(20));
      expect(app.snapshot.streak).toEqual({
        currentStreak: 0,
        todayQualified: false,
        pending: { logicalDate: '2026-12-24', streakIfCompleted: 2 },
      });
      app.run(minutes(10));
      expect(app.snapshot.streak).toEqual({ currentStreak: 2, todayQualified: false, pending: null });
      expect(app.snapshot.today).toMatchObject({ logicalDate: '2026-12-25', creditedMs: 0 });
      expect(app.repository.row).toMatchObject({ creditedMs: minutes(30), session: { logicalDate: '2026-12-24' } });
    });

    test('a day starting at 04:30 counts a 01:00 session toward the day before', () => {
      const app = setup({ dayStartMinute: 270 }, '2026-12-25T01:00:00');
      ok(app.controller.start(25));
      app.run(minutes(25));
      expect(app.snapshot.today).toMatchObject({ logicalDate: '2026-12-24', creditedMs: minutes(25) });
      app.run(minutes(185));
      expect(app.snapshot.today.logicalDate).toBe('2026-12-25');
    });

    test.each([30, 120])('changing the goal to %i mid-week leaves earlier days alone', (goal) => {
      const app = setup();
      app.repository.addDay('2026-12-22', 60);
      app.repository.addDay('2026-12-23', 60);
      ok(app.controller.start(60));
      app.run(minutes(60));
      ok(app.controller.saveSettings(settings({ dailyGoalMinutes: goal })));
      expect(app.repository.goals.get('2026-12-22')).toBe(60);
      expect(app.repository.goals.get('2026-12-23')).toBe(60);
      expect(app.snapshot.today.goalMinutes).toBe(goal);
      // Raising the goal un-qualifies today, but the streak through yesterday stands.
      expect(app.snapshot.streak.currentStreak).toBe(goal === 30 ? 3 : 2);
    });

    test('a new goal carries on to the next day', () => {
      const app = setup({}, '2026-12-24T23:59:00');
      ok(app.controller.saveSettings(settings({ dailyGoalMinutes: 90 })));
      app.run(minutes(2));
      expect(app.snapshot.today).toMatchObject({ logicalDate: '2026-12-25', goalMinutes: 90 });
    });

    test('changing the day start re-evaluates today at once', () => {
      const app = setup({}, '2026-12-25T02:00:00');
      expect(app.snapshot.today.logicalDate).toBe('2026-12-25');
      ok(app.controller.saveSettings(settings({ dayStartMinute: 240 })));
      expect(app.snapshot.today.logicalDate).toBe('2026-12-24');
    });

    test('a system clock change mid-session does not affect elapsed time or the credited day', () => {
      const app = setup();
      ok(app.controller.start(25));
      app.run(minutes(5));
      app.clock.setWall('2026-12-27T04:00:00');
      app.run(minutes(5));
      app.clock.setWall('2026-12-24T08:00:00');
      app.run(minutes(5));
      expect(app.elapsed).toBe(minutes(15));
      expect(app.snapshot.timer).toMatchObject({ status: 'RUNNING', session: { logicalDate: '2026-12-24' } });
    });
  });

  describe('checkpoints', () => {
    test('running time is saved every 5 seconds', () => {
      const app = setup();
      ok(app.controller.start(25));
      app.run(4_000);
      expect(app.repository.row.session.elapsedMs).toBe(0);
      app.run(1_000);
      expect(app.repository.row.session.elapsedMs).toBe(5_000);
      app.run(55_000);
      expect(app.repository.saves).toBe(12);
    });

    test('nothing is written while paused', () => {
      const app = setup();
      ok(app.controller.start(25));
      ok(app.controller.pause());
      const { saves } = app.repository;
      app.run(minutes(5));
      expect(app.repository.saves).toBe(saves);
    });
  });

  describe('stopping a session', () => {
    test.each([
      [false, 0],
      [true, minutes(10)],
    ])('with count_partial_abandoned = %s it credits %i ms', (countPartialAbandoned, credited) => {
      const app = setup({ countPartialAbandoned });
      ok(app.controller.start(25));
      app.run(minutes(10));
      ok(app.controller.abandon());
      expect(app.status).toBe('ABANDONED');
      expect(app.repository.row).toMatchObject({ status: 'ABANDONED', creditedMs: credited });
      expect(app.snapshot.today.creditedMs).toBe(credited);
    });

    test('changing that setting later does not rewrite the day', () => {
      const app = setup();
      ok(app.controller.start(25));
      app.run(minutes(10));
      ok(app.controller.abandon());
      ok(app.controller.saveSettings(settings({ countPartialAbandoned: true })));
      expect(app.snapshot.today.creditedMs).toBe(0);
    });
  });

  describe('breaks and cycles', () => {
    test('the default cycle is 4 sessions with 3 five-minute breaks', () => {
      const app = setup();
      const breaks: (number | null)[] = [];
      for (let position = 1; position <= 4; position++) {
        ok(app.controller.start(25));
        expect(app.snapshot.cycle).toEqual({ position, total: 4 });
        app.run(minutes(25));
        breaks.push(app.snapshot.breakRemainingMs);
        app.run(minutes(5));
        expect(app.snapshot.breakRemainingMs).toBeNull();
      }
      expect(breaks).toEqual([minutes(5), minutes(5), minutes(5), null]);
      expect(app.snapshot.today.creditedMs).toBe(minutes(100));
      ok(app.controller.start(25));
      expect(app.snapshot.cycle.position).toBe(1);
    });

    test('a break counts down but the next session waits to be started', () => {
      const app = setup();
      ok(app.controller.start(25));
      app.run(minutes(25));
      app.run(minutes(2));
      expect(app.snapshot.breakRemainingMs).toBe(minutes(3));
      app.run(minutes(30));
      expect(app.status).toBe('COMPLETED');
      expect(app.snapshot.today.creditedMs).toBe(minutes(25));
    });

    test('sleeping through a break simply ends it', () => {
      const app = setup();
      ok(app.controller.start(25));
      app.run(minutes(25));
      app.clock.advance(minutes(60));
      expect(app.snapshot.breakRemainingMs).toBe(0);
      app.controller.tick();
      expect(app.snapshot.breakRemainingMs).toBeNull();
    });

    test('a break can be skipped, or cut short by starting the next session', () => {
      const app = setup();
      ok(app.controller.start(25));
      app.run(minutes(25));
      expect(ok(app.controller.skipBreak()).breakRemainingMs).toBeNull();
      expect(app.controller.skipBreak().ok).toBe(false);
      ok(app.controller.start(25));
      app.run(minutes(25));
      expect(ok(app.controller.start(25))).toMatchObject({
        timer: { status: 'RUNNING' },
        breakRemainingMs: null,
        cycle: { position: 3 },
      });
    });

    test('dismissing the finished session ends its break', () => {
      const app = setup();
      ok(app.controller.start(25));
      app.run(minutes(25));
      expect(ok(app.controller.acknowledge())).toMatchObject({ timer: { status: 'IDLE' }, breakRemainingMs: null });
    });

    test('with breaks off every session stands alone', () => {
      const app = setup({ breaksEnabled: false });
      ok(app.controller.start(25));
      app.run(minutes(25));
      expect(app.snapshot).toMatchObject({ breakRemainingMs: null, cycle: { position: 1, total: 1 } });
      expect(ok(app.controller.start(25)).cycle).toEqual({ position: 1, total: 1 });
    });

    test('the place in the cycle survives a restart', () => {
      const app = setup();
      ok(app.controller.start(25));
      app.run(minutes(25));
      app.crashAndReopen(minutes(3));
      expect(app.snapshot).toMatchObject({ timer: { status: 'IDLE' }, cycle: { position: 2, total: 4 } });
      expect(ok(app.controller.start(25)).cycle.position).toBe(2);
    });

    test('new break settings apply from the next break', () => {
      const app = setup();
      ok(app.controller.start(25));
      ok(app.controller.saveSettings(settings({ breakMinutes: 10, breakCount: 1 })));
      app.run(minutes(25));
      expect(app.snapshot).toMatchObject({ breakRemainingMs: minutes(10), cycle: { position: 1, total: 2 } });
    });

    test('the total never shows less than the current position', () => {
      const app = setup();
      ok(app.controller.start(25));
      app.run(minutes(25));
      ok(app.controller.start(25));
      ok(app.controller.saveSettings(settings({ breaksEnabled: false })));
      expect(app.snapshot.cycle).toEqual({ position: 2, total: 2 });
    });
  });

  describe('refused commands explain themselves and change nothing', () => {
    test('starting twice', () => {
      const app = setup();
      ok(app.controller.start(25));
      app.run(5_000);
      expect(app.controller.start(25)).toEqual({ ok: false, message: 'Cannot start while the timer is running.' });
      expect(app.elapsed).toBe(5_000);
      expect(app.repository.rows).toHaveLength(1);
    });

    test('pause, resume, stop and dismiss with no session', () => {
      const { controller } = setup();
      for (const result of [controller.pause(), controller.resume(), controller.abandon(), controller.acknowledge()]) {
        expect(result.ok).toBe(false);
      }
    });

    test.each([0, -5, 601, 2.5])('a session length of %s minutes', (length) => {
      const app = setup();
      expect(app.controller.start(length).ok).toBe(false);
      expect(app.status).toBe('IDLE');
    });

    test('invalid settings', () => {
      const app = setup();
      expect(app.controller.saveSettings(settings({ breakCount: 0 }))).toEqual({
        ok: false,
        message: 'Invalid value for: breakCount.',
      });
      expect(app.repository.settings.breakCount).toBe(3);
    });
  });

  describe('when the disk refuses to save', () => {
    test('a failed checkpoint keeps the timer going, is reported, and is retried', () => {
      const app = setup();
      ok(app.controller.start(25));
      app.repository.failing = true;
      app.run(20_000);
      expect(app.snapshot).toMatchObject({ timer: { status: 'RUNNING' }, saveError: app.repository.failureMessage });
      expect(app.elapsed).toBe(20_000);
      app.repository.failing = false;
      app.run(1_000);
      expect(app.snapshot.saveError).toBeNull();
      expect(app.repository.row.session.elapsedMs).toBe(21_000);
    });

    test('a session that finishes during the fault is credited once saving works', () => {
      const app = setup();
      ok(app.controller.start(25));
      app.run(minutes(24));
      app.repository.failing = true;
      app.run(minutes(1));
      expect(app.snapshot).toMatchObject({ timer: { status: 'COMPLETED' }, saveError: app.repository.failureMessage });
      expect(app.controller.acknowledge().ok).toBe(false);
      expect(app.controller.start(25).ok).toBe(false);
      expect(app.status).toBe('COMPLETED');
      app.repository.failing = false;
      app.run(1_000);
      expect(app.repository.row).toMatchObject({ status: 'COMPLETED', creditedMs: minutes(25) });
      expect(app.snapshot.today.creditedMs).toBe(minutes(25));
      expect(ok(app.controller.start(25)).cycle.position).toBe(2);
    });

    test('Pause still pauses, and is saved later', () => {
      const app = setup();
      ok(app.controller.start(25));
      app.run(7_000);
      app.repository.failing = true;
      expect(ok(app.controller.pause())).toMatchObject({ timer: { status: 'PAUSED' }, saveError: app.repository.failureMessage });
      app.repository.failing = false;
      app.run(1_000);
      expect(app.repository.row).toMatchObject({ status: 'PAUSED', session: { elapsedMs: 7_000 } });
    });

    test('Start and Resume do not begin unless they are saved', () => {
      const app = setup();
      app.repository.failing = true;
      expect(app.controller.start(25)).toEqual({ ok: false, message: `Could not save: ${app.repository.failureMessage}` });
      expect(app.status).toBe('IDLE');
      app.repository.failing = false;
      ok(app.controller.start(25));
      ok(app.controller.pause());
      app.repository.failing = true;
      expect(app.controller.resume().ok).toBe(false);
      expect(app.status).toBe('PAUSED');
    });

    test('a refused Start leaves no warning behind, since nothing is waiting to be saved', () => {
      const app = setup();
      app.repository.failing = true;
      app.controller.start(25);
      app.run(1_000);
      expect(app.snapshot.saveError).toBeNull();
    });

    test('settings that cannot be saved are not applied', () => {
      const app = setup();
      app.repository.failing = true;
      expect(app.controller.saveSettings(settings({ breakCount: 5 })).ok).toBe(false);
      expect(app.snapshot.cycle.total).toBe(4);
    });

    test('a new day that begins during the fault gets its goal once saving works', () => {
      const app = setup({}, '2026-12-24T23:59:00');
      app.repository.failing = true;
      app.run(minutes(2));
      expect(app.snapshot).toMatchObject({ today: { logicalDate: '2026-12-25' }, saveError: app.repository.failureMessage });
      app.repository.failing = false;
      app.run(1_000);
      expect(app.repository.goals.get('2026-12-25')).toBe(60);
      expect(app.snapshot.saveError).toBeNull();
    });
  });

  describe('the pet', () => {
    test('there is none until one is adopted, and its name is kept', () => {
      const app = setup();
      expect(app.snapshot.pet).toBeNull();
      expect(ok(app.controller.adoptPet('  Mochi ')).pet).toEqual({
        name: 'Mochi',
        adoptedOn: '2026-12-24',
        health: 'happy',
        missedDays: 0,
        diedOn: null,
      });
      app.crashAndReopen(1_000);
      expect(app.snapshot.pet?.name).toBe('Mochi');
    });

    test.each(['', '   ', 'x'.repeat(21)])('cannot be called %o', (name) => {
      const app = setup();
      expect(app.controller.adoptPet(name)).toEqual({ ok: false, message: 'A name has 1 to 20 characters.' });
      ok(app.controller.adoptPet('Mochi'));
      expect(app.controller.renamePet(name).ok).toBe(false);
      expect(app.snapshot.pet?.name).toBe('Mochi');
    });

    test('grows sad, then sick, and is cured by a met goal the moment it is met', () => {
      const app = setup({ dailyGoalMinutes: 25 });
      ok(app.controller.adoptPet('Mochi'));
      const health = (date: string) => {
        app.clock.setWall(`${date}T09:00:00`);
        app.run(1_000);
        return app.snapshot.pet?.health;
      };
      expect(['2026-12-25', '2026-12-26', '2026-12-27'].map(health)).toEqual(['happy', 'sad', 'sick']);
      ok(app.controller.start(25));
      app.run(minutes(24));
      expect(app.snapshot.pet?.health).toBe('sick');
      app.run(minutes(1));
      expect(app.snapshot.pet?.health).toBe('happy');
    });

    test('there is one at a time: another can be adopted, and must be named, only after it died', () => {
      const app = setup();
      expect(app.controller.renamePet('Max').ok).toBe(false);
      ok(app.controller.adoptPet('Mochi'));
      expect(app.controller.adoptPet('Max').ok).toBe(false);
      expect(ok(app.controller.renamePet('Max')).pet?.name).toBe('Max');
      app.clock.setWall('2026-12-28T09:00:00');
      app.run(1_000);
      expect(app.snapshot.pet).toMatchObject({ health: 'dead', diedOn: '2026-12-27' });
      expect(app.controller.renamePet('Zed').ok).toBe(false);
      expect(ok(app.controller.adoptPet('Kiko')).pet).toMatchObject({ name: 'Kiko', adoptedOn: '2026-12-28', health: 'happy' });
    });

    test.each([{ holiday: true }, { petVisible: false }])('%o protects it but not the streak', (over) => {
      const app = setup({ dailyGoalMinutes: 25 });
      app.repository.addDay('2026-12-23', 60);
      ok(app.controller.adoptPet('Mochi'));
      ok(app.controller.saveSettings(settings(over)));
      expect(app.snapshot.streak.currentStreak).toBe(1);
      app.clock.setWall('2027-01-24T09:00:00');
      app.run(1_000);
      expect(app.snapshot).toMatchObject({ pet: { health: 'happy' }, streak: { currentStreak: 0 } });
      ok(app.controller.saveSettings(settings()));
      app.clock.setWall('2027-01-26T09:00:00');
      app.run(1_000);
      expect(app.snapshot.pet?.health).toBe('sad');
    });

    test('is not adopted or renamed unless it is saved', () => {
      const app = setup();
      app.repository.failing = true;
      expect(app.controller.adoptPet('Mochi').ok).toBe(false);
      expect(app.snapshot.pet).toBeNull();
      app.repository.failing = false;
      ok(app.controller.adoptPet('Mochi'));
      app.repository.failing = true;
      expect(app.controller.renamePet('Max').ok).toBe(false);
      expect(app.snapshot.pet?.name).toBe('Mochi');
    });
  });
}
