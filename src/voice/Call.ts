import { toUserMessage } from '../core/VictorError.js';
import type { ConsentQueue, ConsentRequest } from '../ui/consent/ConsentQueue.js';
import { endsTheCall } from './goodbye.js';
import type { VoiceManager } from './VoiceManager.js';

/**
 * A call with Victor: tap the sphere, talk, tap again.
 *
 * EVERYTHING HAPPENS OUT LOUD. The sphere is all there may be to see, so what
 * he would put in a window he says instead, his questions most of all. One he
 * is waiting on is asked and answered by voice, and no window opens for it.
 *
 * NOTHING IS TAKEN FOR A YES THAT IS NOT ONE. A question asked here can be
 * "send this?". He takes a plain yes, asks once more if he is not sure what he
 * heard, and after that it is no. Hanging up is no as well.
 *
 * IT ENDS WHEN IT ENDS. A reply still being worked out when the person hangs
 * up is written down and not spoken into the room.
 */
export interface CallOptions {
  readonly voice: Pick<VoiceManager, 'inputBlocker' | 'outputBlocker' | 'beginSession' | 'endSession' | 'sessionOpen' | 'listen' | 'speak' | 'stopSpeaking' | 'snapshot'>;
  /** Carry out what was said and say the reply, unless it is no longer wanted. */
  readonly send: (text: string, spoken: { ready: () => Promise<void>; wanted: () => boolean }) => Promise<void>;
  readonly questions: Pick<ConsentQueue, 'current' | 'subscribe' | 'answer'>;
  readonly oneTurn: () => boolean;
  /** Something the person has to know that cannot be said aloud. */
  readonly notice: (message: string) => void;
  /** Said when he starts and stops being on a call. */
  readonly changed?: (live: boolean) => void;
  readonly later?: (work: () => void, ms: number) => () => void;
}

/** How long to think in silence before saying that he is. */
export const QUIET_MS = 2_500;

export class Call {
  readonly #options: CallOptions;
  /** Bumped by every start and end, so an old loop knows it is over. */
  #run = 0;
  #live = false;
  /** Which call is putting a question, or null. */
  #asking: number | null = null;
  /** While the person is talking. A question waits until they have finished. */
  #hearing = false;
  /** The last thing said here, so the next does not talk over it. */
  #saying: Promise<void> = Promise.resolve();

  constructor(options: CallOptions) {
    this.#options = options;
  }

  get live(): boolean {
    return this.#live;
  }

  /** The sphere was tapped: pick up, or hang up. */
  toggle(): Promise<void> {
    if (this.#live) {
      this.end();
      return Promise.resolve();
    }
    return this.#start();
  }

  /**
   * Hang up. `keepQuestion` leaves one that is waiting for somewhere else to
   * show, which is what happens when the side chat takes over.
   */
  end(options: { keepQuestion?: boolean } = {}): void {
    if (!this.#live) return;
    const { voice, questions } = this.#options;
    this.#run += 1;
    this.#set(false);
    voice.endSession();
    voice.stopSpeaking();
    if (options.keepQuestion !== true && questions.current !== null) questions.answer(questions.current.id, false);
  }

  #set(live: boolean): void {
    if (this.#live === live) return;
    this.#live = live;
    this.#options.changed?.(live);
  }

  async #say(text: string): Promise<void> {
    const before = this.#saying;
    this.#saying = (async () => {
      await before.catch(() => undefined);
      await this.#options.voice.speak(text);
    })();
    await this.#saying;
  }

  async #start(): Promise<void> {
    const { voice, questions, notice } = this.#options;
    const blocker = voice.inputBlocker();
    if (blocker !== null) return notice(blocker);

    // Said at the start: with nothing able to speak, every reply is only
    // written down, and that looks exactly like being ignored.
    const mute = voice.outputBlocker();
    if (mute !== null) notice(`I can hear you, but I cannot speak. ${mute}`);

    const run = ++this.#run;
    const on = () => this.#live && run === this.#run && voice.sessionOpen;
    this.#hearing = false;
    this.#set(true);
    voice.beginSession();
    const stop = questions.subscribe(() => void this.#ask(run, on));
    /** Two empty turns in a row end the call; one is just a pause. */
    let empty = 0;

    try {
      // Something may have been waiting for somebody to ask.
      await this.#ask(run, on);
      while (on()) {
        this.#hearing = true;
        const heard = (await voice.listen().finally(() => { if (run === this.#run) this.#hearing = false; })).trim();
        if (!on()) break;

        if (heard === '') {
          // Empty both for silence and for a failed transcription, and only
          // the error tells a rejected key from somebody thinking.
          if (voice.snapshot.error !== null) {
            notice(voice.snapshot.error);
            break;
          }
          if (questions.current !== null) {
            await this.#ask(run, on);
            continue;
          }
          empty += 1;
          if (empty < 2) continue;
          notice('I did not hear anything, so I hung up.');
          break;
        }
        empty = 0;

        // One that came up while they were talking goes first.
        await this.#ask(run, on);
        if (!on()) break;
        await this.#turn(heard, on);
        if (!on()) break;
        // The reply was meant to be heard. Read now, because listening again
        // clears it, which is how a rejected key came to look like silence.
        if (voice.snapshot.error !== null) notice(voice.snapshot.error);
        if (this.#options.oneTurn() || endsTheCall(heard)) break;
      }
    } catch (error) {
      if (run === this.#run) notice(toUserMessage(error));
    } finally {
      stop();
      if (run === this.#run) {
        this.#set(false);
        // The microphone goes with it, whichever way the call ended.
        voice.endSession();
      }
    }
  }

  async #turn(heard: string, on: () => boolean): Promise<void> {
    const later = this.#options.later ?? ((work, ms) => {
      const timer = setTimeout(work, ms);
      return () => clearTimeout(timer);
    });
    // Silence on a call is somebody who has gone.
    const quiet = later(() => {
      if (on() && this.#asking === null) void this.#say('One moment.').catch(() => undefined);
    }, QUIET_MS);
    try {
      await this.#options.send(heard, {
        ready: async () => {
          quiet();
          await this.#saying.catch(() => undefined);
        },
        wanted: on,
      });
    } finally {
      quiet();
    }
  }

  /** Put whatever he is waiting on to the person, aloud, one at a time. */
  async #ask(run: number, on: () => boolean): Promise<void> {
    const { voice, questions, notice } = this.#options;
    if (this.#asking === run || this.#hearing || !on()) return;
    this.#asking = run;
    try {
      for (let question = questions.current; question !== null && on(); question = questions.current) {
        const { id } = question;
        const open = () => on() && questions.current?.id === id;
        await this.#say(aloud(question));
        // A yes to something that was never heard is not a yes. If it could
        // not be said, it is shown.
        if (open() && (voice.outputBlocker() !== null || voice.snapshot.error !== null)) notice(aloud(question));
        for (let attempt = 0; attempt < 2 && open(); attempt += 1) {
          if (attempt > 0) await this.#say('Yes, or no?');
          if (!open()) break;
          const heard = await voice.listen();
          if (!open()) break;
          if (voice.snapshot.error !== null) notice(voice.snapshot.error);
          const answer = readApproval(heard, question.alwaysLabel !== null);
          if (answer !== null) questions.answer(id, answer.allowed, answer.always);
        }
        if (open()) questions.answer(id, false);
      }
    } catch (error) {
      // No microphone, so no answer, so no.
      if (run === this.#run) {
        notice(toUserMessage(error));
        this.end();
      }
    } finally {
      if (this.#asking === run) this.#asking = null;
    }
    // Escape closes the microphone from outside. He is waiting on an answer
    // nobody can now give, so the call is over rather than stuck.
    if (this.#live && run === this.#run && !voice.sessionOpen) this.end();
  }
}

/** A question as he would put it to somebody on the telephone. */
export function aloud(question: ConsentRequest): string {
  if (question.kind === 'permission') {
    return `I need your permission to ${question.title.charAt(0).toLowerCase()}${question.title.slice(1)}. Shall I?`;
  }
  const said = question.detail.split(/(?<=[.!?])\s+(?=[A-Z])/);
  const what = said.slice(0, question.alwaysLabel === null ? 3 : 1).join(' ');
  return `${what}${question.note === null ? '' : ` ${question.note}`} Shall I?${question.alwaysLabel === null ? '' : ' You can say yes, and stop asking.'}`;
}

const YES = /^(?:yes|yeah|yep|yup|sure|ok|okay|please do|do it|go ahead|go for it|confirm|confirmed|absolutely|definitely|of course)\b/;
const NO = /\b(?:no|nope|nah|not|don'?t|do not|cancel|stop|wait|never ?mind|leave it|hold on)\b/;
const FOR_GOOD = /\b(?:and )?(?:stop asking(?: me)?|don'?t ask(?: me)?(?: again)?|always(?: allow(?: it)?)?)\b/;
const FILLER = /\b(?:yes|yeah|yep|yup|sure|ok|okay|please|do|it|that|go|ahead|for|confirm|confirmed|absolutely|definitely|of|course|thanks|thank|you|victor|sir|send|now|and)\b/g;

/**
 * Yes, no, or could not tell.
 *
 * Any word of refusal makes it a no, wherever it comes. A yes has to be the
 * whole of what was said, because "yes, and tell her I am running late" is
 * more than an answer and only part of it was asked about.
 */
export function readApproval(heard: string, mayBeForGood = false): { allowed: boolean; always: boolean } | null {
  let said = heard.toLowerCase().replace(/[\u2019]/g, "'").replace(/[^a-z' ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const always = mayBeForGood && FOR_GOOD.test(said);
  if (always) said = said.replace(FOR_GOOD, ' ').trim() || 'yes';
  if (said === '') return null;
  if (NO.test(said)) return { allowed: false, always: false };
  if (!YES.test(said) || said.replace(FILLER, '').trim() !== '') return null;
  return { allowed: true, always };
}
