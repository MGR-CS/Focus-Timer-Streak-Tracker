import type { Sound } from './sounds.js';

/** Notes in hertz, played one after another. Falling: rest. Rising: back to work. Long rise: all done. */
const NOTES: Record<Sound, readonly number[]> = {
  sessionEnd: [784, 523],
  breakEnd: [523, 784],
  cycleEnd: [523, 659, 784, 1047],
};
const NOTE_GAP_S = 0.22;
const NOTE_LENGTH_S = 1.2;
const VOLUME = 0.2;

/** Bell-like tones made on the spot, so there are no sound files and nothing to download. */
export function playSound(sound: Sound): void {
  const context = new AudioContext();
  let last: OscillatorNode | undefined;
  NOTES[sound].forEach((frequency, index) => {
    const begin = context.currentTime + 0.05 + index * NOTE_GAP_S;
    const tone = new OscillatorNode(context, { frequency });
    const volume = new GainNode(context, { gain: 0 });
    volume.gain.setValueAtTime(0, begin);
    volume.gain.linearRampToValueAtTime(VOLUME, begin + 0.01);
    volume.gain.exponentialRampToValueAtTime(0.001, begin + NOTE_LENGTH_S);
    tone.connect(volume).connect(context.destination);
    tone.start(begin);
    tone.stop(begin + NOTE_LENGTH_S);
    last = tone;
  });
  // An open context keeps the audio device busy, so close it after the last note.
  last?.addEventListener('ended', () => void context.close());
}
