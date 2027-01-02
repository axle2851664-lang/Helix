import { describe, expect, it } from 'vitest';

import { LINK_SCOPES } from './envelope.js';
import { authorise } from './authorise.js';
import { standingGrantFor, TicketBook, TICKET_LIFETIME_MS } from './policy.js';
import type { PullTicket, TicketDecision, TicketRefusal } from './policy.js';

const NOW = 1_700_000_000_000;

/**
 * The refusal reason, having first asserted there is one.
 *
 * `TicketDecision` is a union and `reason` lives only on the refusing arm, so
 * reading it directly does not compile. Asserting the arm before reading it is
 * not ceremony: a test that read `reason` off a granted decision would be
 * comparing `undefined` to `undefined` and passing for the wrong reason.
 */
function refusalOf(decision: TicketDecision): TicketRefusal {
  expect(decision.granted).toBe(false);
  if (decision.granted) throw new Error('unreachable: asserted above');
  return decision.reason;
}

function ticket(over: Partial<PullTicket> = {}): PullTicket {
  return {
    scope: 'notes.read',
    item: 'note-42',
    expires: NOW + TICKET_LIFETIME_MS,
    id: 'ticket-1',
    ...over,
  };
}

describe('the standing grants are asymmetric by construction', () => {
  /**
   * The requirement, in the user's words: the portable side shares its notes
   * with the host, and the host shares nothing back. These two tests are the
   * whole of it, and they are written against the grants rather than against
   * any code that uses them, because a grant that is empty cannot be misused
   * by code that is wrong.
   */
  it('lets the portable side write notes to the host', () => {
    const atHost = standingGrantFor('victor', () => true);
    expect(authorise('notes.write', atHost).granted).toBe(true);
  });

  it('gives the host no standing permission on the portable side at all', () => {
    const atPortable = standingGrantFor('axum', () => true);
    expect(atPortable.size).toBe(0);
    for (const scope of LINK_SCOPES) {
      expect(authorise(scope, atPortable).granted).toBe(false);
    }
  });

  /**
   * Not `notes.read`, and this is the test that keeps it that way.
   *
   * Granting read "so it is there if needed" is exactly the standing
   * permission the design exists to avoid: it is invisible when unused and
   * total when used.
   */
  it('does not let the portable side read the host notes it writes to', () => {
    const atHost = standingGrantFor('victor', () => true);
    expect(authorise('notes.read', atHost).granted).toBe(false);
    expect(authorise('memory.read', atHost).granted).toBe(false);
    expect(authorise('settings.read', atHost).granted).toBe(false);
  });

  it('is a copy, so the caller cannot widen the stored policy', () => {
    const first = standingGrantFor('victor', () => true) as Set<string>;
    // Even if a caller mutates what it was handed, the next read is unchanged.
    try {
      first.add('memory.read');
    } catch {
      // A frozen or readonly set is just as good an answer.
    }
    expect(authorise('memory.read', standingGrantFor('victor', () => true)).granted).toBe(false);
  });
});

describe('the exception: one specific thing, because a person asked', () => {
  it('authorises exactly the item it was issued for', () => {
    const book = new TicketBook();
    book.issue(ticket());
    expect(book.redeem('ticket-1', 'notes.read', 'note-42', NOW)).toEqual({ granted: true });
  });

  it('will not answer a request for a different item', () => {
    const book = new TicketBook();
    book.issue(ticket());
    expect(book.redeem('ticket-1', 'notes.read', 'note-43', NOW)).toEqual({
      granted: false,
      reason: 'wrong-item',
    });
  });

  it('will not answer a different kind of request', () => {
    const book = new TicketBook();
    book.issue(ticket());
    expect(book.redeem('ticket-1', 'memory.read', 'note-42', NOW)).toEqual({
      granted: false,
      reason: 'wrong-scope',
    });
  });

  it('can be used once', () => {
    const book = new TicketBook();
    book.issue(ticket());
    expect(book.redeem('ticket-1', 'notes.read', 'note-42', NOW).granted).toBe(true);
    expect(book.redeem('ticket-1', 'notes.read', 'note-42', NOW)).toEqual({
      granted: false,
      reason: 'already-used',
    });
  });

  it('stops working when it expires', () => {
    const book = new TicketBook();
    book.issue(ticket());
    const after = NOW + TICKET_LIFETIME_MS;
    expect(book.redeem('ticket-1', 'notes.read', 'note-42', after)).toEqual({
      granted: false,
      reason: 'expired',
    });
  });

  /**
   * A wrong guess must not spend the ticket.
   *
   * Otherwise anyone able to send one request could cancel a person's
   * authorisation by guessing wrongly at what it was for — a denial of service
   * that costs the attacker one message and the person their whole request.
   */
  it('is not spent by a request it does not cover', () => {
    const book = new TicketBook();
    book.issue(ticket());
    expect(book.redeem('ticket-1', 'notes.read', 'note-99', NOW).granted).toBe(false);
    expect(book.redeem('ticket-1', 'notes.read', 'note-42', NOW).granted).toBe(true);
  });

  it('distinguishes a ticket it never had from one already spent', () => {
    const book = new TicketBook();
    book.issue(ticket());
    book.redeem('ticket-1', 'notes.read', 'note-42', NOW);
    expect(refusalOf(book.redeem('ticket-1', 'notes.read', 'note-42', NOW))).toBe('already-used');
    expect(refusalOf(book.redeem('never-issued', 'notes.read', 'note-42', NOW))).toBe('unknown-ticket');
  });

  it('refuses to issue the same id twice', () => {
    const book = new TicketBook();
    book.issue(ticket());
    expect(() => book.issue(ticket())).toThrow('already been issued');
    // Including after it has been spent, so an id is never reusable.
    book.redeem('ticket-1', 'notes.read', 'note-42', NOW);
    expect(() => book.issue(ticket())).toThrow('already been issued');
  });

  it('forgets expired tickets when asked to tidy up', () => {
    const book = new TicketBook();
    book.issue(ticket({ id: 'a' }));
    book.issue(ticket({ id: 'b', expires: NOW + 1000 }));
    expect(book.openCount).toBe(2);
    book.prune(NOW + 2000);
    expect(book.openCount).toBe(1);
    // And a pruned one reads as expired rather than as never having existed.
    expect(refusalOf(book.redeem('b', 'notes.read', 'note-42', NOW + 2000))).toBe('already-used');
  });

  /**
   * A ticket names one thing. It is not allowed to name a shape of things.
   *
   * There is nothing in the type that prevents a caller passing `*` as the
   * item, so this test records the intent and the comparison that enforces it:
   * a wildcard is compared literally and therefore matches only an item
   * literally called `*`, which is to say nothing.
   */
  it('treats a wildcard as a literal, so it matches nothing', () => {
    const book = new TicketBook();
    book.issue(ticket({ item: '*' }));
    expect(refusalOf(book.redeem('ticket-1', 'notes.read', 'note-42', NOW))).toBe('wrong-item');
  });
});

describe('depositing conversations, granted deliberately', () => {
  /**
   * Granted by the decision of the person who owns both sides, after being
   * shown that Exit could not hand conversations over without it. The history
   * is worth keeping in the test: the scope was asked for, refused by
   * default, and then granted on purpose.
   */
  it('lets the portable side deposit conversations on the host', () => {
    expect(LINK_SCOPES).toContain('memory.write');
    expect(authorise('memory.write', standingGrantFor('victor', () => true)).granted).toBe(true);
  });

  it('still lets notes through', () => {
    expect(authorise('notes.write', standingGrantFor('victor', () => true)).granted).toBe(true);
  });

  /**
   * Both granted scopes are deposits. Neither lets the portable side *take*
   * anything, and this is the test that keeps that true: adding a read scope
   * to the host's standing grant would have to break this line first.
   */
  it('grants only deposits, never a read', () => {
    const atHost = standingGrantFor('victor', () => true);
    for (const scope of LINK_SCOPES) {
      if (scope === 'notes.write' || scope === 'memory.write') continue;
      expect(authorise(scope, atHost).granted).toBe(false);
    }
    expect(authorise('memory.read', atHost).granted).toBe(false);
    expect(authorise('notes.read', atHost).granted).toBe(false);
  });

  /** The portable side still accepts nothing at all, including this. */
  it('grants the host nothing on the portable side', () => {
    expect(authorise('memory.write', standingGrantFor('axum', () => true)).granted).toBe(false);
    expect(standingGrantFor('axum', () => true).size).toBe(0);
  });
});
