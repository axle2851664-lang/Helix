/**
 * Working out which model is Mistral Large 4, from what the account serves.
 *
 * WHY THIS IS NOT A CONSTANT. Mistral's documentation confirms Large 4 exists
 * (version 26.10) and does not publish its API id. The dated id it *does*
 * publish for a Large, `mistral-large-2512`, is Large **3**, and sits in the
 * deprecated and retired table. So hard-coding an id here would mean either
 * copying a deprecated one or inventing one that has never been seen.
 *
 * What can be known without guessing is what the account actually lists, which
 * `/v1/models` returns on startup. Mistral dates these ids `YYMM`, so the
 * newest Large the account serves is the newest Large that exists for that
 * account - 2610 sorts above 2512 as a number, and both sort above 2411. That
 * is the pin: not a name this code believes in, but the newest of a family the
 * provider itself named.
 *
 * WHAT IT REFUSES TO DO. It does not reach past the family. If an account
 * lists no `mistral-large-*` at all, this answers null rather than falling
 * back to a medium or a small - a silent downgrade to a cheaper model is
 * exactly the kind of substitution the router exists to report rather than
 * make.
 */

/** A dated Mistral Large, e.g. `mistral-large-2512`. */
const DATED = /^mistral-large-(\d{4})$/;

/** The moving alias, where an account still serves one. */
const ALIAS = 'mistral-large-latest';

export interface PinnedLarge {
  id: string;
  /**
   * How it was chosen, so the interface can say which rather than implying a
   * certainty the id does not carry.
   *
   * 'dated' is the newest `mistral-large-YYMM` the account lists. 'alias' is
   * the moving pointer, used only when no dated id is served - it resolves to
   * whatever Mistral currently calls current, which is right but unverifiable
   * from here.
   */
  how: 'dated' | 'alias';
  /** The YYMM the id carries, for a dated pin. Absent for the alias. */
  version?: number;
}

/**
 * The newest Mistral Large in a live model list, or null.
 *
 * A dated id always wins over the alias: it names exactly one model, where the
 * alias names whichever one Mistral points it at today. Knowing which model
 * answered is worth more than tracking the newest automatically, because a
 * reply that changed because the alias moved is indistinguishable from a reply
 * that changed for any other reason.
 */
export function newestMistralLarge(ids: readonly string[]): PinnedLarge | null {
  let best: PinnedLarge | null = null;

  for (const id of ids) {
    const dated = DATED.exec(id);
    if (!dated) continue;
    const version = Number(dated[1]);
    if (best === null || best.version === undefined || version > best.version) {
      best = { id, how: 'dated', version };
    }
  }

  if (best !== null) return best;
  return ids.includes(ALIAS) ? { id: ALIAS, how: 'alias' } : null;
}

/**
 * Should this selection be re-pinned to the newest Large?
 *
 * Only when the user is already asking for a Mistral Large and the thing they
 * are asking for is not something the account serves - a seeded alias that
 * came from documentation, or a dated id that has since been retired. A model
 * the user chose deliberately and the account still lists is left exactly
 * where it is, because "do not change my model" has to mean something.
 */
export function shouldRepin(selected: string, served: readonly string[]): boolean {
  if (served.includes(selected)) return false;
  return selected === ALIAS || DATED.test(selected);
}

/**
 * What to do with the model the person chose, given what the account serves.
 *
 * Pulled out of the kernel so it can be tested. The kernel's copy of this
 * decision sat inside a long startup function that boots a whole
 * application, which meant the one branch that matters most - the chosen
 * model is not on the account - had no test and, for a while, no code.
 */
export type PinDecision =
  /** The account serves it. Pin it and say nothing. */
  | { kind: 'chosen' }
  /** A stale Mistral Large selection, rescued to the newest one served. */
  | { kind: 'repin'; id: string }
  /** Asking for a Large the account does not serve at all. */
  | { kind: 'no-large' }
  /** The chosen model is not served, but another Mistral chat model is. */
  | { kind: 'fallback'; id: string }
  /** The chosen model is not served and nothing usable is. */
  | { kind: 'unavailable' };

/**
 * What to fall back to, best first.
 *
 * The ids Victor knows how to price and describe, in the order it would
 * pick them. Anything outside this list is a guess about a model nobody
 * has looked at, so the list is preferred over the account's own order.
 */
const PREFERRED: readonly string[] = ['mistral-5-flash', 'mistral-5-nano', 'mistral-large-4-0'];

/**
 * Served ids that are not chat models and must never be pinned as the
 * brain. Answering through an embedding or moderation endpoint fails in a
 * way that reads like Victor being broken rather than mis-pointed.
 */
const NOT_A_BRAIN = /embed|moderation|ocr|rerank|transcrib|voxtral/i;

/** The best Mistral chat model the account actually serves, if any. */
export function bestServedMistral(served: readonly string[]): string | null {
  for (const id of PREFERRED) {
    if (served.includes(id)) return id;
  }

  const large = newestMistralLarge(served);
  if (large) return large.id;

  // Anything else the account lists that is plausibly a chat model. Sorted
  // so the choice is the same on every start rather than however the API
  // happened to order its response.
  const rest = served
    .filter((id) => /^(mistral|magistral|ministral|codestral|devstral|pixtral)/i.test(id))
    .filter((id) => !NOT_A_BRAIN.test(id))
    .sort();
  return rest[0] ?? null;
}

export function pinDecision(selected: string, served: readonly string[]): PinDecision {
  if (served.includes(selected)) return { kind: 'chosen' };

  if (shouldRepin(selected, served)) {
    const pinned = newestMistralLarge(served);
    return pinned ? { kind: 'repin', id: pinned.id } : { kind: 'no-large' };
  }

  /*
    Everything else. `shouldRepin` rescues only a Mistral *Large*
    selection, which was the whole story while the default was
    `mistral-large-latest`. The default is now `mistral-5-flash` - a
    public preview, and preview access is not automatic - so this branch
    is reachable in ordinary use, and it is the one where Victor would
    otherwise answer on some other model without a word.
  */
  const fallback = bestServedMistral(served);
  return fallback === null ? { kind: 'unavailable' } : { kind: 'fallback', id: fallback };
}
