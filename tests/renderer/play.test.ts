import { expect, test } from 'vitest';
import { drop, type Play, startPlay, step, throwBall } from '../../src/renderer/src/play.js';

const WIDTH = 110;
const DOG = 34;
const run = (play: Play, ms: number, pace = 1): Play => {
  for (let t = 0; t < ms; t += 50) play = step(play, 50, WIDTH, DOG, pace);
  return play;
};
const reach = ({ dog, ball }: Play) => Math.abs(ball.x - dog.x);

test('the dog runs to the ball and chews it', () => {
  const start = startPlay(20, WIDTH);
  expect(reach(start)).toBeGreaterThan(DOG);
  expect(run(start, 1_000).dog.doing).toBe('run');
  const there = run(start, 5_000);
  expect(there.dog.doing).toBe('chew');
  expect(reach(there)).toBeCloseTo(DOG / 2);
  expect(Math.sign(there.ball.x - there.dog.x)).toBe(there.dog.facing);
});

test('a sad dog goes more slowly', () => {
  const start = startPlay(20, WIDTH);
  expect(run(start, 1_000, 0.5).dog.x).toBeLessThan(run(start, 1_000).dog.x);
});

test('after a while it tosses the ball and runs after it again', () => {
  let play = run(startPlay(20, WIDTH), 5_000);
  const seen = new Set<string>();
  for (let i = 0; i < 400; i++) seen.add((play = step(play, 50, WIDTH, DOG, 1)).dog.doing);
  expect(seen).toEqual(new Set(['chew', 'run', 'wait']));
});

test('while the ball is held the dog waits below it and never takes it', () => {
  let play = run(startPlay(20, WIDTH), 5_000);
  play = { ...play, ball: { ...play.ball, x: 15, y: 25, held: true } };
  const later = run(play, 10_000);
  expect(later.dog.doing).toBe('wait');
  expect([later.ball.x, later.ball.y]).toEqual([15, 25]);
  expect(run(drop(later, 0), 5_000).dog.doing).toBe('chew');
});

test.each([-500, -60, 0, 60, 500])('a ball thrown at %i stays in the room, lands, and is reached', (speed) => {
  let play = throwBall(startPlay(55, WIDTH), speed, 60);
  for (let i = 0; i < 120; i++) {
    play = step(play, 50, WIDTH, DOG, 1);
    expect(play.ball.x).toBeGreaterThanOrEqual(0);
    expect(play.ball.x).toBeLessThanOrEqual(WIDTH);
    expect(play.ball.y).toBeGreaterThanOrEqual(0);
    expect(play.dog.x).toBeGreaterThanOrEqual(0);
    expect(play.dog.x).toBeLessThanOrEqual(WIDTH);
  }
  let chewed = false;
  for (let i = 0; i < 100; i++) chewed ||= (play = step(play, 50, WIDTH, DOG, 1)).dog.doing === 'chew';
  expect(chewed).toBe(true);
});

test.each([1, 109])('a ball dropped against a wall at %i is still reached', (x) => {
  const start = startPlay(55, WIDTH);
  expect(run({ ...start, ball: { ...start.ball, x, y: 0 } }, 4_000).dog.doing).toBe('chew');
});
