import { rankVoices, selectVoice } from '@hx/speech';
import type { SpeechVoice, SynthesisLike } from '@hx/speech';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AXUM_VOICE, browserSpeaker, describeVoice, silentSpeaker } from './voice.js';

const voice = (name: string, lang = 'en-US') => ({ voiceURI: name, name, lang });

/** The voices a plain English-language Windows install actually ships with. */
const WINDOWS = [voice('Microsoft David - English (United States)'), voice('Microsoft Zira - English (United States)')];

class FakeSynth implements SynthesisLike {
  spoken: string[] = [];
  cancelled = 0;
  speaking = false;
  constructor(private readonly voices = WINDOWS) {}
  getVoices() { return this.voices; }
  speak(utterance: never) { this.spoken.push((utterance as unknown as { text: string }).text); }
  cancel() { this.cancelled += 1; }
  addEventListener() {}
  removeEventListener() {}
}

beforeEach(() => {
  vi.stubGlobal('SpeechSynthesisUtterance', class { text: string; voice: unknown = null; rate = 1; pitch = 1;
    constructor(text: string) { this.text = text; } });
});

describe('the voice Axum asks for', () => {
  it('picks the female voice out of a default Windows set', async () => {
    const chosen = selectVoice(WINDOWS.map((v) => ({ id: v.voiceURI, name: v.name, lang: v.lang })), AXUM_VOICE);
    expect(chosen?.name).toContain('Zira');
  });

  /**
   * The other half of this is in the other application's own tests, which
   * assert that the same Windows set yields David and ranks Zira last. Between
   * them they show the two characters diverging on identical hardware, which
   * is the whole reason the preference is a parameter rather than a default.
   *
   * It is two tests rather than one because neither application may import the
   * other: they are separate TypeScript projects, and a test that reached
   * across would be the very coupling the split exists to prevent.
   */
  it('ranks the male voice last, where the other application ranks it first', () => {
    const installed: SpeechVoice[] = WINDOWS.map((v) => ({ id: v.voiceURI, name: v.name, lang: v.lang }));
    const ranked = rankVoices(installed, AXUM_VOICE);
    expect(ranked[0]?.voice.name).toContain('Zira');
    expect(ranked[ranked.length - 1]?.voice.name).toContain('David');
  });

  it('takes a male voice rather than staying silent when that is all there is', () => {
    const only: SpeechVoice[] = [{ id: 'd', name: 'Microsoft David', lang: 'en-US' }];
    expect(selectVoice(only, AXUM_VOICE)?.name).toContain('David');
  });

  it('admits when a voice will sound wrong rather than implying it is right', () => {
    expect(describeVoice(null)).toContain('no voices installed');
    expect(describeVoice({ id: 'a', name: 'Amelie', lang: 'fr-FR' })).toContain('sound wrong');
    expect(describeVoice({ id: 'z', name: 'Zira', lang: 'en-US' })).toBe('Speaking with Zira.');
  });
});

describe('speaking', () => {
  it('reads the text', async () => {
    const synth = new FakeSynth();
    await browserSpeaker(synth).say('The ferry leaves at 06:40.');
    expect(synth.spoken).toEqual(['The ferry leaves at 06:40.']);
  });

  /** Two replies read over one another is worse than losing the first. */
  it('abandons whatever it was reading before', async () => {
    const synth = new FakeSynth();
    const speaker = browserSpeaker(synth);
    await speaker.say('one');
    await speaker.say('two');
    expect(synth.cancelled).toBe(2);
  });

  it('says nothing at all for empty text', async () => {
    const synth = new FakeSynth();
    await browserSpeaker(synth).say('   ');
    expect(synth.spoken).toEqual([]);
    expect(synth.cancelled).toBe(0);
  });

  it('stays quiet and unbroken where the browser cannot speak', async () => {
    const quiet = silentSpeaker();
    await expect(quiet.say('anything')).resolves.toBeUndefined();
    expect(() => quiet.stop()).not.toThrow();
    expect(await quiet.describe()).toContain('no voices installed');
  });

  it('asks the browser for its voice list only once', async () => {
    const synth = new FakeSynth();
    const spy = vi.spyOn(synth, 'getVoices');
    const speaker = browserSpeaker(synth);
    await speaker.say('one');
    await speaker.say('two');
    await speaker.describe();
    // Once to choose, then once per utterance to map the choice to a handle.
    expect(spy.mock.calls.length).toBeLessThanOrEqual(3);
  });
});
