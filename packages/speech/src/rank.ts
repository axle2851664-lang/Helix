import type { SelectionWords, SpeechVoice, VoicePreference } from './types.js';

/**
 * Ranking the installed voices against what an application asked for.
 *
 * A preference, never a guarantee: installed voices vary by machine, and a
 * caller that says nothing about what it got will sooner or later claim a
 * voice it is not using. `describeSelection` exists so the screen can say
 * what was actually chosen.
 */

/** Engines whose names advertise better synthesis. Not a character judgement. */
const QUALITY_HINTS = ['natural', 'neural', 'premium', 'enhanced', 'online'];

const normalise = (tag: string) => tag.toLowerCase().replace('_', '-');

/** Whether a voice's language matches one of the preferred tags. */
export function matchesLanguage(voice: SpeechVoice, tags: readonly string[]): boolean {
  const lang = normalise(voice.lang);
  return tags.some((tag) => lang.startsWith(normalise(tag)));
}

/** The broad family of a tag, so `en-gb` and `en-us` are recognised as kin. */
const family = (tag: string) => normalise(tag).split('-')[0] ?? '';

export function scoreVoice(voice: SpeechVoice, preference: VoicePreference): number {
  const lang = normalise(voice.lang);
  const name = voice.name.toLowerCase();
  const families = new Set(preference.languageTags.map(family));
  let score = 0;

  if (matchesLanguage(voice, preference.languageTags)) score += 100;
  else if (families.has(family(lang))) score += 30;
  // A voice in a language nobody asked for reading this text aloud is worse
  // than having no preference at all.
  else score -= 50;

  if (preference.preferredNames.some((hint) => name.includes(hint))) score += 40;
  if (preference.againstNames.some((hint) => name.includes(hint))) score -= 25;
  if (QUALITY_HINTS.some((hint) => name.includes(hint))) score += 15;

  return score;
}

export interface VoiceScore {
  readonly voice: SpeechVoice;
  readonly score: number;
}

/** Every voice, best first, so a screen can offer the list with a recommendation. */
export function rankVoices(
  voices: readonly SpeechVoice[],
  preference: VoicePreference,
): VoiceScore[] {
  return voices
    .map((voice) => ({ voice, score: scoreVoice(voice, preference) }))
    .sort((a, b) => b.score - a.score || a.voice.name.localeCompare(b.voice.name));
}

/** The best match, or null when nothing is installed. */
export function selectVoice(
  voices: readonly SpeechVoice[],
  preference: VoicePreference,
): SpeechVoice | null {
  return rankVoices(voices, preference)[0]?.voice ?? null;
}

/**
 * What was actually chosen, in the caller's own words.
 *
 * The three cases exist because they are three different things to admit to:
 * the voice asked for, a near miss, and a voice that will sound wrong.
 */
export function describeSelection(
  voice: SpeechVoice | null,
  preference: VoicePreference,
  words: SelectionWords,
): string {
  if (!voice) return words.none;
  if (matchesLanguage(voice, preference.languageTags)) return words.matched(voice);
  const families = new Set(preference.languageTags.map(family));
  if (families.has(family(voice.lang))) return words.otherRegion(voice);
  return words.wrongLanguage(voice);
}
