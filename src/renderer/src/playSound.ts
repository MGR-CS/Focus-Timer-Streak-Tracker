import type { Moment } from '../../core/moments.js';
import type { Settings, SoundId } from '../../core/types.js';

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

/** The chime repeats, so that it is hard to miss. */
const CHIME_TIMES = 3;
const CHIME_EVERY_S = 1.5;

/** Built into the page as text, because it may not load anything at run time. */
const FILES = import.meta.glob<string>('./sounds/*.ogg', { eager: true, query: '?inline', import: 'default' });

type Ending = 'sessionEnd' | 'breakEnd' | 'cycleEnd';
const isEnding = (sound: Sound): sound is Ending => SWITCH[sound] === 'soundEnds';

/** Plays the sound if the settings allow it. */
export function playIfOn(sound: Sound, settings: Settings): void {
  if (settings.soundMuted || !settings[SWITCH[sound]]) return;
  if (isEnding(sound)) playEnding(sound === 'breakEnd' ? settings.breakSound : settings.sessionSound, sound, settings.soundVolume);
  else playNotes(sound, settings.soundVolume, 0);
}

let context: AudioContext | null = null;
/** Sounds playing or loading. */
let busy = 0;
let held = false;

/** Keeps the audio device awake, because waking it can delay a sound. For the last moments before an ending. */
export function holdAudio(hold: boolean, settings: Settings): void {
  const wanted = hold && !settings.soundMuted && settings.soundEnds;
  if (wanted === held) return;
  held = wanted;
  if (!wanted) {
    rest();
    return;
  }
  wake();
  for (const id of [settings.sessionSound, settings.breakSound]) if (id !== 'chime') void load(id);
}

/** A running context keeps the audio device busy, so it is stopped once nothing needs it. */
function rest(): void {
  if (busy === 0 && !held) void context?.suspend();
}
/** What an ending is made of, so that it can be cut short. Replaced whenever another begins. */
let ending: AudioScheduledSourceNode[] = [];

export function stopEnding(): void {
  for (const source of ending) source.stop();
  ending = [];
}

/** Plays one of the endings, in place of any that is still going. The chime differs for each; the others do not. */
export function playEnding(id: SoundId, moment: Ending, volume: number): void {
  stopEnding();
  if (volume <= 0) return;
  if (id === 'chime') {
    for (let time = 0; time < CHIME_TIMES; time++) ending.push(...playNotes(moment, volume, time * CHIME_EVERY_S));
    return;
  }
  const mine = ending;
  busy++;
  void load(id).then((buffer) => {
    busy--;
    if (ending !== mine) { // stopped or replaced while it loaded
      rest();
      return;
    }
    const audio = wake();
    const source = new AudioBufferSourceNode(audio, { buffer });
    source.connect(new GainNode(audio, { gain: volume / 100 })).connect(audio.destination);
    source.start();
    ending.push(track(source));
  });
}

const loaded = new Map<SoundId, Promise<AudioBuffer>>();
function load(id: SoundId): Promise<AudioBuffer> {
  const known = loaded.get(id);
  if (known !== undefined) return known;
  const text = FILES[`./sounds/${id}.ogg`]!;
  const bytes = Uint8Array.from(atob(text.slice(text.indexOf(',') + 1)), (letter) => letter.charCodeAt(0));
  const loading = wake().decodeAudioData(bytes.buffer);
  loaded.set(id, loading);
  return loading;
}

function wake(): AudioContext {
  context ??= new AudioContext();
  void context.resume();
  return context;
}

function track<Source extends AudioScheduledSourceNode>(source: Source): Source {
  busy++;
  source.addEventListener('ended', () => {
    busy--;
    rest();
  });
  return source;
}

/** Tones made on the spot. */
function playNotes(sound: Sound, volume: number, delayS: number): AudioScheduledSourceNode[] {
  const { pitches, gapS, lengthS, loudness } = SOUNDS[sound];
  const peak = (volume / 100) * LOUDEST * loudness;
  if (peak <= 0) return [];
  const audio = wake();
  return pitches.map((frequency, index) => {
    const begin = audio.currentTime + 0.02 + delayS + index * gapS;
    const tone = new OscillatorNode(audio, { frequency });
    const level = new GainNode(audio, { gain: 0 });
    level.gain.setValueAtTime(0, begin);
    level.gain.linearRampToValueAtTime(peak, begin + 0.005);
    level.gain.exponentialRampToValueAtTime(peak / 500, begin + lengthS);
    tone.connect(level).connect(audio.destination);
    tone.start(begin);
    tone.stop(begin + lengthS);
    return track(tone);
  });
}
