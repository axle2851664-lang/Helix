import { describeSelection as describe, rankVoices as rank, scoreVoice as score, selectVoice as select } from '@hx/speech';
import type { SelectionWords, VoicePreference, VoiceScore } from '@hx/speech';

import type { SpeechVoice } from './types.js';

/**
 * Choosing a voice that matches the Victor character.
 *
 * The target is a composed, articulate British voice - not a theatrical one,
 * and deliberately not an imitation of any particular person. The browser only
 * exposes a name and a language tag, so selection is a ranking over those, and
 * the ranking itself now lives in `@hx/speech`. What stays here is the part
 * that is Victor's: which language, which names, and what to say about the
 * result.
 *
 * It stays here because it is a judgement about character. A shared module
 * that knew Victor's taste would quietly apply it to anything else built on
 * the same code, which is how the preference below came to be a parameter
 * rather than a default.
 *
 * This is a preference, not a guarantee. Installed voices vary by machine, and
 * `describeSelection` exists so the UI can say what was actually chosen rather
 * than implying the intended voice was available.
 */
export const VICTOR_VOICE: VoicePreference = {
  /** British English, in both spellings of the tag. */
  languageTags: ['en-gb', 'en_gb'],

  /**
   * Name fragments that indicate a male voice in the common Windows, Chrome
   * and macOS voice sets. Matching by name is crude, but it is the only signal
   * the Web Speech API exposes.
   */
  preferredNames: [
    'male',
    // Windows en-GB
    'george', 'ryan', 'oliver', 'thomas', 'arthur',
    // Windows en-US - the default set on most machines, so worth naming
    'david', 'mark', 'guy', 'christopher', 'eric', 'roger', 'steffan',
    // macOS and other common sets
    'daniel', 'james', 'brian', 'alex', 'fred', 'oliver',
  ],

  /** Names indicating a female voice, ranked down rather than excluded. */
  againstNames: [
    'female',
    // Windows en-GB
    'hazel', 'susan', 'sonia', 'libby', 'maisie', 'abbi', 'bella', 'olivia',
    // Windows en-US
    'zira', 'aria', 'jenny', 'michelle', 'ana', 'jessa',
    // macOS and other common sets
    'serena', 'kate', 'emily', 'fiona', 'samantha', 'victoria', 'moira',
  ],
};

const WORDS: SelectionWords = {
  none: 'No speech voices are installed on this system.',
  matched: (voice) => `Using ${voice.name} (British English).`,
  otherRegion: (voice) =>
    `No British English voice is installed. Using ${voice.name} (${voice.lang}) instead.`,
  wrongLanguage: (voice) =>
    `No English voice is installed. Using ${voice.name} (${voice.lang}), which may sound wrong.`,
};

export type { VoiceScore };

export const scoreVoice = (voice: SpeechVoice): number => score(voice, VICTOR_VOICE);

export const rankVoices = (voices: readonly SpeechVoice[]): VoiceScore[] =>
  rank(voices, VICTOR_VOICE);

export const selectVoice = (voices: readonly SpeechVoice[]): SpeechVoice | null =>
  select(voices, VICTOR_VOICE) as SpeechVoice | null;

export const describeSelection = (voice: SpeechVoice | null): string =>
  describe(voice, VICTOR_VOICE, WORDS);
