import type { Resting } from './allowance.js';
import { isBritish } from './selectVoice.js';
import type { SpeechVoice } from './types.js';

/** What there is to say about whose voice he is using, and why. */

const day = (at: number, now: number): string => {
  const date = new Date(at);
  return new Date(now).toDateString() === date.toDateString()
    ? `at ${date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`
    : `on ${date.toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}`;
};

/** "Microsoft George - English (United Kingdom)" is one name too many. */
export const shortName = (voice: SpeechVoice): string => voice.name.replace(/\s+-\s+.*$/, '').replace(/\s+(?:Desktop|Online)\b/i, '').replace(/\s*\(Natural\)/i, '').trim();

export const NONE_BRITISH =
  'There is no British voice on this computer. In Windows: Settings, Time & language, Speech, Add voices, English (United Kingdom).';

function because(resting: Resting, now: number): string {
  switch (resting.why) {
    case 'spent':
      return `ElevenLabs is out of credits${resting.resetsAt === null ? '' : ` until they begin again ${day(resting.resetsAt, now)}`}. I go back to it when it has some, and try about once an hour.`;
    case 'refused':
      return `ElevenLabs would not speak. ${resting.said}`;
    case 'away':
      return 'ElevenLabs is not answering. I try it again every couple of minutes.';
  }
}

/** `missing`: why the natural British one is not the one, if it is not. */
export function describeVoiceNow(resting: Resting | null, local: SpeechVoice | null, now = Date.now(), missing: string | null = null): string {
  if (resting === null) return 'My voice is ElevenLabs, the one you chose.';
  if (local === null) return `${because(resting, now)} There is no voice on this computer to use instead.`;
  return `My voice is ${shortName(local)}, on this computer. ${because(resting, now)}${missing !== null ? ` ${missing}` : isBritish(local) ? '' : ` ${NONE_BRITISH}`}`;
}

/** One line for when it changes, which has to be read in passing. */
export function voiceSwapped(resting: Resting | null, local: SpeechVoice | null, now = Date.now(), missing: string | null = null): string {
  if (resting === null) return 'Back on the ElevenLabs voice.';
  const why = resting.why === 'spent' ? 'ElevenLabs is out of credits' : resting.why === 'refused' ? 'ElevenLabs would not speak' : 'ElevenLabs is not answering';
  if (local === null) return `${why}, and there is no voice on this computer to use instead.`;
  const until = resting.resetsAt === null ? '' : ` It comes back ${day(resting.resetsAt, now)}.`;
  return `${why}, so this is ${shortName(local)}, on this computer.${missing === null ? until : ` ${missing}`}`;
}
