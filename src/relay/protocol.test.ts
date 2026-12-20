import { describe, expect, it } from 'vitest';
import { composeReply, stripDirectives } from './directives.js';
import { readRelayMessage, type RelayConfig } from './command.js';
import {
  DEFAULT_DIRECTIVE_MARKER,
  DIRECTIVE_MARKERS,
  KEY_MARKERS,
  isDirectiveLine,
} from './protocol.js';

/**
 * The changeover between the two names on the wire.
 *
 * The other end of this protocol is a Shortcut the user built by hand. Victor
 * cannot migrate it, so the rename is three separate promises - read both,
 * scrub both, write one - and these are the tests for each. The asymmetry is
 * the point: widening what is read or scrubbed cannot break anything, while
 * widening what is *written* would break a phone silently.
 */

const config: RelayConfig = {
  ownerAddress: 'owner@example.com',
  secret: 'correct-horse-battery',
};

const message = (subject: string, body = '') => ({
  id: 'm1',
  from: 'owner@example.com',
  subject,
  body,
});

describe('reading accepts every generation of the key', () => {
  it.each([...KEY_MARKERS])('%s: is understood', (marker) => {
    const verdict = readRelayMessage(
      message(`${marker}: correct-horse-battery`, 'Brief me.'),
      config,
    );
    expect(verdict.accepted).toBe(true);
    if (verdict.accepted) expect(verdict.command).toBe('Brief me.');
  });

  /** The marker is still stripped out, whichever one carried the key. */
  it.each([...KEY_MARKERS])('%s: is removed from the instruction', (marker) => {
    const verdict = readRelayMessage(
      message('', `${marker}: correct-horse-battery\nOpen the supplier note.`),
      config,
    );
    expect(verdict.accepted).toBe(true);
    if (verdict.accepted) {
      expect(verdict.command).toBe('Open the supplier note.');
      expect(verdict.command.toLowerCase()).not.toContain(marker);
    }
  });

  /** Accepting two names must not mean accepting a third. */
  it('while a marker from no generation is refused', () => {
    const verdict = readRelayMessage(
      message('jarvis-key: correct-horse-battery', 'Brief me.'),
      config,
    );
    expect(verdict.accepted).toBe(false);
    if (!verdict.accepted) expect(verdict.reason).toBe('missing-secret');
  });

  /** And the key itself is still checked, under either name. */
  it.each([...KEY_MARKERS])('%s: with the wrong key is still refused', (marker) => {
    const verdict = readRelayMessage(message(`${marker}: not-the-secret`, 'Brief me.'), config);
    expect(verdict.accepted).toBe(false);
    if (!verdict.accepted) expect(verdict.reason).toBe('wrong-secret');
  });
});

describe('scrubbing removes every generation of the directive', () => {
  it.each([...DIRECTIVE_MARKERS])('%s: is stripped from model prose', (marker) => {
    const answer = `Of course.\n${marker}: torch on\nAnything else?`;
    const stripped = stripDirectives(answer);
    expect(stripped).not.toContain(`${marker}:`);
    expect(stripped).toContain('Anything else?');
  });

  /**
   * The case the whole arrangement exists for.
   *
   * Once the user has moved to the new name, the scrubber must still remove
   * the old one - because a phone somewhere may still obey it, and a reply
   * explaining the old format would be executed by that phone. Narrowing the
   * scrub list at the moment of the switch is the mistake this prevents.
   */
  it('strips the old name even when the new one is being written', () => {
    // A line *beginning* with the marker, which is the shape a Shortcut acts
    // on and therefore the shape that matters. A mention inside a sentence is
    // left alone, as it always has been.
    const answer = 'The old format was:\nhelix-do: brightness 100';
    const body = composeReply(answer, { action: 'torch', argument: 'on' }, 'victor-do');

    expect(body).not.toContain('helix-do:');
    expect(body).toContain('victor-do: torch on');
    // Exactly one directive survives, and it is the one the code appended.
    expect(body.split('\n').filter((line) => isDirectiveLine(line))).toHaveLength(1);
  });

  it('and strips the new name while the old one is being written', () => {
    const answer = 'You would write:\nvictor-do: brightness 100';
    const body = composeReply(answer, { action: 'torch', argument: 'on' }, 'helix-do');

    expect(body).not.toContain('victor-do:');
    expect(body).toContain('helix-do: torch on');
    expect(body.split('\n').filter((line) => isDirectiveLine(line))).toHaveLength(1);
  });
});

describe('writing picks exactly one generation', () => {
  it.each([...DIRECTIVE_MARKERS])('writes %s: when that is the one chosen', (marker) => {
    const body = composeReply('Done.', { action: 'brightness', argument: '40' }, marker);
    expect(body).toBe(`Done.\n\n${marker}: brightness 40`);
  });

  /**
   * The default is the older name, and that is deliberate.
   *
   * A Shortcut built before the rename matches `helix-do:` literally. Sending
   * the new name to it is not an error the user can see - the automation
   * simply never fires. So the default keeps existing phones working and the
   * setting moves them, in that order.
   */
  it('defaults to the generation an existing Shortcut was built against', () => {
    expect(DEFAULT_DIRECTIVE_MARKER).toBe('helix-do');
    expect(composeReply('Done.', { action: 'pause', argument: '' })).toBe('Done.\n\nhelix-do: pause');
  });

  /** Never both at once: two directive lines could be obeyed twice. */
  it.each([...DIRECTIVE_MARKERS])('and never a second line alongside %s', (marker) => {
    const body = composeReply('Done.', { action: 'play', argument: '' }, marker);
    expect(body.split('\n').filter((line) => isDirectiveLine(line))).toHaveLength(1);
  });
});
