import { describeSelection, listVoices, selectVoice, synthesisAvailable } from '@hx/speech';
import type { SelectionWords, SpeechVoice, SynthesisLike, VoicePreference } from '@hx/speech';

/**
 * The voice Axum speaks with.
 *
 * A female voice, which the brief asks for, expressed the only way the Web
 * Speech API allows: by matching names. There is no attribute for it, so this
 * is a list of the names that ship with Windows, macOS and Chrome and a hope
 * that one of them is installed. It is a preference and nothing stronger,
 * which is why `describeVoice` says what was actually chosen.
 *
 * No region is asked for, only English. Axum runs from a drive on whatever
 * machine is to hand, and insisting on one accent would mean falling back to
 * a worse voice on most of them for no stated reason.
 */
export const AXUM_VOICE: VoicePreference = {
  languageTags: ['en'],

  preferredNames: [
    'female',
    // Windows
    'zira', 'aria', 'jenny', 'michelle', 'ana', 'jessa', 'hazel', 'susan',
    'sonia', 'libby', 'maisie', 'abbi', 'bella', 'olivia', 'clara', 'natasha',
    // macOS and Chrome
    'samantha', 'serena', 'kate', 'emily', 'fiona', 'victoria', 'moira',
    'karen', 'tessa', 'allison', 'ava', 'susan', 'nicky', 'joanna',
  ],

  /** Ranked down, not excluded: a machine may have nothing else installed. */
  againstNames: [
    'male',
    'george', 'ryan', 'oliver', 'thomas', 'arthur', 'david', 'mark', 'guy',
    'christopher', 'eric', 'roger', 'steffan', 'daniel', 'james', 'brian',
    'alex', 'fred', 'rishi', 'aaron',
  ],
};

const WORDS: SelectionWords = {
  none: 'This browser has no voices installed, so nothing can be read aloud.',
  matched: (voice) => `Speaking with ${voice.name}.`,
  otherRegion: (voice) => `Speaking with ${voice.name} (${voice.lang}).`,
  wrongLanguage: (voice) =>
    `No English voice is installed. ${voice.name} (${voice.lang}) will sound wrong.`,
};

export const describeVoice = (voice: SpeechVoice | null): string =>
  describeSelection(voice, AXUM_VOICE, WORDS);

export interface Speaker {
  /** Reads text aloud, replacing anything currently being spoken. */
  say(text: string): Promise<void>;
  stop(): void;
  /** What is actually being used, for the screen to show. */
  describe(): Promise<string>;
}

/** Nothing at all, for a browser with no synthesis. Never throws. */
export const silentSpeaker = (): Speaker => ({
  say: async () => {},
  stop: () => {},
  describe: async () => WORDS.none,
});

/**
 * Speaking through the browser.
 *
 * The voice list is fetched once and kept, because fetching it is slow enough
 * on a first call to delay the start of speech noticeably.
 */
export function browserSpeaker(synth: SynthesisLike = globalThis.speechSynthesis as unknown as SynthesisLike): Speaker {
  let chosen: SpeechVoice | null | undefined;

  const choose = async (): Promise<SpeechVoice | null> => {
    if (chosen === undefined) chosen = selectVoice(await listVoices(synth), AXUM_VOICE);
    return chosen;
  };

  return {
    async say(text: string): Promise<void> {
      const spoken = text.trim();
      if (spoken.length === 0) return;
      const voice = await choose();

      // Anything already being read is abandoned. Two replies read over each
      // other is worse than missing the first.
      synth.cancel();

      const utterance = new SpeechSynthesisUtterance(spoken);
      if (voice) {
        const match = synth.getVoices().find((candidate) => candidate.voiceURI === voice.id);
        if (match) utterance.voice = match as SpeechSynthesisVoice;
      }
      utterance.rate = 1;
      utterance.pitch = 1;
      synth.speak(utterance as never);
    },
    stop(): void {
      synth.cancel();
    },
    async describe(): Promise<string> {
      return describeVoice(await choose());
    },
  };
}

/** The speaker this browser can actually provide. */
export const speakerForThisBrowser = (): Speaker =>
  synthesisAvailable() ? browserSpeaker() : silentSpeaker();
