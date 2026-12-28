import type { Moment } from '../../core/moments.js';
import type { Settings } from '../../core/types.js';

export type Sound = Moment | 'hover' | 'press';

interface Notes {
  /** In hertz, played one after another. */
  readonly pitches: readonly number[];
  readonly gapS: number;
  readonly lengthS: number;
  /** Relative to the endings. */
  readonly loudness: number;
}

const bell = { gapS: 0.22, lengthS: 1.2, loudness: 1 };
/** Falling: rest. Rising: back to work. Long rise: all done. Two alike: a minute left. */
const SOUNDS: Record<Sound, Notes> = {
  sessionEnd: { pitches: [784, 523], ...bell },
  breakEnd: { pitches: [523, 784], ...bell },
  cycleEnd: { pitches: [523, 659, 784, 1047], ...bell },
  almostUp: { pitches: [880, 880], gapS: 0.18, lengthS: 0.35, loudness: 0.6 },
  tick: { pitches: [1600], gapS: 0, lengthS: 0.03, loudness: 0.25 },
  hover: { pitches: [660], gapS: 0, lengthS: 0.05, loudness: 0.2 },
  press: { pitches: [440], gapS: 0, lengthS: 0.08, loudness: 0.35 },
};

const SWITCH: Record<Sound, 'soundEnds' | 'soundAlmostUp' | 'soundTicking' | 'soundButtons'> = {
  sessionEnd: 'soundEnds',
  breakEnd: 'soundEnds',
  cycleEnd: 'soundEnds',
  almostUp: 'soundAlmostUp',
  tick: 'soundTicking',
  hover: 'soundButtons',
  press: 'soundButtons',
};

/** Loudness of one note at 0 to 100. At 100 the overlapping notes still stay below clipping. */
const LOUDEST = 0.4;

/** Plays the sound if the settings allow it. */
export function playIfOn(sound: Sound, settings: Settings): void {
  if (!settings.soundMuted && settings[SWITCH[sound]]) playSound(sound, settings.soundVolume);
}

let context: AudioContext | null = null;
let playing = 0;

/** Tones made on the spot, so there are no sound files and nothing to download. */
export function playSound(sound: Sound, volume: number): void {
  const peak = (volume / 100) * LOUDEST * SOUNDS[sound].loudness;
  if (peak <= 0) return;
  context ??= new AudioContext();
  const audio = context;
  void audio.resume();

  const { pitches, gapS, lengthS } = SOUNDS[sound];
  pitches.forEach((frequency, index) => {
    const begin = audio.currentTime + 0.02 + index * gapS;
    const tone = new OscillatorNode(audio, { frequency });
    const level = new GainNode(audio, { gain: 0 });
    level.gain.setValueAtTime(0, begin);
    level.gain.linearRampToValueAtTime(peak, begin + 0.005);
    level.gain.exponentialRampToValueAtTime(peak / 500, begin + lengthS);
    tone.connect(level).connect(audio.destination);
    tone.start(begin);
    tone.stop(begin + lengthS);
    playing++;
    tone.addEventListener('ended', () => {
      // A running context keeps the audio device busy, so rest it between sounds.
      if (--playing === 0) void audio.suspend();
    });
  });
}
