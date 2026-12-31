import { luminance, toHex } from '../../core/theme/colour.js';
import type { PaletteId } from '../../core/types.js';

/** Built into the page as text: a picture loaded from a file could not be recoloured. */
const FILES = import.meta.glob<string>('./sprites/*.png', { eager: true, query: '?inline', import: 'default' });

type Frames = readonly HTMLCanvasElement[];
export type Sprites = Readonly<Record<string, Frames>>;

/** Palettes of a few tones, dark to light, that the pictures are redrawn in. */
const TONES: Partial<Record<PaletteId, readonly string[]>> = {
  retro: ['#1c2b1e', '#4d6b43', '#8aa065', '#dfe9c0'],
};

const loaded = new Map<PaletteId, Promise<Sprites>>();

/** Every picture by name, its frames in order. */
export function loadSprites(palette: PaletteId): Promise<Sprites> {
  const known = loaded.get(palette);
  if (known !== undefined) return known;
  const loading = load(TONES[palette]);
  loaded.set(palette, loading);
  return loading;
}

async function load(tones: readonly string[] | undefined): Promise<Sprites> {
  const sprites: Record<string, HTMLCanvasElement[]> = {};
  for (const path of Object.keys(FILES).sort()) {
    const name = /([a-z]+)-\d+\.png$/.exec(path)?.[1];
    if (name === undefined) continue;
    const image = new Image();
    image.src = FILES[path]!;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    if (tones !== undefined) recolour(context, tones);
    (sprites[name] ??= []).push(canvas);
  }
  return sprites;
}

function recolour(context: CanvasRenderingContext2D, tones: readonly string[]): void {
  const picture = context.getImageData(0, 0, context.canvas.width, context.canvas.height);
  const { data } = picture;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    // The square root spreads the dark tones out, as the eye does.
    const light = Math.sqrt(luminance(toHex((data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!)));
    const tone = Number.parseInt(tones[Math.min(tones.length - 1, Math.floor(light * tones.length))]!.slice(1), 16);
    data[i] = tone >> 16;
    data[i + 1] = (tone >> 8) & 255;
    data[i + 2] = tone & 255;
  }
  context.putImageData(picture, 0, 0);
}

/** Draws a frame with its feet at `floor`, its middle at `x`, facing right or flipped. */
export function drawSprite(
  context: CanvasRenderingContext2D,
  frames: Frames | undefined,
  frame: number,
  x: number,
  floor: number,
  facing: 1 | -1 = 1,
): void {
  if (frames === undefined) return;
  const picture = frames[frame % frames.length]!;
  context.save();
  context.translate(Math.round(x), Math.round(floor - picture.height));
  context.scale(facing, 1);
  context.drawImage(picture, -Math.floor(picture.width / 2), 0);
  context.restore();
}
