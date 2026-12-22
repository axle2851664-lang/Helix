import { describe, expect, it } from 'vitest';

import {
  ACCUMULATION_CAP_BYTES,
  HandoffLedger,
  overAccumulationCap,
  PROFILE_KEEPS,
} from '@hx/portable';
import type { HandoffState } from '@hx/portable';

const MB = 1024 ** 2;

function ledgerWith(count: number): HandoffLedger {
  const ledger = new HandoffLedger();
  for (let i = 0; i < count; i += 1) {
    ledger.add({ id: `item-${i}`, kind: 'note', bytes: MB });
  }
  return ledger;
}

describe('nothing is deleted until its arrival is acknowledged', () => {
  /**
   * The function that would have to be wrong for the user to lose data. Every
   * state other than `acknowledged` is excluded by name, so adding a new state
   * cannot quietly make it deletable.
   */
  it('offers nothing but acknowledged items for deletion', () => {
    const ledger = new HandoffLedger();
    ledger.add({ id: 'pending', kind: 'note', bytes: MB });
    ledger.add({ id: 'sent', kind: 'note', bytes: MB });
    ledger.add({ id: 'failed', kind: 'note', bytes: MB });
    ledger.add({ id: 'done', kind: 'note', bytes: MB });

    ledger.markSent('sent');
    ledger.markSent('failed');
    ledger.markFailed('failed');
    ledger.markSent('done');
    ledger.acknowledge('done');

    expect(ledger.wipeable().map((item) => item.id)).toEqual(['done']);
    expect(ledger.remaining().map((item) => item.id).sort()).toEqual(['failed', 'pending', 'sent']);
  });

  /**
   * Sent is not arrived. Collapsing the two is the fabricated success the
   * brief forbids, and it is the single most likely way this design could lose
   * data, so it gets its own test.
   */
  it('does not treat a sent item as a safe item', () => {
    const ledger = ledgerWith(1);
    ledger.markSent('item-0');
    expect(ledger.wipeable()).toEqual([]);
    expect(ledger.summary().complete).toBe(false);
  });

  /**
   * A receipt for something never sent is a bug or a forgery. Either way it is
   * not a reason to delete the user's only copy, so it is ignored rather than
   * believed.
   */
  it('ignores an acknowledgement for an item that was never sent', () => {
    const ledger = ledgerWith(1);
    ledger.acknowledge('item-0');
    expect(ledger.wipeable()).toEqual([]);
  });

  it('ignores an acknowledgement for an item it has never heard of', () => {
    const ledger = ledgerWith(1);
    ledger.acknowledge('not-a-thing');
    expect(ledger.size).toBe(1);
    expect(ledger.wipeable()).toEqual([]);
  });

  /**
   * A failed item cannot be rescued by a late receipt either: once the send is
   * known to have failed, the only honest route is to send it again, which
   * starts from `pending`.
   */
  it('does not let a failed item become deletable on a late receipt', () => {
    const ledger = ledgerWith(1);
    ledger.markSent('item-0');
    ledger.markFailed('item-0');
    ledger.acknowledge('item-0');
    expect(ledger.wipeable()).toEqual([]);
  });

  it('has no method that deletes, only one that says what is safe to delete', () => {
    const ledger = ledgerWith(1);
    const methods = Object.getOwnPropertyNames(Object.getPrototypeOf(ledger));
    expect(methods.filter((name) => /wipe|delete|clear|purge/i.test(name))).toEqual(['wipeable']);
  });
});

describe('what the user is told', () => {
  it('says plainly when the home machine could not be reached at all', () => {
    const ledger = ledgerWith(8);
    const summary = ledger.summary();
    expect(summary.complete).toBe(false);
    expect(summary.remaining).toBe(8);
    expect(summary.wipeableBytes).toBe(0);
    expect(summary.message).toContain('Could not reach the home machine');
    expect(summary.message).toContain('nothing has been cleared');
    // The word that must never appear when it is not true.
    expect(summary.message).not.toMatch(/\bsynced\b|\bdone\b/i);
  });

  it('counts a partial handoff honestly rather than rounding to done', () => {
    const ledger = ledgerWith(12);
    for (let i = 0; i < 4; i += 1) {
      ledger.markSent(`item-${i}`);
      ledger.acknowledge(`item-${i}`);
    }
    const summary = ledger.summary();
    expect(summary.acknowledged).toBe(4);
    expect(summary.remaining).toBe(8);
    expect(summary.complete).toBe(false);
    expect(summary.message).toContain('4 of 12 sent');
    expect(summary.message).toContain('8 stay on the drive');
  });

  it('confirms completion only when every item is home', () => {
    const ledger = ledgerWith(3);
    for (let i = 0; i < 3; i += 1) {
      ledger.markSent(`item-${i}`);
      ledger.acknowledge(`item-${i}`);
    }
    const summary = ledger.summary();
    expect(summary.complete).toBe(true);
    expect(summary.message).toContain('All 3 items are safely home');
    expect(summary.wipeableBytes).toBe(3 * MB);
  });

  it('reads correctly for a single item', () => {
    const ledger = ledgerWith(1);
    ledger.markSent('item-0');
    ledger.acknowledge('item-0');
    expect(ledger.summary().message).toContain('All 1 item is safely home');
  });

  it('treats an empty handoff as complete rather than as a failure', () => {
    const summary = new HandoffLedger().summary();
    expect(summary.complete).toBe(true);
    expect(summary.message).toContain('nothing waiting');
  });

  it('forgets an item only after the caller has deleted it', () => {
    const ledger = ledgerWith(1);
    ledger.markSent('item-0');
    ledger.acknowledge('item-0');
    expect(ledger.wipeable()).toHaveLength(1);
    ledger.forget('item-0');
    expect(ledger.size).toBe(0);
    expect(ledger.summary().complete).toBe(true);
  });
});

describe('what "delete all its data" stops short of', () => {
  /**
   * Wiping preferences, the persona and the keys would reset the application to
   * a stranger on every use, which is not what anyone means by clearing out
   * logs. The distinction is accumulated data against profile.
   *
   * Both keys are asserted separately, because they are separate secrets: one
   * authenticates messages, the other authenticates joining a network, and they
   * are revoked in different places. A change that dropped either would survive
   * a test naming only "the key".
   */
  it('keeps the profile that makes it itself', () => {
    expect(PROFILE_KEEPS).toContain('preferences');
    expect(PROFILE_KEEPS).toContain('persona');
    expect(PROFILE_KEEPS).toContain('link-key');
    expect(PROFILE_KEEPS).toContain('tailnet-key');
    // And nothing that accumulates is on the keep list.
    for (const keep of PROFILE_KEEPS) {
      expect(['log', 'logs', 'history', 'conversations', 'notes']).not.toContain(keep);
    }
  });
});

describe('the cap that stops logs eating the drive', () => {
  it('is small, because a transcript is not a database', () => {
    expect(ACCUMULATION_CAP_BYTES).toBeLessThanOrEqual(512 * MB);
    expect(overAccumulationCap(ACCUMULATION_CAP_BYTES)).toBe(false);
    expect(overAccumulationCap(ACCUMULATION_CAP_BYTES + 1)).toBe(true);
  });

  /**
   * Against the drive budget: the cap has to be a rounding error beside the
   * models, or capping it achieves nothing. 256 MB against 10.3 GB is 2.4%.
   */
  it('is negligible beside the models it shares the drive with', () => {
    const driveUse = 10.3 * 1024 ** 3;
    expect(ACCUMULATION_CAP_BYTES / driveUse).toBeLessThan(0.05);
  });
});

describe('the state machine, exhaustively', () => {
  const states: readonly HandoffState[] = ['pending', 'sent', 'acknowledged', 'failed'];

  it('has exactly one state that permits deletion', () => {
    const permits = states.filter((state) => {
      const ledger = ledgerWith(1);
      if (state === 'sent') ledger.markSent('item-0');
      if (state === 'acknowledged') {
        ledger.markSent('item-0');
        ledger.acknowledge('item-0');
      }
      if (state === 'failed') {
        ledger.markSent('item-0');
        ledger.markFailed('item-0');
      }
      return ledger.wipeable().length === 1;
    });
    expect(permits).toEqual(['acknowledged']);
  });
});
