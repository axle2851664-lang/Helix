import type { SpeechVoice } from './types.js';

/**
 * The browser's own speech synthesis, wrapped.
 *
 * Only the parts that are genuinely awkward live here: waiting for the voice
 * list, and cancelling cleanly. Both are the same whoever is speaking, and
 * both are easy to get subtly wrong.
 */

/** The slice of `speechSynthesis` used here, so tests can supply their own. */
export interface SynthesisLike {
  getVoices(): ReadonlyArray<{ voiceURI: string; name: string; lang: string }>;
  speak(utterance: never): void;
  cancel(): void;
  addEventListener(type: 'voiceschanged', listener: () => void): void;
  removeEventListener(type: 'voiceschanged', listener: () => void): void;
  readonly speaking: boolean;
}

export const synthesisAvailable = (): boolean =>
  typeof globalThis.speechSynthesis !== 'undefined' &&
  typeof globalThis.SpeechSynthesisUtterance !== 'undefined';

/**
 * Every installed voice.
 *
 * Several browsers return an empty list on the first call and fill it in
 * later, so asking once and reporting "no voices installed" is wrong on a
 * machine that has plenty. This waits for the list, and gives up after a
 * second rather than hanging for ever on a browser that never fires the
 * event at all.
 */
export async function listVoices(synth: SynthesisLike, waitMs = 1000): Promise<SpeechVoice[]> {
  const shape = (voice: { voiceURI: string; name: string; lang: string }): SpeechVoice => ({
    id: voice.voiceURI,
    name: voice.name,
    lang: voice.lang,
  });

  const immediate = synth.getVoices();
  if (immediate.length > 0) return immediate.map(shape);

  return new Promise<SpeechVoice[]>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      synth.removeEventListener('voiceschanged', finish);
      resolve(synth.getVoices().map(shape));
    };
    const timer = setTimeout(finish, waitMs);
    synth.addEventListener('voiceschanged', finish);
  });
}
