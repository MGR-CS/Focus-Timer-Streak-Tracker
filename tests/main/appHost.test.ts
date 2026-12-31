import { beforeEach, expect, test } from 'vitest';
import { TimerController } from '../../src/core/timer/controller.js';
import type { AppSnapshot } from '../../src/core/types.js';
import { AppHost } from '../../src/main/appHost.js';
import { settings } from '../core/support/builders.js';
import { FakeClock } from '../core/support/fakeClock.js';
import { FakeRepository } from '../core/support/fakeRepository.js';

let clock: FakeClock;
let repository: FakeRepository;
let published: AppSnapshot[];
let host: AppHost;

beforeEach(() => {
  clock = new FakeClock('2026-12-24T09:00:00');
  repository = new FakeRepository();
  published = [];
  let ids = 0;
  const controller = new TimerController({ clock, repository, newId: () => `id-${++ids}` });
  host = new AppHost(controller, { loadDays: () => repository.loadDays(), loadSessions: () => [], loadDoneTasks: () => [] }, (snapshot) =>
    published.push(snapshot),
  );
});

const pass = (ms: number): void => {
  clock.advance(ms);
  host.tick();
};

test('a command changes the timer and publishes the result once', () => {
  expect(host.api.start(25)).toMatchObject({ ok: true, snapshot: { timer: { status: 'RUNNING' } } });
  expect(published.map((s) => s.timer.status)).toEqual(['RUNNING']);
});

test('ticks publish only when a displayed second changes', () => {
  host.api.start(25);
  published.length = 0;
  for (let i = 0; i < 8; i++) pass(250);
  expect(published).toHaveLength(2);
});

test('nothing is published while nothing changes', () => {
  host.tick();
  published.length = 0;
  for (let i = 0; i < 100; i++) pass(250);
  expect(published).toEqual([]);
});

test('a break is published once a second and when it ends', () => {
  host.api.start(1);
  for (let i = 0; i < 60; i++) pass(1_000);
  published.length = 0;
  for (let i = 0; i < 300; i++) pass(1_000);
  expect(published).toHaveLength(300);
  expect(published.at(-1)?.breakRemainingMs).toBeNull();
});

test('a new day is published even when idle', () => {
  host.tick();
  published.length = 0;
  clock.setWall('2026-12-25T00:00:01');
  host.tick();
  expect(published.map((s) => s.today.logicalDate)).toEqual(['2026-12-25']);
});

test('sleep pauses a running session and publishes it', () => {
  host.api.start(25);
  pass(2_000);
  host.pauseIfRunning('SUSPEND');
  expect(published.at(-1)?.timer).toMatchObject({ status: 'PAUSED', reason: 'SUSPEND' });
});

test('saved settings are returned by getSettings', () => {
  const changed = settings({ breakMinutes: 10 });
  expect(host.api.saveSettings(changed).ok).toBe(true);
  expect(host.api.getSettings()).toEqual(changed);
});
