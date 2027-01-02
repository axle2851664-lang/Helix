import type { VoicePreference, VoiceScore } from '@hx/speech';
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
export declare const VICTOR_VOICE: VoicePreference;
export type { VoiceScore };
export declare const scoreVoice: (voice: SpeechVoice) => number;
export declare const rankVoices: (voices: readonly SpeechVoice[]) => VoiceScore[];
export declare const selectVoice: (voices: readonly SpeechVoice[]) => SpeechVoice | null;
export declare const describeSelection: (voice: SpeechVoice | null) => string;
