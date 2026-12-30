import { useEffect, useRef, useState } from 'react';
import { basePalette, resolveTheme } from '../../core/theme/theme.js';
import type { Settings } from '../../core/types.js';
import { ROOM, roomBlocks, timeOfDay } from './roomBlocks.js';

const now = () => timeOfDay(new Date().getHours());

/** The room at the foot of the timer page. Decorative, so screen readers skip it. */
export function Room({ settings }: { readonly settings: Settings }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(ROOM.width);
  const [time, setTime] = useState(now);

  useEffect(() => {
    const resized = new ResizeObserver(([entry]) => {
      if (entry !== undefined) setWidth(Math.ceil(entry.contentRect.width / ROOM.scale));
    });
    resized.observe(box.current!);
    const clock = setInterval(() => setTime(now()), 30_000);
    return () => {
      resized.disconnect();
      clearInterval(clock);
    };
  }, []);

  useEffect(() => {
    const context = canvas.current!.getContext('2d')!;
    for (const block of roomBlocks(basePalette(settings), resolveTheme(settings), time, width)) {
      context.fillStyle = block.colour;
      context.fillRect(block.x, block.y, block.width, block.height);
    }
  }, [settings, time, width]);

  return (
    <div ref={box} className="room" aria-hidden="true">
      <canvas
        ref={canvas}
        width={width}
        height={ROOM.height}
        style={{ width: width * ROOM.scale, height: ROOM.height * ROOM.scale }}
      />
    </div>
  );
}
