type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>;
/** As soon as somebody begins to type, or to talk. */
const LINE_MS = 75_000;
const WINDOW_MS = 150_000;
/** The beginning of something that may have to be looked up. */
const MAY_BE_LOOKED_UP = /\b(?:who|what|when|where|which|how (?:much|many|old|tall|long|far|is|are)|is|are|latest|news|price|cost|score|search|look (?:up|for)|google|find|best|reviews?)\b/i;

/**
 * Getting ready while a question is still being typed.
 *
 * To open the line to the model takes a few trips there and back, and to make a window to
 * search in takes as long as a search does. Both used to begin when the question was
 * already asked. Nothing goes out with either: the line is opened with no key and no words,
 * and the window has nothing in it.
 */
export class Ready {
  #line = -Infinity;
  #window = -Infinity;
  readonly #options: { readonly invoke: Invoke | null; /** The service that will be asked. Null when it is a model on this computer. */ readonly service: () => string | null; /** His own window is what he searches with. */ readonly searches: () => boolean; /** Not now: a game is being played. */ readonly still: () => boolean; readonly now: () => number };
  constructor(options: { readonly invoke: Invoke | null; readonly service: () => string | null; readonly searches: () => boolean; readonly still?: () => boolean; readonly now?: () => number }) { this.#options = { still: () => false, now: () => Date.now(), ...options }; }
  /** `text` as far as it has been typed. On a call there is none yet, and anything may be asked. */
  for(text: string | null): void {
    const { invoke, service, searches, still, now } = this.#options;
    if (invoke === null || (text !== null && text.trim() === '') || still()) return;
    const to = service();
    if (to !== null && now() - this.#line > LINE_MS) { this.#line = now(); void invoke('inference_warm', { provider: to }).catch(() => undefined); }
    if (searches() && now() - this.#window > WINDOW_MS && (text === null || (text.trim().length > 5 && MAY_BE_LOOKED_UP.test(text)))) { this.#window = now(); void invoke('browser_warm').catch(() => undefined); }
  }
}
