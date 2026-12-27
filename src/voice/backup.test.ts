import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Allowance, shareCredits, troubleWith } from './allowance.js';
import { BackedVoice } from './BackedVoice.js';
import { ElevenLabsSpeechToText } from './ElevenLabsProvider.js';
import { selectLocalVoice } from './selectVoice.js';
import { describeVoiceNow, voiceSwapped } from './standing.js';
import type { SpeechVoice, TextToSpeechProvider } from './types.js';

const HOUR = 3_600_000;
const SPENT = { message: 'ElevenLabs returned 401: This request exceeds your quota of 10000. You have 12 credits remaining, while 230 credits are required for this request.', kind: 'spent' };
const GEORGE: SpeechVoice = { id: 'george', name: 'Microsoft George - English (United Kingdom)', lang: 'en-GB', local: true };
const DAVID: SpeechVoice = { id: 'david', name: 'Microsoft David - English (United States)', lang: 'en-US', local: true };

function make(options: { voices?: SpeechVoice[]; resetsAt?: number | null } = {}) {
  let now = 1_000_000;
  const log: string[] = [];
  let trouble: unknown = null;
  let hangs = false;
  const main = {
    id: 'elevenlabs', name: 'ElevenLabs', processing: 'remote', speaking: false,
    isAvailable: () => ({ available: true }), listVoices: async () => [], preferredVoiceId: async () => 'chosen',
    speak: (text: string) => (hangs ? new Promise<void>(() => undefined) : trouble !== null ? Promise.reject(trouble) : (log.push(`eleven: ${text}`), Promise.resolve())),
    cancel: () => log.push('eleven stopped'), pause: () => log.push('eleven held'),
  };
  const backup = {
    id: 'browser', name: 'Browser', processing: 'unknown', speaking: false, level: 1,
    isAvailable: () => ({ available: true }), listVoices: async () => options.voices ?? [DAVID, GEORGE],
    speak: async (text: string, how?: { voiceId?: string }) => void log.push(`${how?.voiceId ?? 'default'}: ${text}`), cancel: () => undefined, pause: () => log.push('local held'),
  };
  const asked = vi.fn(async () => options.resetsAt ?? null);
  const allowance = new Allowance({ now: () => now, resetsAt: asked });
  const told: Array<string | null> = [];
  allowance.subscribe((resting) => told.push(resting?.why ?? null));
  const voice = new BackedVoice({ main: main as unknown as TextToSpeechProvider, backup: backup as unknown as TextToSpeechProvider, allowance });
  return { voice, allowance, log, told, asked, later: (ms: number) => (now += ms), breaks: (with_: unknown) => (trouble = with_), hang: (is: boolean) => (hangs = is), at: () => now };
}

describe('when ElevenLabs runs out', () => {
  it('the very reply it would not say is said by the most British voice here', async () => {
    const t = make();
    await t.voice.speak('One.');
    t.breaks(SPENT);
    await t.voice.speak('Two.');
    expect(t.log).toEqual(['eleven: One.', 'george: Two.']);
    expect(t.told).toEqual(['spent']);
  });

  it('is not asked again for every reply, and goes back by itself when it works', async () => {
    const t = make();
    t.breaks(SPENT);
    await t.voice.speak('One.');
    t.breaks(null);
    t.later(HOUR / 2);
    await t.voice.speak('Two.');
    t.later(HOUR);
    await t.voice.speak('Three.');
    expect(t.log).toEqual(['george: One.', 'george: Two.', 'eleven: Three.']);
    expect(t.told).toEqual(['spent', null]);
  });

  it('stays with the voice here while there are still none, and says so once', async () => {
    const t = make();
    t.breaks(SPENT);
    for (const text of ['One.', 'Two.', 'Three.']) { await t.voice.speak(text); t.later(HOUR + 1); }
    expect(t.log).toEqual(['george: One.', 'george: Two.', 'george: Three.']);
    expect(t.told).toEqual(['spent']);
  });

  it('goes back just after the credits begin again, when it knows when that is', async () => {
    const t = make({ resetsAt: 1_000_000 + 10 * 60_000 });
    t.breaks(SPENT);
    await t.voice.speak('One.');
    await Promise.resolve();
    t.breaks(null);
    t.later(12 * 60_000);
    await t.voice.speak('Two.');
    expect(t.log).toEqual(['george: One.', 'eleven: Two.']);
  });

  it('is tried at once when there is a new key', async () => {
    const t = make();
    t.breaks({ message: 'ElevenLabs returned 401: Invalid API key' });
    await t.voice.speak('One.');
    t.breaks(null);
    t.allowance.again();
    await t.voice.speak('Two.');
    expect(t.log.at(-1)).toBe('eleven: Two.');
  });

  it('is cut off without the other one starting up', async () => {
    const t = make();
    t.hang(true);
    const speaking = t.voice.speak('One.');
    await Promise.resolve();
    t.voice.cancel();
    await speaking;
    expect(t.log).toEqual(['eleven stopped']);
    expect(t.told).toEqual([]);
  });

  it('holds whichever is speaking', async () => {
    const t = make();
    t.breaks(SPENT);
    await t.voice.speak('One.');
    t.voice.pause();
    expect(t.voice.voiceNow).toBe('backup');
    expect(t.log.at(-1)).toBe('local held');
  });

  it('says why nothing was heard when there is no voice here either', async () => {
    const t = make({ voices: [] });
    const none = new BackedVoice({
      main: { ...(t.voice as object), isAvailable: () => ({ available: true }), speak: async () => { throw SPENT; }, cancel: () => undefined, listVoices: async () => [], speaking: false } as unknown as TextToSpeechProvider,
      backup: { isAvailable: () => ({ available: false }), listVoices: async () => [], speaking: false, cancel: () => undefined } as unknown as TextToSpeechProvider,
      allowance: t.allowance,
    });
    await expect(none.speak('One.')).rejects.toBe(SPENT);
  });
});

describe('a connection that says nothing', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  it('is given up on in seconds', async () => {
    const t = make();
    t.hang(true);
    const speaking = t.voice.speak('One.');
    await vi.advanceTimersByTimeAsync(9_000);
    await speaking;
    expect(t.log).toEqual(['eleven stopped', 'george: One.']);
    expect(t.told).toEqual(['away']);
  });
});

describe('what went wrong', () => {
  it.each([
    [SPENT, 'spent'], [{ message: SPENT.message }, 'spent'],
    [{ message: 'ElevenLabs returned 401: Invalid API key' }, 'refused'],
    [{ message: 'ElevenLabs returned 402: Free users cannot use library voices via the API.' }, 'refused'],
    [new Error('No ElevenLabs voice is chosen. Add a voice id in Settings.'), 'refused'],
    [{ message: 'ElevenLabs returned 429: Too many requests' }, 'away'],
    [{ message: 'Could not reach ElevenLabs: error sending request' }, 'away'],
  ])('%j is %s', (error, why) => expect(troubleWith(error)).toBe(why));

  it('having no credits is shared by voice and ears, and a key good for one is not', async () => {
    const [voice, ears] = [new Allowance(), new Allowance()];
    shareCredits(voice, ears);
    await ears.rest({ message: 'ElevenLabs returned 401: The key is missing the permission speech_to_text.' });
    expect(voice.resting).toBeNull();
    ears.clear();
    await ears.rest(SPENT);
    expect(voice.resting?.why).toBe('spent');
    // Hearing a sentence takes a credit or two, and saying one takes hundreds.
    ears.clear();
    expect(voice.resting?.why).toBe('spent');
    await ears.rest(SPENT);
    voice.clear();
    expect(ears.resting).toBeNull();
  });
});

describe('the best voice on this computer', () => {
  const voice = (name: string, lang: string, local = true): SpeechVoice => ({ id: name, name, lang, local });
  it('is British first, then a natural one, then a man', () => {
    const ryan = voice('Microsoft Ryan (Natural) - English (United Kingdom)', 'en-GB');
    const sonia = voice('Microsoft Sonia (Natural) - English (United Kingdom)', 'en-GB');
    const hazel = voice('Microsoft Hazel - English (United Kingdom)', 'en-GB');
    const guy = voice('Microsoft Guy (Natural) - English (United States)', 'en-US');
    expect(selectLocalVoice([DAVID, guy, hazel, GEORGE, sonia, ryan])).toBe(ryan);
    expect(selectLocalVoice([DAVID, guy, hazel, GEORGE, sonia])).toBe(sonia);
    expect(selectLocalVoice([DAVID, guy, hazel, GEORGE])).toBe(GEORGE);
    expect(selectLocalVoice([DAVID, guy, hazel])).toBe(hazel);
    expect(selectLocalVoice([DAVID, guy])).toBe(guy);
  });
  it('is never one that sends the words away', () => {
    expect(selectLocalVoice([voice('Microsoft Ryan Online (Natural) - English (United Kingdom)', 'en-GB', false), voice('Google UK English Male', 'en-GB', false), DAVID])).toBe(DAVID);
  });
});

describe('what he says of it', () => {
  const now = new Date(2026, 11, 27, 15).getTime();
  const spent = { why: 'spent' as const, said: '', until: now + HOUR, resetsAt: new Date(2027, 0, 3, 9).getTime() };
  it('is whose voice it is, why, and until when', () => {
    expect(describeVoiceNow(null, GEORGE, now)).toBe('My voice is ElevenLabs, the one you chose.');
    expect(describeVoiceNow(spent, GEORGE, now)).toBe('My voice is Microsoft George, on this computer. ElevenLabs is out of credits until they begin again on January 3. I go back to it when it has some, and try about once an hour.');
    expect(voiceSwapped(spent, GEORGE, now)).toBe('ElevenLabs is out of credits, so this is Microsoft George, on this computer. It comes back on January 3.');
    expect(voiceSwapped(null, GEORGE, now)).toBe('Back on the ElevenLabs voice.');
  });
  it('does not call an American one British', () => {
    expect(describeVoiceNow(spent, DAVID, now)).toContain('There is no British voice on this computer.');
  });
});

describe('hearing, when ElevenLabs runs out', () => {
  afterEach(() => vi.unstubAllGlobals());
  /** One recorded turn, from pressing the sphere to having the words. */
  async function turn(transcribe: () => Promise<unknown>, backup: () => Promise<string>, allowance = new Allowance()) {
    class Recorder {
      static isTypeSupported = () => true;
      state = 'inactive'; mimeType = 'audio/webm'; ondataavailable: ((event: { data: Blob }) => void) | null = null; onstop: (() => void) | null = null;
      #on = new Map<string, Array<(event: unknown) => void>>();
      addEventListener(name: string, listener: (event: unknown) => void) { this.#on.set(name, [...(this.#on.get(name) ?? []), listener]); }
      start() { this.state = 'recording'; }
      stop() {
        this.state = 'inactive';
        const event = { data: new Blob([new Uint8Array(4096)]) };
        this.ondataavailable?.(event); this.#on.get('dataavailable')?.forEach((one) => one(event));
        this.onstop?.(); this.#on.get('stop')?.forEach((one) => one({}));
      }
    }
    vi.stubGlobal('MediaRecorder', Recorder);
    vi.stubGlobal('AudioContext', class { state = 'running'; destination = {}; resume = async () => undefined; close = async () => undefined; createMediaStreamSource = () => ({ connect: () => undefined, disconnect: () => undefined }); createAnalyser = () => ({ fftSize: 1024, frequencyBinCount: 512, connect: () => undefined, disconnect: () => undefined, getByteTimeDomainData: (into: Uint8Array) => into.fill(200) }); });
    const stt = new ElevenLabsSpeechToText({
      invoke: (async () => transcribe()) as never, allowance, backup: { hear: backup },
      mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop: () => undefined, addEventListener: () => undefined }], getAudioTracks: () => [{ stop: () => undefined, addEventListener: () => undefined, getSettings: () => ({}) }] }) } as unknown as MediaDevices,
    });
    let words = '';
    let failed = '';
    await new Promise<void>((resolve) => {
      void stt.start({ onResult: (result) => { words += result.transcript; }, onError: (error) => { failed = error.message; }, onEnd: resolve }).then(async () => {
        await new Promise((r) => setTimeout(r, 200));
        stt.stop();
      });
    });
    return { words, failed };
  }

  it('the same recording is heard by what is on this computer', async () => {
    expect(await turn(async () => { throw SPENT; }, async () => 'open chrome')).toEqual({ words: 'open chrome', failed: '' });
  });
  it('and it is not asked while it has none', async () => {
    const allowance = new Allowance();
    await allowance.rest(SPENT);
    const eleven = vi.fn(async () => ({ text: 'from eleven' }));
    expect((await turn(eleven, async () => 'from here', allowance)).words).toBe('from here');
    expect(eleven).not.toHaveBeenCalled();
  });
  it('asks it all the same when nothing here can hear', async () => {
    const allowance = new Allowance();
    await allowance.rest(SPENT);
    expect((await turn(async () => ({ text: 'open chrome' }), async () => { throw new Error('The speech model could not be loaded.'); }, allowance)).words).toBe('open chrome');
    expect(allowance.resting).toBeNull();
  });
  it('says both reasons when neither can', async () => {
    expect((await turn(async () => { throw SPENT; }, async () => { throw new Error('The speech model could not be loaded.'); })).failed).toMatch(/quota.*without it.*could not be loaded/);
  });
});
