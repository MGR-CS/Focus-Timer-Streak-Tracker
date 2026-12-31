/** Playing with the ball during a break. Pure, in art pixels and milliseconds. */
export interface Play {
  readonly dog: {
    /** Its middle. */
    readonly x: number;
    readonly facing: 1 | -1;
    readonly doing: 'run' | 'chew' | 'wait';
    readonly chewedMs: number;
  };
  readonly ball: {
    readonly x: number;
    /** Height above the floor. */
    readonly y: number;
    readonly vx: number;
    readonly vy: number;
    readonly held: boolean;
  };
}

/** Per second, and per second squared. */
const RUN = 42;
const GRAVITY = 260;
const FRICTION = 45;
const TOP_SPEED = 160;

const CHEW_MS = 6_000;
const EDGE = 3;

const clamp = (value: number, low: number, high: number): number => Math.min(Math.max(value, low), high);

/** The ball drops in on the side with more room. */
export const startPlay = (dogX: number, width: number): Play => ({
  dog: { x: dogX, facing: 1, doing: 'wait', chewedMs: 0 },
  ball: { x: dogX < width / 2 ? width * 0.8 : width * 0.2, y: 24, vx: 0, vy: 0, held: false },
});

export const throwBall = (play: Play, vx: number, vy: number): Play => ({
  ...play,
  ball: { ...play.ball, vx: clamp(vx, -TOP_SPEED, TOP_SPEED), vy, held: false },
});
/** Lets go of a held ball, still moving sideways at `vx`. */
export const drop = (play: Play, vx: number): Play => throwBall(play, vx, 0);

/** `pace` 1 is a healthy run. */
export function step({ dog, ball }: Play, ms: number, width: number, dogWidth: number, pace: number): Play {
  const seconds = ms / 1_000;
  const moved = ball.held ? ball : roll(ball, seconds, width);

  const gap = moved.x - dog.x;
  const facing = Math.abs(gap) < 1 ? dog.facing : gap > 0 ? 1 : -1;
  const reach = dogWidth / 2;
  const atBall = Math.abs(gap) <= reach + 1;
  const still = !moved.held && moved.y === 0 && moved.vx === 0;

  if (!atBall) {
    const stride = Math.min(RUN * pace * seconds, Math.abs(gap) - reach);
    return { dog: { x: dog.x + facing * stride, facing, doing: 'run', chewedMs: 0 }, ball: moved };
  }
  if (!still) return { dog: { ...dog, facing, doing: 'wait', chewedMs: 0 }, ball: moved };

  if (dog.chewedMs >= CHEW_MS) {
    // Tossed towards the side with more room, to run after again.
    const away = dog.x < width / 2 ? 1 : -1;
    return throwBall({ dog: { ...dog, facing: away, doing: 'wait', chewedMs: 0 }, ball: moved }, away * 75, 70);
  }
  // At its mouth, on the other side if the wall is in the way.
  const fits = (side: number): boolean => dog.x + side * reach >= EDGE && dog.x + side * reach <= width - EDGE;
  const side = fits(facing) ? facing : facing === 1 ? -1 : 1;
  return {
    dog: { ...dog, facing: side, doing: 'chew', chewedMs: dog.chewedMs + ms },
    ball: { ...moved, x: fits(side) ? dog.x + side * reach : moved.x },
  };
}

function roll(ball: Play['ball'], seconds: number, width: number): Play['ball'] {
  let { x, y, vx, vy } = ball;
  vy -= GRAVITY * seconds;
  x += vx * seconds;
  y += vy * seconds;
  if (x < EDGE || x > width - EDGE) {
    x = clamp(x, EDGE, width - EDGE);
    vx *= -0.6;
  }
  if (y <= 0) {
    y = 0;
    vy = vy < -40 ? vy * -0.5 : 0;
    const slowed = Math.abs(vx) - FRICTION * seconds;
    vx = slowed > 2 ? Math.sign(vx) * slowed : 0;
  }
  return { x, y, vx, vy, held: false };
}
