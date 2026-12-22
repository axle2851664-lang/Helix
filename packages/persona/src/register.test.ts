import { describe, expect, it } from 'vitest';

import { AddressWindow, createRegister } from '@hx/persona';
import type { RegisterVocabulary } from '@hx/persona';

/**
 * The mechanism, tested against a fixture vocabulary belonging to no real
 * assistant — on purpose. Testing it through either character's vocabulary
 * would make this suite fail when that character changed its mind about a
 * phrase, which is not what it is checking.
 */
const FIXTURE: RegisterVocabulary = {
  addressForms: ['chief', 'captain'],
  terminalOpeners: ['beep', 'processing'],
  archaicAddress: [[/\bo great one\b/gi, 'chief']],
  archaicFlourishes: [/\bwith pleasure\b[,.!]?\s*/gi],
  serviceTags: [/\s*anything else\??ADDRESS\s*[?.!]?\s*$/i],
  disclaimer: /(?:^|(?<=[.!?]\s))as an? (?:ai|language model)\b[^.!?]*[.!?]\s*/gi,
};

const register = createRegister(FIXTURE);

describe('the mechanism, independent of any character', () => {
  it('takes its vocabulary entirely from the caller', () => {
    expect(register.repair('Beep. The door is open.').text).toBe('The door is open.');
    // A phrase from the other assistant's list is not a fault here, because it
    // is not in this vocabulary. That is the whole point of the parameter.
    expect(register.repair('Absolutely! The door is open.').findings).toEqual([]);
  });

  it('recognises every address form it was given, not just the first', () => {
    for (const form of FIXTURE.addressForms) {
      expect(register.carriesAddress(`The door is open, ${form}.`)).toBe(true);
    }
    expect(register.carriesAddress('The door is open, sir.')).toBe(false);
  });

  it('names the finding with the caller\u2019s own primary form', () => {
    const repaired = register.repair('Yes, chief. The door is open, chief.');
    const finding = repaired.findings.find((f) => f.fault === 'address-repeat');
    expect(finding?.found).toBe('chief');
  });

  it('substitutes the ADDRESS placeholder in a service tag', () => {
    expect(register.repair('The door is open. Anything else, captain?').text).toBe(
      'The door is open.',
    );
  });

  it('refuses a vocabulary with no address forms', () => {
    expect(() => createRegister({ ...FIXTURE, addressForms: [] })).toThrow('at least one form');
  });

  it('never empties a reply, however much of it is fault', () => {
    const repaired = register.repair('Beep.');
    expect(repaired.text).toBe('Beep.');
    expect(repaired.wholesale).toBe(true);
  });

  it('inspects without changing anything', () => {
    const text = 'Beep. With pleasure. The door is open, chief, chief.';
    const before = text;
    const findings = register.inspect(text);
    expect(text).toBe(before);
    expect(findings.map((f) => f.fault).sort()).toEqual(['address-repeat', 'archaic', 'terminal']);
  });
});

describe('the address cadence', () => {
  it('alternates rather than randomising, so a form never runs', () => {
    const window = new AddressWindow({ rate: 0.33, forms: ['chief', 'captain'] });
    expect([window.next(), window.next(), window.next(), window.next()]).toEqual([
      'chief',
      'captain',
      'chief',
      'captain',
    ]);
  });

  /**
   * Never twice in immediate succession, and this is checked before the rate
   * because it holds regardless of it — at a high target rate the arithmetic
   * alone would permit a run, which is the effect being avoided.
   */
  it('never addresses twice running, whatever the target rate', () => {
    const window = new AddressWindow({ rate: 1, forms: ['chief'] });
    expect(window.shouldAddress()).toBe(true);
    window.record(true);
    expect(window.shouldAddress()).toBe(false);
    window.record(false);
    expect(window.shouldAddress()).toBe(true);
  });

  it('holds the long-run rate near its target', () => {
    const window = new AddressWindow({ rate: 0.2, forms: ['chief', 'captain'] });
    let used = 0;
    for (let i = 0; i < 200; i += 1) {
      const address = window.shouldAddress();
      if (address) used += 1;
      window.record(address);
    }
    // Rate-based rather than random, so this is tight rather than approximate.
    expect(used / 200).toBeGreaterThan(0.15);
    expect(used / 200).toBeLessThan(0.3);
  });

  it('distinguishes two characters by their cadence alone', () => {
    const measure = (rate: number): number => {
      const window = new AddressWindow({ rate, forms: ['chief'] });
      let used = 0;
      for (let i = 0; i < 300; i += 1) {
        const address = window.shouldAddress();
        if (address) used += 1;
        window.record(address);
      }
      return used / 300;
    };
    expect(measure(0.33)).toBeGreaterThan(measure(0.2));
  });

  it('refuses a rate outside nought to one, or no forms', () => {
    expect(() => new AddressWindow({ rate: 1.5, forms: ['chief'] })).toThrow('between 0 and 1');
    expect(() => new AddressWindow({ rate: -1, forms: ['chief'] })).toThrow('between 0 and 1');
    expect(() => new AddressWindow({ rate: 0.2, forms: [] })).toThrow('at least one form');
  });

  it('resets for a fresh conversation', () => {
    const window = new AddressWindow({ rate: 0.2, forms: ['chief', 'captain'] });
    window.record(true);
    window.next();
    window.reset();
    expect(window.recentRate()).toBe(0);
    expect(window.next()).toBe('chief');
  });
});
