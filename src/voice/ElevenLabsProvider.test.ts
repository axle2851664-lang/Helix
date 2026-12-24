import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ElevenLabsSpeechToText,
  ElevenLabsTextToSpeech,
  type ShellInvoke,
} from './ElevenLabsProvider.js';

/**
 * These tests cover the boundary and the refusals, which is where this file
 * can be wrong without anyone noticing: a provider that claims to be available
 * in a browser, a voice chosen on the user's behalf, or audio that plays after
 * the user interrupted it.
 *
 * They do not drive a microphone. The capture loop needs MediaRecorder, an
 * AudioContext and an AnalyserNode, and a hand-built triple of those tests the
 * fakes rather than the code.
 */

/** Minimal audio element, enough to resolve or fail a `speak`. */
class FakeAudio {
  playbackRate = 1;
  paused = false;
  readonly #listeners = new Map<string, () => void>();
  static last: FakeAudio | null = null;
  static failOnPlay = false;

  constructor(readonly src: string) {
    FakeAudio.last = this;
  }

  addEventListener(name: string, listener: () => void): void {
    this.#listeners.set(name, listener);
  }

  play(): Promise<void> {
    if (FakeAudio.failOnPlay) return Promise.reject(new Error('blocked'));
    return Promise.resolve();
  }

  pause(): void {
    this.paused = true;
  }

  finish(): void {
    this.#listeners.get('ended')?.();
  }

  fail(): void {
    this.#listeners.get('error')?.();
  }
}

const revoked: string[] = [];

function withAudioGlobals(): void {
  const globals = globalThis as Record<string, unknown>;
  globals['Audio'] = FakeAudio;
  globals['URL'] = {
    createObjectURL: (blob: Blob) => `blob:${blob.size}`,
    revokeObjectURL: (url: string) => revoked.push(url),
  };
}

afterEach(() => {
  const globals = globalThis as Record<string, unknown>;
  delete globals['Audio'];
  delete globals['URL'];
  delete globals['AudioContext'];
  revoked.length = 0;
  FakeAudio.last = null;
  FakeAudio.failOnPlay = false;
});

describe('ElevenLabs availability', () => {
  it('is unavailable without the shell, and says where the key lives', () => {
    for (const provider of [new ElevenLabsSpeechToText(), new ElevenLabsTextToSpeech()]) {
      const availability = provider.isAvailable();
      expect(availability.available).toBe(false);
      expect(availability.reason).toMatch(/desktop app/i);
    }
  });

  /**
   * The one fact the interface is required to surface. A provider that ships
   * microphone audio to a third party must never read as local.
   */
  it('reports recognition as remote and network-bound', () => {
    const stt = new ElevenLabsSpeechToText();
    expect(stt.processing).toBe('remote');
    expect(stt.requiresNetwork).toBe(true);
    expect(stt.name).toMatch(/sends audio/i);
  });
});

describe('listVoices', () => {
  it('maps the account voices and never invents a language', async () => {
    const invoke = (async () => ({
      voices: [
        { voice_id: 'abc123', name: 'Victor', labels: { language: 'en' } },
        { voice_id: 'def456' },
        // No id: unusable, so it is dropped rather than given a blank one.
        { name: 'broken' },
      ],
    })) as unknown as ShellInvoke;

    const voices = await new ElevenLabsTextToSpeech({ invoke }).listVoices();
    expect(voices).toEqual([
      { id: 'abc123', name: 'Victor', lang: 'en' },
      { id: 'def456', name: 'def456', lang: '' },
    ]);
  });

  it('answers with an empty list when the request fails', async () => {
    const invoke = (async () => {
      throw new Error('401');
    }) as unknown as ShellInvoke;
    expect(await new ElevenLabsTextToSpeech({ invoke }).listVoices()).toEqual([]);
  });

  it('has nothing to list without the shell', async () => {
    expect(await new ElevenLabsTextToSpeech().listVoices()).toEqual([]);
  });
});

describe('speak', () => {
  function provider(invoke: ShellInvoke): ElevenLabsTextToSpeech {
    withAudioGlobals();
    return new ElevenLabsTextToSpeech({ invoke });
  }

  const ok = (async (command: string) =>
    command === 'elevenlabs_speak' ? 'TWFu' : {}) as unknown as ShellInvoke;

  /**
   * A voice silently chosen for the user is a voice they did not pick, and the
   * ids are account-specific, so there is no sensible default to fall back on.
   */
  it('refuses rather than choosing a voice on the user\'s behalf', async () => {
    /*
      The account has to ANSWER for this to be the voice's fault. An
      empty list means the key could not be used, which is a
      different failure with a different message - so this serves a
      voice list, to test the case it is named for.
    */
    const invoke = vi.fn(async (command: string) =>
      command === 'elevenlabs_voices' ? { voices: [{ voice_id: 'abc', name: 'Someone' }] } : {},
    );
    await expect(
      provider(invoke as unknown as ShellInvoke).speak('hello'),
    ).rejects.toThrow(/voice is chosen/i);

    /*
      It used to assert that NOTHING was called. Working out which
      failure this is costs one voice-list request, which is the
      point of making it. What must never be spent is a SYNTHESIS
      request - that is the expensive one, and the one that would
      charge somebody for a reply they never heard.
    */
    expect(invoke).not.toHaveBeenCalledWith('elevenlabs_speak', expect.anything());
  });

  it('says nothing for empty text, and spends no request on it', async () => {
    const invoke = vi.fn();
    await provider(invoke as unknown as ShellInvoke).speak('   ', { voiceId: 'abc' });
    expect(invoke).not.toHaveBeenCalled();
  });

  it('plays the synthesised audio and reports when it is finished', async () => {
    const tts = provider(ok);
    const speaking = tts.speak('hello', { voiceId: 'abc', rate: 1.2 });

    // Let the invoke resolve so the element exists.
    await vi.waitFor(() => expect(FakeAudio.last).not.toBeNull());
    expect(tts.speaking).toBe(true);
    expect(FakeAudio.last?.playbackRate).toBe(1.2);

    FakeAudio.last?.finish();
    await speaking;
    expect(tts.speaking).toBe(false);
    // The blob URL is released rather than leaked for the life of the window.
    expect(revoked).toEqual([FakeAudio.last?.src]);
  });

  it('rejects when the audio cannot be played', async () => {
    const tts = provider(ok);
    const speaking = tts.speak('hello', { voiceId: 'abc' });
    await vi.waitFor(() => expect(FakeAudio.last).not.toBeNull());

    FakeAudio.last?.fail();
    await expect(speaking).rejects.toThrow(/could not be played/i);
    expect(tts.speaking).toBe(false);
  });

  /**
   * Synthesis takes a network round trip, and the user can interrupt during
   * it. Playing the reply afterwards would mean Victor talking over whatever
   * interrupted it - the one thing `cancel` exists to prevent.
   */
  it('does not play a reply that was cancelled while it was being synthesised', async () => {
    let release = (_: string) => {};
    const invoke = (async () =>
      new Promise<string>((resolve) => {
        release = resolve;
      })) as unknown as ShellInvoke;

    const tts = provider(invoke);
    const speaking = tts.speak('hello', { voiceId: 'abc' });

    tts.cancel();
    release('TWFu');
    await speaking;

    expect(FakeAudio.last).toBeNull();
    expect(tts.speaking).toBe(false);
  });

  it('stops audio that is already playing', async () => {
    const tts = provider(ok);
    void tts.speak('hello', { voiceId: 'abc' }).catch(() => undefined);
    await vi.waitFor(() => expect(FakeAudio.last).not.toBeNull());

    const playing = FakeAudio.last;
    tts.cancel();
    expect(playing?.paused).toBe(true);
    expect(tts.speaking).toBe(false);
  });

  it('refuses without the shell instead of failing silently', async () => {
    withAudioGlobals();
    await expect(
      new ElevenLabsTextToSpeech().speak('hello', { voiceId: 'abc' }),
    ).rejects.toThrow(/desktop app/i);
  });
});

/**
 * Measuring the voice as it plays.
 *
 * ElevenLabs reports no word boundaries, which is what the core used to swell
 * on - so with ElevenLabs selected the core stayed completely still through
 * every reply, while the brief asks for animation synchronized with voice
 * playback. These assert the measurement exists and, more importantly, that a
 * failure to measure does not stop Victor speaking.
 */
describe('the level while speaking', () => {
  class FakeAnalyser {
    fftSize = 2048;
    connect() {}
    disconnect() {}
    // A steady half-scale waveform, so rms is predictable.
    getByteTimeDomainData(buffer: Uint8Array) {
      buffer.fill(128 + 32);
    }
  }

  function withAudioContext(options: { throws?: boolean } = {}) {
    const globals = globalThis as Record<string, unknown>;
    globals['AudioContext'] = class {
      resume() {
        return Promise.resolve();
      }
      createMediaElementSource() {
        if (options.throws === true) throw new Error('already connected');
        return { connect: () => undefined };
      }
      createAnalyser() {
        return new FakeAnalyser();
      }
      get destination() {
        return {};
      }
    };
  }

  const speaks = (async (command: string) =>
    command === 'elevenlabs_speak' ? 'TWFu' : {}) as unknown as ShellInvoke;

  it('reports a measured level while the voice plays', async () => {
    withAudioGlobals();
    withAudioContext();
    const tts = new ElevenLabsTextToSpeech({ invoke: speaks });

    const seen: number[] = [];
    tts.onLevel((level) => seen.push(level));

    const speaking = tts.speak('hello', { voiceId: 'abc' });
    await vi.waitFor(() => expect(FakeAudio.last).not.toBeNull());

    /**
     * Waits for a reading above zero, not for any reading.
     *
     * `speak` begins by cancelling whatever was playing, and a cancel reports
     * a level of zero - correctly, since nothing is playing at that moment. A
     * wait for "any value" is satisfied by that zero and then asserts against
     * it, which is how this test first failed while the code was right.
     */
    await vi.waitFor(() => expect(seen.some((level) => level > 0)).toBe(true), {
      timeout: 1000,
    });

    const measured = seen.filter((level) => level > 0);
    expect(measured[0]).toBeGreaterThan(0);
    expect(measured[0]).toBeLessThanOrEqual(1);

    FakeAudio.last?.finish();
    await speaking;
    // And it returns to zero when the voice stops, so the core settles.
    expect(tts.level).toBe(0);
  });

  /**
   * The measurement is for an animation; the audio is the point. A browser
   * that refuses the graph must not cost the reply.
   */
  it('still speaks when the audio cannot be measured', async () => {
    withAudioGlobals();
    withAudioContext({ throws: true });
    const tts = new ElevenLabsTextToSpeech({ invoke: speaks });

    const speaking = tts.speak('hello', { voiceId: 'abc' });
    await vi.waitFor(() => expect(FakeAudio.last).not.toBeNull());
    FakeAudio.last?.finish();

    await expect(speaking).resolves.toBeUndefined();
    expect(tts.level).toBe(0);
  });

  it('has no level before it speaks', () => {
    expect(new ElevenLabsTextToSpeech().level).toBe(0);
  });
});

/**
 * One voice per key.
 *
 * The three keys are three accounts, and a voice id issued by one does not
 * exist on another. Without this, running out of credit on key 1 means asking
 * account 2 for account 1's voice, finding nothing, and falling back to
 * whichever voice that account happens to offer - so Victor keeps talking in a
 * voice nobody chose, and nothing says so.
 */
describe('the voice that belongs to the live key', () => {
  const slots = (activePosition: number) =>
    (async (command: string) =>
      command === 'credit_slots'
        ? [1, 2, 3].map((position) => ({ position, active: position === activePosition }))
        : {}) as unknown as ShellInvoke;

  it('uses the voice for whichever key is answering', async () => {
    const configured = ['voice-one', 'voice-two', 'voice-three'];

    expect(
      await new ElevenLabsTextToSpeech({
        invoke: slots(1),
        voices: () => configured,
      }).preferredVoiceId(),
    ).toBe('voice-one');

    // Key 1 is spent, so key 2 answers - and so does its voice.
    expect(
      await new ElevenLabsTextToSpeech({
        invoke: slots(2),
        voices: () => configured,
      }).preferredVoiceId(),
    ).toBe('voice-two');

    expect(
      await new ElevenLabsTextToSpeech({
        invoke: slots(3),
        voices: () => configured,
      }).preferredVoiceId(),
    ).toBe('voice-three');
  });

  /**
   * An unset slot must not borrow the previous one's voice. That id belongs to
   * another account and would not resolve; answering null lets the provider
   * pick from the voices that account actually has.
   */
  it('answers null for a key with no voice set, rather than borrowing one', async () => {
    const tts = new ElevenLabsTextToSpeech({
      invoke: slots(2),
      voices: () => ['voice-one', '', 'voice-three'],
    });
    expect(await tts.preferredVoiceId()).toBeNull();
  });

  it('trims, so a pasted id with whitespace still matches', async () => {
    const tts = new ElevenLabsTextToSpeech({
      invoke: slots(1),
      voices: () => ['  voice-one  '],
    });
    expect(await tts.preferredVoiceId()).toBe('voice-one');
  });

  it('answers null when no voices are configured at all', async () => {
    expect(
      await new ElevenLabsTextToSpeech({ invoke: slots(1), voices: () => [] }).preferredVoiceId(),
    ).toBeNull();
    expect(await new ElevenLabsTextToSpeech({ invoke: slots(1) }).preferredVoiceId()).toBeNull();
  });

  /** An older shell has no slots; one key and one voice is the old behaviour. */
  it('answers null when the shell cannot say which key is live', async () => {
    const broken = (async () => {
      throw new Error('no such command');
    }) as unknown as ShellInvoke;

    expect(
      await new ElevenLabsTextToSpeech({
        invoke: broken,
        voices: () => ['voice-one'],
      }).preferredVoiceId(),
    ).toBeNull();
  });

  it('answers null with no shell at all', async () => {
    expect(
      await new ElevenLabsTextToSpeech({ voices: () => ['voice-one'] }).preferredVoiceId(),
    ).toBeNull();
  });
});

/**
 * Two failures that arrive looking the same.
 *
 * A voice is only used if it appears in the list fetched from the
 * account. A wrong key returns an EMPTY list, so a perfectly good
 * voice id matches nothing - and the old message told the person to
 * go and choose a voice they had already chosen. That is how an hour
 * gets spent on the voice field while the key is the problem.
 */
describe('why ElevenLabs could not speak', () => {
  const shellThat = (voices: unknown) =>
    (async (command: string) => {
      if (command === 'elevenlabs_voices') return voices;
      throw new Error(`unexpected command ${command}`);
    }) as never;

  it('blames the key when no voices can be read at all', async () => {
    const tts = new ElevenLabsTextToSpeech({ invoke: shellThat({ voices: [] }) });
    await expect(tts.speak('hello', {})).rejects.toThrow(/API key is probably wrong/i);
  });

  it('blames the key when the account cannot be reached', async () => {
    const tts = new ElevenLabsTextToSpeech({
      invoke: (async () => {
        throw new Error('network down');
      }) as never,
    });
    await expect(tts.speak('hello', {})).rejects.toThrow(/could not read any voices/i);
  });

  /* Only when the account DOES answer is the voice field the problem. */
  it('blames the voice only when voices exist but none was picked', async () => {
    const tts = new ElevenLabsTextToSpeech({
      invoke: shellThat({ voices: [{ voice_id: 'abc', name: 'Someone' }] }),
    });
    await expect(tts.speak('hello', {})).rejects.toThrow(/No ElevenLabs voice is chosen/i);
  });

  it('does not blame the voice when the key is the problem', async () => {
    const tts = new ElevenLabsTextToSpeech({ invoke: shellThat({ voices: [] }) });
    await expect(tts.speak('hello', {})).rejects.not.toThrow(/No ElevenLabs voice is chosen/i);
  });
});
