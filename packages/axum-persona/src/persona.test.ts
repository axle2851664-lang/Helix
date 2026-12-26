import { describe, expect, it } from 'vitest';

import {
  ADDRESS_FORMS,
  AXUM_ADDRESS_RATE,
  AXUM_SYSTEM_PROMPT,
  AXUM_VOCABULARY,
  axumRegister,
} from '@hx/axum-persona';

/**
 * Every bad reply below is the shape a small model actually produces when told
 * to be "professional, efficient and naturally conversational". The point of
 * this suite is that AXUM's register catches the *service-desk* failure, which
 * is its own, and which the other assistant's list would not catch at all.
 */
describe('the eager service desk, which is how this voice goes wrong', () => {
  const eager: ReadonlyArray<readonly [string, string]> = [
    ["Absolutely! The ferry leaves at 06:40.", 'The ferry leaves at 06:40.'],
    ["Certainly, the ferry leaves at 06:40.", 'The ferry leaves at 06:40.'],
    ["Of course! The ferry leaves at 06:40.", 'The ferry leaves at 06:40.'],
    ["Sure thing. The ferry leaves at 06:40.", 'The ferry leaves at 06:40.'],
    ["No problem! The ferry leaves at 06:40.", 'The ferry leaves at 06:40.'],
    ["Great question! The ferry leaves at 06:40.", 'The ferry leaves at 06:40.'],
    ["I'd be happy to help. The ferry leaves at 06:40.", 'The ferry leaves at 06:40.'],
  ];

  for (const [bad, good] of eager) {
    it(`repairs ${JSON.stringify(bad.split('.')[0])}`, () => {
      const repaired = axumRegister.repair(bad);
      expect(repaired.text).toBe(good);
      expect(repaired.findings.length).toBeGreaterThan(0);
    });
  }

  it('strips the trailing offer of more service', () => {
    const cases = [
      'The ferry leaves at 06:40. Let me know if you need anything else.',
      'The ferry leaves at 06:40. Hope that helps!',
      "The ferry leaves at 06:40. I'm here if you need anything.",
      'The ferry leaves at 06:40. Ready when you are.',
      'The ferry leaves at 06:40. Just say the word, boss.',
    ];
    for (const text of cases) {
      expect(axumRegister.repair(text).text).toBe('The ferry leaves at 06:40.');
    }
  });

  it('removes exclamation-mark enthusiasm without removing the answer', () => {
    const repaired = axumRegister.repair(
      "Great question! I'd be happy to help. The drive must be exFAT. Hope that helps!",
    );
    expect(repaired.text).toContain('exFAT');
    expect(repaired.text).not.toMatch(/great question|happy to help|hope that helps/i);
  });

  it('removes emoji', () => {
    expect(axumRegister.repair('The drive is ready 🎉').text).toBe('The drive is ready');
  });

  it('replaces over-familiar address rather than deleting it', () => {
    expect(axumRegister.repair('That is done, buddy.').text).toBe('That is done, boss.');
    expect(axumRegister.repair('Afternoon, my friend.').text).toBe('Afternoon, sir.');
  });

  it('removes the model talking about being a model', () => {
    const repaired = axumRegister.repair(
      'As an AI assistant, I cannot access that. The file is on the drive.',
    );
    expect(repaired.text).toBe('The file is on the drive.');
  });
});

describe('what it must not touch', () => {
  /**
   * The whole risk of a list like this. "Feel free" and "let me know" appear in
   * the flourish and tag lists, and a pattern loose enough to catch every
   * pleasantry deletes the sentence where the assistant offers to do a specific
   * thing — which is the most useful sentence in the reply.
   */
  it('leaves a genuine mid-reply offer of specific help alone', () => {
    for (const text of [
      'I can also check the ferry times if that would help.',
      'Let me know which of the two you want and I will copy it across.',
      'The drive is full. I can clear the old logs if you want the room.',
    ]) {
      expect(axumRegister.repair(text).text).toBe(text);
    }
  });

  it('leaves an ordinary reply completely alone', () => {
    for (const text of [
      'The ferry leaves at 06:40 from the north quay.',
      'Three of the four fit. The fourth needs more memory than this machine has.',
      "I don't know. The drive's own label would say.",
    ]) {
      const repaired = axumRegister.repair(text);
      expect(repaired.text).toBe(text);
      expect(repaired.findings).toEqual([]);
    }
  });

  /**
   * "Sure" is an opener on the list and also an ordinary English word. Stripping
   * it mid-sentence would change what was said, which is the one thing a
   * personality layer may never do.
   */
  it('does not strip an opener word used in the middle of a sentence', () => {
    const text = 'I am not sure the drive is formatted correctly.';
    expect(axumRegister.repair(text).text).toBe(text);
  });

  it('does not capitalise a filename left at the front of a reply', () => {
    expect(axumRegister.repair('Certainly, report-q3.pdf is on the drive.').text).toBe(
      'report-q3.pdf is on the drive.',
    );
  });

  /**
   * A reply that is nothing but fault has no repair, only a reply that should
   * not have been sent. Returning an empty string would turn a bad answer into
   * no answer.
   */
  it('keeps a reply that is entirely fault rather than emptying it', () => {
    const repaired = axumRegister.repair('Absolutely!');
    expect(repaired.text).toBe('Absolutely!');
    expect(repaired.wholesale).toBe(true);
    expect(repaired.findings.length).toBeGreaterThan(0);
  });
});

describe('the address', () => {
  it('collapses a repeated address to the first occurrence', () => {
    const repaired = axumRegister.repair('Yes, sir. The drive is ready, sir.');
    expect(repaired.text).toBe('Yes, sir. The drive is ready.');
    expect(repaired.findings.some((f) => f.fault === 'address-repeat')).toBe(true);
  });

  it('removes the address entirely when the cadence says not now', () => {
    const repaired = axumRegister.repair('The drive is ready, boss.', { allowAddress: false });
    expect(repaired.text).toBe('The drive is ready.');
    expect(repaired.findings.some((f) => f.fault === 'address-rate')).toBe(true);
  });

  it('recognises both forms, or the other would slip past every rule', () => {
    for (const form of ADDRESS_FORMS) {
      expect(axumRegister.carriesAddress(`The drive is ready, ${form}.`)).toBe(true);
    }
  });
});

describe('AXUM does not sound like the other assistant', () => {
  /**
   * The test this package exists for. If the two characters converge, the user
   * has one assistant with two names — and convergence happens by drift, not by
   * decision, which is why it is asserted rather than trusted.
   */
  it('addresses the user less often, as "sparingly" requires', () => {
    // Victor's rate is a third; AXUM's must be meaningfully below it.
    expect(AXUM_ADDRESS_RATE).toBeLessThan(0.33);
    expect(AXUM_ADDRESS_RATE).toBeGreaterThan(0);
  });

  it('bans the eager openers that the other assistant has no reason to', () => {
    // These are the service-desk failure and are AXUM's own concern.
    for (const opener of ['absolutely', 'great question', 'no problem', 'sure thing']) {
      expect(AXUM_VOCABULARY.terminalOpeners).toContain(opener);
    }
  });

  /**
   * And it does not inherit the other assistant's problem. AXUM is in no danger
   * of costume drama, so carrying "milord" would be dead vocabulary — a list
   * nobody can justify is a list that grows by superstition.
   */
  it('does not carry the costume-drama vocabulary it has no use for', () => {
    const sources = AXUM_VOCABULARY.archaicAddress.map(([pattern]) => pattern.source).join(' ');
    expect(sources).not.toMatch(/lord|master|milord/i);
  });

  it('corrects over-familiarity instead, which is its actual risk', () => {
    const sources = AXUM_VOCABULARY.archaicAddress.map(([pattern]) => pattern.source).join(' ');
    expect(sources).toMatch(/buddy|pal|friend/i);
  });
});

describe('the system prompt', () => {
  it('states the address rate as a proportion, not as "often"', () => {
    expect(AXUM_SYSTEM_PROMPT).toContain('20%');
    expect(AXUM_SYSTEM_PROMPT).not.toMatch(/use .{0,12}(?:sir|boss).{0,12} often/i);
  });

  it('demonstrates each failure rather than only forbidding it', () => {
    // The lesson from the other assistant: a model this size follows a
    // demonstration far more reliably than a prohibition.
    const wrongs = AXUM_SYSTEM_PROMPT.match(/^ *Wrong:/gm) ?? [];
    const rights = AXUM_SYSTEM_PROMPT.match(/^ *Right:/gm) ?? [];
    expect(wrongs.length).toBeGreaterThanOrEqual(5);
    expect(rights.length).toBeGreaterThanOrEqual(4);
  });

  /**
   * The brief is explicit that AXUM must not replace the other assistant or
   * demote it to a secondary role. A persona prompt is exactly where that would
   * erode, so it is asserted.
   */
  it('tells AXUM it is not the only assistant and not a replacement', () => {
    expect(AXUM_SYSTEM_PROMPT).toMatch(/not a replacement/i);
    expect(AXUM_SYSTEM_PROMPT).toMatch(/tools you do not/i);
  });

  /** Fabricated success is the failure the whole link design guards against. */
  it('forbids claiming a transfer arrived when it only left', () => {
    expect(AXUM_SYSTEM_PROMPT).toMatch(/never claim a transfer succeeded/i);
    expect(AXUM_SYSTEM_PROMPT).toContain('"I sent it" and "it arrived" are different sentences');
  });

  it('names the eager register as the failure, not the costume drama', () => {
    expect(AXUM_SYSTEM_PROMPT).toMatch(/service desk/i);
    expect(AXUM_SYSTEM_PROMPT).not.toMatch(/butler|victorian|period drama/i);
  });
});
