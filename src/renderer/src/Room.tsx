import { useEffect, useRef, useState } from 'react';
import { basePalette, resolveTheme } from '../../core/theme/theme.js';
import type { AppSnapshot, CommandResult, Settings } from '../../core/types.js';
import { PREVIEWS } from './moodPreview.js';
import { Pet } from './Pet.js';
import { PetCorner } from './PetCorner.js';
import { petText, poseOf } from './petLook.js';
import { ROOM, roomBlocks, timeOfDay } from './roomBlocks.js';

const now = () => timeOfDay(new Date().getHours());

interface Props {
  readonly snapshot: AppSnapshot;
  readonly settings: Settings;
  readonly run: (command: Promise<CommandResult>) => Promise<boolean>;
}

/** The room at the foot of the timer page, and the dog in it. */
export function Room({ snapshot, settings, run }: Props) {
  const [preview, setPreview] = useState('');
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

  const previewed = import.meta.env.DEV ? PREVIEWS[preview] : undefined;
  const pet = previewed ? previewed.pet : snapshot.pet;

  return (
    <div ref={box} className="room">
      <canvas
        ref={canvas}
        aria-hidden="true"
        width={width}
        height={ROOM.height}
        style={{ width: width * ROOM.scale, height: ROOM.height * ROOM.scale }}
      />
      {settings.petVisible && (
        <>
          {pet !== null && (
            <Pet
              label={pet.health === 'dead' ? `Tombstone of ${pet.name}` : petText(pet).label}
              pose={previewed?.pose ?? poseOf(pet, snapshot)}
              isSad={pet.health === 'sad'}
              palette={basePalette(settings)}
              width={width}
            />
          )}
          <PetCorner pet={pet} run={run} />
        </>
      )}
      {import.meta.env.DEV && (
        <select className="mood-preview" aria-label="Preview" value={preview} onChange={(event) => setPreview(event.target.value)}>
          <option value="">Real</option>
          {Object.keys(PREVIEWS).map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      )}
    </div>
  );
}
