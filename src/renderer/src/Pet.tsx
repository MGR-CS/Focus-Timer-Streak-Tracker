import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from 'react';
import type { PaletteId } from '../../core/types.js';
import type { Pose } from './petLook.js';
import { drop, type Play, startPlay, step, throwBall } from './play.js';
import { ROOM } from './roomBlocks.js';
import { drawSprite, loadSprites, type Sprites } from './sprites.js';

const { scale, height } = ROOM;
/** Rows of floor in front of the dog's feet. */
const FRONT = 2;
const FLOOR = height - FRONT;

/** Its size. */
const BALL = 7;

const PLAY_FRAME_MS = 80;
const IDLE_FRAME_MS = 450;
const SAD_PACE = 0.5;

const wantsLessMotion = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

function useSprites(palette: PaletteId): Sprites | null {
  const [sprites, setSprites] = useState<Sprites | null>(null);
  useEffect(() => {
    let current = true;
    void loadSprites(palette).then((next) => current && setSprites(next));
    return () => {
      current = false;
    };
  }, [palette]);
  return sprites;
}

interface Props {
  readonly label: string;
  readonly pose: Pose;
  readonly isSad: boolean;
  readonly palette: PaletteId;
  /** Of the room, in art pixels. */
  readonly width: number;
}

/** The dog in the room and, during a break, its ball. */
export function Pet({ label, pose, isSad, palette, width }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const ball = useRef<HTMLButtonElement>(null);
  const play = useRef<Play | null>(null);
  const lastMove = useRef({ x: 0, at: 0, speed: 0 });
  const sprites = useSprites(palette);
  const pace = isSad ? SAD_PACE : 1;

  useEffect(() => {
    if (sprites === null) return;
    const context = canvas.current!.getContext('2d')!;
    const dogWidth = sprites['chew']?.[0]?.width ?? 34;
    let frame = 0;

    const draw = (): void => {
      context.clearRect(0, 0, width, height);
      if (pose !== 'play') {
        drawSprite(context, sprites[pose], frame, width / 2, FLOOR);
        return;
      }
      const { dog, ball: toy } = play.current!;
      const [name, every] = dog.doing === 'run' ? (['run', 1] as const) : dog.doing === 'chew' ? (['chew', 4] as const) : (['happy', 3] as const);
      drawSprite(context, sprites[name], Math.floor(frame / every), dog.x, FLOOR, dog.facing);
      drawSprite(context, sprites['ball'], 0, toy.x, FLOOR - toy.y);
      const { offsetWidth, offsetHeight } = ball.current!;
      const left = toy.x * scale - offsetWidth / 2;
      const up = (toy.y + FRONT + BALL / 2) * scale - offsetHeight / 2;
      ball.current!.style.transform = `translate(${Math.round(left)}px, ${-Math.round(up)}px)`;
    };

    if (pose === 'play') play.current ??= startPlay(width / 2, width);
    else play.current = null;

    const still = wantsLessMotion();
    const advance = (): void => {
      if (!still) frame++;
      if (play.current !== null) {
        // With less motion, whatever would be animated happens at once.
        for (let steps = still ? 200 : 1; steps > 0; steps--) {
          if (still && play.current.dog.doing === 'chew') break;
          play.current = step(play.current, PLAY_FRAME_MS, width, dogWidth, pace);
        }
      }
      draw();
    };
    draw();
    const isStill = pose !== 'play' && (still || (sprites[pose]?.length ?? 0) < 2);
    if (isStill) return;
    const animation = setInterval(advance, pose === 'play' ? PLAY_FRAME_MS : IDLE_FRAME_MS);
    return () => clearInterval(animation);
  }, [sprites, pose, pace, width]);

  const hold = (event: PointerEvent<HTMLButtonElement>): void => {
    if (play.current === null) return;
    const room = canvas.current!.getBoundingClientRect();
    const x = Math.min(Math.max((event.clientX - room.left) / scale, 3), width - 3);
    const y = Math.min(Math.max((room.bottom - event.clientY) / scale - FRONT - BALL / 2, 0), height - 10);
    const { x: before, at } = lastMove.current;
    const elapsed = event.timeStamp - at;
    lastMove.current = { x, at: event.timeStamp, speed: elapsed > 0 ? ((x - before) / elapsed) * 1_000 : 0 };
    play.current = { ...play.current, ball: { x, y, vx: 0, vy: 0, held: true } };
  };
  const letGo = (event: PointerEvent<HTMLButtonElement>): void => {
    if (play.current === null || !play.current.ball.held) return;
    // Held still before letting go means dropped, not thrown.
    const { at, speed } = lastMove.current;
    play.current = drop(play.current, event.timeStamp - at < 100 ? speed : 0);
  };
  const push = (event: KeyboardEvent): void => {
    const speed = { ArrowLeft: -80, ArrowRight: 80, ArrowUp: 0 }[event.key];
    if (speed === undefined || play.current === null) return;
    event.preventDefault();
    play.current = throwBall(play.current, speed, 80);
  };

  return (
    <>
      <canvas
        ref={canvas}
        role="img"
        aria-label={label}
        width={width}
        height={height}
        style={{ width: width * scale, height: height * scale }}
      />
      {pose === 'play' && (
        <button
          ref={ball}
          type="button"
          className="ball"
          aria-label="Ball"
          title="Drag or throw it. The arrow keys work too."
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            hold(event);
          }}
          onPointerMove={(event) => event.currentTarget.hasPointerCapture(event.pointerId) && hold(event)}
          onPointerUp={letGo}
          onPointerCancel={letGo}
          onKeyDown={push}
        />
      )}
    </>
  );
}

/** The dog beside the text of the time's-up window, facing it. */
export function PetPortrait({ label, pose, palette }: Pick<Props, 'label' | 'pose' | 'palette'>) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const sprites = useSprites(palette);
  const dog = sprites?.['chew']?.[0];
  const size = { width: (dog?.width ?? 34) + 4, height: (dog?.height ?? 25) + 1 };

  useEffect(() => {
    if (sprites === null) return;
    const context = canvas.current!.getContext('2d')!;
    const frames = sprites[pose === 'play' ? 'chew' : pose];
    let frame = 0;
    const draw = (): void => {
      context.clearRect(0, 0, size.width, size.height);
      drawSprite(context, frames, frame++, size.width / 2 + 2, size.height, -1);
      if (pose === 'play') drawSprite(context, sprites['ball'], 0, 4, size.height);
    };
    draw();
    if (wantsLessMotion()) return;
    const animation = setInterval(draw, IDLE_FRAME_MS);
    return () => clearInterval(animation);
  }, [sprites, pose, size.width, size.height]);

  return (
    <canvas
      ref={canvas}
      role="img"
      aria-label={label}
      {...size}
      style={{ width: size.width * scale, height: size.height * scale }}
    />
  );
}
