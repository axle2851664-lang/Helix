import type { ConversationMessage } from '../conversations/ConversationStore.js';
import type { ConsentRequest } from '../ui/consent/ConsentQueue.js';

/**
 * What passes between the side chat and Victor.
 *
 * The side chat keeps nothing. It shows the last `SideState` it was sent and
 * sends back a `SideAsk` when something is typed or pressed, so there is one
 * conversation and one place anything is decided.
 */
export interface SideState {
  /** Behind the passcode. Nothing else is filled in when it is. */
  readonly locked: boolean;
  readonly busy: boolean;
  /** What he is doing, in the words the main window uses. */
  readonly doing: string;
  readonly streaming: string;
  readonly messages: readonly ConversationMessage[];
  /** Something he has stopped to ask. */
  readonly question: ConsentRequest | null;
  /** Shown under the last reply and not kept, such as the time. */
  readonly note: string | null;
  /** Set while he has the mouse and keyboard. */
  readonly hands: string | null;
  readonly theme: string;
  readonly calm: boolean;
}

export const LOCKED: SideState = {
  locked: true, busy: false, doing: '', streaming: '', messages: [], question: null, note: null, hands: null, theme: 'dark', calm: false,
};

export type SideAsk =
  | { readonly do: 'hello' | 'bye' | 'new' | 'stop' | 'open' }
  | { readonly do: 'say'; readonly text: string }
  | { readonly do: 'answer'; readonly id: number; readonly allowed: boolean; readonly always?: true };

const LONGEST = 20_000;

/**
 * Checked, though only Victor's own windows can send one: an answer to "may I
 * delete this" is not something to take from a shape that was nearly right.
 */
export function readAsk(value: unknown): SideAsk | null {
  if (typeof value !== 'object' || value === null) return null;
  const ask = value as Record<string, unknown>;
  switch (ask['do']) {
    case 'hello': case 'bye': case 'new': case 'stop': case 'open':
      return { do: ask['do'] };
    case 'say': {
      const text = typeof ask['text'] === 'string' ? ask['text'].trim() : '';
      return text === '' || text.length > LONGEST ? null : { do: 'say', text };
    }
    case 'answer':
      return typeof ask['id'] === 'number' && typeof ask['allowed'] === 'boolean'
        ? { do: 'answer', id: ask['id'], allowed: ask['allowed'], ...(ask['always'] === true ? { always: true as const } : {}) }
        : null;
    default:
      return null;
  }
}
