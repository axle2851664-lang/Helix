/** The only three things the Web Speech API tells us about a voice. */
export interface SpeechVoice {
  readonly id: string;
  readonly name: string;
  readonly lang: string;
}

/**
 * What an application wants a voice to sound like.
 *
 * Every field is required, and that is the point of this file. Ranking voices
 * is a judgement about character, so the judgement belongs to whoever has a
 * character, not to the shared code that sorts the list. A default here would
 * be one application's taste silently applied to every other.
 *
 * Name matching is crude. The API exposes a name and a language tag and
 * nothing else, so there is no attribute for the qualities an application is
 * really asking about, and every list below is a guess from the voice sets
 * that ship with Windows, macOS and Chrome.
 */
export interface VoicePreference {
  /** Language tags to prefer, best first, e.g. `['en-gb']`. */
  readonly languageTags: readonly string[];
  /** Name fragments to rank up. */
  readonly preferredNames: readonly string[];
  /** Name fragments to rank down. Not excluded: a machine may have nothing else. */
  readonly againstNames: readonly string[];
}

/** Wording for `describeSelection`, supplied by the caller for the same reason. */
export interface SelectionWords {
  readonly none: string;
  /** Given the voice name, for a voice matching the first preferred language. */
  readonly matched: (voice: SpeechVoice) => string;
  /** Given the voice, for another voice in the same language family. */
  readonly otherRegion: (voice: SpeechVoice) => string;
  /** Given the voice, for a voice in no preferred language at all. */
  readonly wrongLanguage: (voice: SpeechVoice) => string;
}
