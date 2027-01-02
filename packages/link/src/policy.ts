import type { LinkIdentity, LinkScope } from './envelope.js';
import type { ScopeGrant } from './authorise.js';
import { NO_SCOPES } from './authorise.js';

/**
 * Which side may ask what of the other.
 *
 * The link is deliberately **asymmetric**, and this file is where that is
 * stated once rather than left to whoever wires it up. The requirement, in the
 * user's own correction: the portable side shares its notes with the host side
 * every time it is used, and the host side shares nothing back — except
 * specific things asked for, one at a time.
 *
 * A symmetric grant could express that too, by being configured carefully. The
 * reason it is structure instead of configuration is that a configuration can
 * be wrong, and the failure mode here is silent: a host that could read the
 * portable side's notes would do so without anything looking broken. An empty
 * set that has to be deliberately overridden fails the other way.
 *
 * A note on the phrasing, because it matters to what was built: a **shared**
 * notepad and a **one-way** flow cannot both be true. What is built here is a
 * mirror — the portable side's notes are copied up and the host keeps them,
 * which makes the host the complete archive and the portable side a partial
 * one. Two consequences fall straight out and are documented rather than
 * discovered: a note made on the host does not appear on the drive, and a note
 * made on a borrowed machine does end up on the host.
 */

/**
 * Standing grants, by the side that holds them.
 *
 * A grant is held by the *receiver*: it is the answer to "what will I accept
 * being asked of me", which only the receiving side can answer. So this is
 * keyed by recipient, not by sender.
 */
// The keys are quoted because they are wire values, not field names: these
// are the two identities the protocol addresses, and the source-hygiene scan
// permits them in this package only in that exact form. A bare `victor:` reads
// as a product name in shared code and is refused, which is the scan working.
const STANDING: Readonly<Record<LinkIdentity, readonly LinkScope[]>> = {
  /**
   * The host side accepts notes and conversations being deposited on it.
   *
   * `memory.write` was added by the decision of the person who owns both
   * sides, after being shown that Exit could not hand conversations over
   * without it. That is the right way for this list to grow: asked for,
   * refused by default, and granted deliberately — not widened by whoever was
   * implementing the feature that wanted it.
   *
   * The two scopes are both **deposits**, and the shape of that matters more
   * than the count. Each says "I will accept this being put here". Neither
   * lets the portable side take anything:
   *
   * - Not `notes.read`. The portable side has no business reading the host's
   *   notes, and granting it "so it is there if needed" is exactly the
   *   standing permission this design exists to avoid.
   * - Not `memory.read`. Writing a conversation to the host is a different
   *   act from reading the host's memory, and granting one has never implied
   *   the other.
   *
   * So the link remains one-directional by default: things arrive here, and
   * nothing leaves on a standing permission.
   */
  'victor': ['notes.write', 'memory.write'],

  /**
   * The portable side accepts nothing at all.
   *
   * Empty, and empty on purpose. This is the whole of "Victor does not share
   * anything back". Anything the host sends unasked is refused by a side that
   * has granted nothing, which is a stronger guarantee than a host that has
   * been politely configured not to send.
   */
  'axum': [],
};

/**
 * Whether the person has left a category switched on.
 *
 * Required, with no default, because the whole value of the next function is
 * that the answer is asked for rather than assumed. A default of "yes to
 * everything" would make a forgotten call site silently permissive, which is
 * the failure this file already argues against.
 */
export type ScopeAllowed = (scope: LinkScope) => boolean;

/**
 * The standing grant a side holds for everything arriving at it, narrowed by
 * what the person has actually left switched on.
 *
 * The intersection only ever subtracts, and that is the point. The standing
 * list above is the ceiling: it is reasoned about in one place, reviewed as
 * structure, and a setting cannot raise it. So a switch can stop notes
 * arriving, and no switch, bug, or corrupted settings file can let the other
 * side start *reading* — `notes.read` is not in the list, so there is nothing
 * for a permissive answer to turn on.
 *
 * This is what keeps the argument at the top of the file true while still
 * giving the person control. Configuration that can only narrow a reviewed
 * maximum is a different thing from configuration that decides the maximum,
 * and only the second one can be wrong in the silent direction.
 */
export function standingGrantFor(recipient: LinkIdentity, allowed: ScopeAllowed): ScopeGrant {
  const scopes = STANDING[recipient].filter((scope) => allowed(scope));
  return scopes.length === 0 ? NO_SCOPES : new Set(scopes);
}

/**
 * The exception, made narrow on purpose: "unless specific things that I ask".
 *
 * A standing scope is the wrong shape for this. A scope says "this kind of
 * thing is allowed from now on"; what was asked for is "this one thing, now,
 * because I said so". Those differ in every way that matters — a scope cannot
 * be spent, does not name what it covers, and outlives the reason it was
 * granted.
 *
 * So a ticket: issued by a person's action, naming exactly one item, valid
 * briefly, and usable once. It authorises a single answer and then it is gone.
 * This is the same shape as the per-draft confirmation in
 * `src/outbound/outbound.ts`, for the same reason: the authorisation lives
 * with the person, not with the channel.
 */
export interface PullTicket {
  /** The scope this ticket authorises, for one use. */
  readonly scope: LinkScope;
  /**
   * The single item it covers — a note id, a file path.
   *
   * Required, and not allowed to be a pattern or a wildcard. "Specific things
   * that I ask" is a list of things, not a shape that matches things; a
   * pattern is a standing grant wearing a ticket's clothes.
   */
  readonly item: string;
  /** Unix milliseconds when it stops being valid. */
  readonly expires: number;
  /** Unique, so a spent ticket can be recognised. */
  readonly id: string;
}

export type TicketRefusal =
  | 'unknown-ticket'
  | 'already-used'
  | 'expired'
  | 'wrong-scope'
  | 'wrong-item';

export type TicketDecision = { granted: true } | { granted: false; reason: TicketRefusal };

/**
 * Tickets issued and not yet spent.
 *
 * Deliberately not a general store: it holds unspent tickets, forgets spent
 * ones, and has no way to look one up by anything but its id. There is no
 * "list the tickets" method because a caller that wanted one would be building
 * something a ticket is meant to prevent.
 */
export class TicketBook {
  readonly #open = new Map<string, PullTicket>();
  /** Ids already spent, kept so a replay is `already-used`, not `unknown`. */
  readonly #spent = new Set<string>();

  /**
   * Record a ticket a person has just authorised.
   *
   * Issuing the same id twice is a programming error rather than an attack,
   * and is refused loudly so it is found in a test rather than in the field.
   */
  issue(ticket: PullTicket): void {
    if (this.#open.has(ticket.id) || this.#spent.has(ticket.id)) {
      throw new Error(`A ticket with id ${ticket.id} has already been issued.`);
    }
    this.#open.set(ticket.id, ticket);
  }

  /**
   * Spend a ticket against the request it is supposed to cover.
   *
   * Checked and spent in one call, for the same reason `ReplayMemory.admit`
   * is: between a check and a spend, a second request can use the same ticket.
   *
   * The scope and item are compared rather than trusted, because the request
   * arrives over the link and the ticket does not. A ticket for one note must
   * not answer a request for another, however well signed that request is.
   */
  redeem(id: string, scope: LinkScope, item: string, now: number): TicketDecision {
    if (this.#spent.has(id)) return { granted: false, reason: 'already-used' };

    const ticket = this.#open.get(id);
    if (!ticket) return { granted: false, reason: 'unknown-ticket' };

    // Expiry is checked before the match, so a stale ticket reads as expired
    // rather than as a mismatch — the two call for different responses from a
    // person, one being "ask again" and the other "that is not what you asked
    // for".
    if (now >= ticket.expires) {
      this.#open.delete(id);
      this.#spent.add(id);
      return { granted: false, reason: 'expired' };
    }

    if (ticket.scope !== scope) return { granted: false, reason: 'wrong-scope' };
    if (ticket.item !== item) return { granted: false, reason: 'wrong-item' };

    // Spent only on success. A mismatched request must not consume the ticket,
    // or anyone able to send one request could cancel a person's authorisation
    // by guessing wrongly at what it was for.
    this.#open.delete(id);
    this.#spent.add(id);
    return { granted: true };
  }

  /** Drop tickets that have expired. Housekeeping, not a security boundary. */
  prune(now: number): void {
    for (const [id, ticket] of this.#open) {
      if (now >= ticket.expires) {
        this.#open.delete(id);
        this.#spent.add(id);
      }
    }
  }

  get openCount(): number {
    return this.#open.size;
  }
}

/**
 * How long a ticket lasts.
 *
 * Long enough for a person to finish the sentence they were saying and the
 * request to cross the link; short enough that one forgotten on screen is not
 * an open door. Five minutes, which is the same order as the confirmation
 * windows elsewhere in this project.
 */
export const TICKET_LIFETIME_MS = 5 * 60_000;
