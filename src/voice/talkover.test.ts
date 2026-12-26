import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActivityManager } from '../core/ActivityManager.js';
import { Logger } from '../core/Logger.js';
import { SettingsManager } from '../settings/SettingsManager.js';
import { MemoryKeyValueStore } from '../storage/KeyValueStore.js';
import { ElevenLabsTextToSpeech } from './ElevenLabsProvider.js';
import type { TalkOver } from './overlap.js';
import type { RecognitionHandlers, SpeechToTextProvider, TextToSpeechProvider } from './types.js';
import { VoiceManager } from './VoiceManager.js';

/** Victor's voice and ears, joined to nothing. */
async function make(options: { canTalkOver?: boolean } = {}) {
  const logger = new Logger('test', { level: 'ERROR', sinks: [] });
  const settings = new SettingsManager({ store: new MemoryKeyValueStore(), logger });
  await settings.load();
  await settings.set('speechToTextProvider', 'elevenlabs' as never);
  await settings.set('textToSpeechProvider', 'elevenlabs' as never);

  const log: string[] = [];
  let finish: (() => void) | null = null;
  const tts = {
    id: 'v', name: 'V', processing: 'remote', speaking: false, level: 0, progress: 0.5,
    isAvailable: () => ({ available: true }), listVoices: async () => [],
    speak: (text: string) => { log.push(`says ${text}`); return new Promise<void>((resolve) => { finish = resolve; }); },
    cancel: () => { if (finish !== null) log.push('stopped'); finish?.(); finish = null; },
    pause: () => log.push('held'), resume: () => log.push('goes on'),
  };
  let handlers: RecognitionHandlers | null = null;
  let over: TalkOver | undefined;
  let broken = false;
  const stt = {
    id: 'e', name: 'E', processing: 'remote', requiresNetwork: false, canTalkOver: options.canTalkOver ?? true,
    get listening() { return handlers !== null; },
    isAvailable: () => ({ available: true }),
    start: async (next: RecognitionHandlers, during?: TalkOver) => { if (broken) throw new Error('The microphone could not be started.'); handlers = next; over = during; },
    stop: () => { const now = handlers; handlers = null; now?.onEnd(); },
  };
  const voice = new VoiceManager({ settings, logger, activity: new ActivityManager(), isOnline: () => true, stt: stt as unknown as SpeechToTextProvider, tts: tts as unknown as TextToSpeechProvider });
  const settle = async () => { for (let i = 0; i < 30; i += 1) await Promise.resolve(); };
  /** What they say, whether over him or not. */
  const hear = async (text: string, afterMs = 500) => {
    if (over !== undefined && over.done()) over.began('done');
    else if (over !== undefined) { over.began('talking'); over.settled(afterMs); }
    if (text !== '') handlers?.onResult({ transcript: text, isFinal: true, confidence: null });
    stt.stop();
    await settle();
  };
  const ends = async () => { finish?.(); finish = null; await settle(); };
  voice.beginSession();
  const say = async (text = 'The Example 14 is the best one for school.') => {
    const { done, heard } = voice.sayAndHear(text);
    const state = { done: false, heard: null as string | null };
    void done.then(() => { state.done = true; });
    void heard.then((words) => { state.heard = words; });
    await settle();
    return state;
  };
  return { voice, settings, log, say, hear, ends, settle, tts, breakMic: (is: boolean) => { broken = is; }, over: () => over };
}

describe('talking over him', () => {
  it('stops him at once, and what was said is what is heard', async () => {
    const t = await make();
    const now = await t.say();
    expect(t.voice.snapshot).toMatchObject({ state: 'speaking', micLive: true });
    await t.hear('what about a cheaper one');
    expect(t.log.slice(1)).toEqual(['held', 'stopped']);
    expect(now).toEqual({ done: true, heard: 'what about a cheaper one' });
    expect(t.voice.snapshot.micLive).toBe(false);
  });

  it('lets him go on after a cough or a yeah, and hears the answer in the end', async () => {
    const t = await make();
    const now = await t.say();
    await t.hear('');
    await t.hear('yeah');
    expect(t.log.slice(1)).toEqual(['held', 'goes on', 'held', 'goes on']);
    expect(now).toEqual({ done: false, heard: null });
    expect(t.voice.state).toBe('speaking');
    await t.ends();
    expect(now.done).toBe(true);
    await t.hear('thanks');
    expect(now.heard).toBe('thanks');
  });

  it('goes quiet for a wait, and picks it up again if asked', async () => {
    const t = await make();
    const now = await t.say();
    await t.hear('wait');
    expect(t.log.at(-1)).toBe('held');
    expect(t.voice.state).toBe('listening');
    await t.hear('okay go on');
    expect(t.log.at(-1)).toBe('goes on');
    await t.hear('hold on');
    await t.hear('open Chrome instead');
    expect(t.log.at(-1)).toBe('stopped');
    expect(now.heard).toBe('open Chrome instead');
  });

  it('gives up being stoppable when it is always for nothing', async () => {
    const t = await make();
    await t.say();
    for (let i = 0; i < 4; i += 1) await t.hear('');
    expect(t.voice.snapshot.micLive).toBe(false);
    expect(t.voice.state).toBe('speaking');
    await t.ends();
    expect(t.voice.snapshot.micLive).toBe(true);
  });

  it('uses the same microphone for what is said after him', async () => {
    const t = await make();
    const now = await t.say();
    const same = t.over();
    await t.ends();
    expect(t.over()).toBe(same);
    await t.hear('and the price');
    expect(now.heard).toBe('and the price');
  });

  it('finishes and then listens, when it is turned off or cannot be done', async () => {
    for (const how of ['setting', 'one turn', 'provider', 'microphone'] as const) {
      const t = await make({ canTalkOver: how !== 'provider' });
      if (how === 'setting') await t.settings.set('talkOver', false);
      if (how === 'one turn') await t.settings.set('micSession', 'one-turn' as never);
      t.breakMic(how === 'microphone');
      const now = await t.say();
      expect(t.voice.snapshot.micLive, how).toBe(false);
      t.breakMic(false);
      await t.ends();
      expect(t.voice.snapshot.micLive, how).toBe(true);
      await t.hear('hello');
      expect(now.heard, how).toBe('hello');
    }
  });

  it('closes the microphone and his mouth when the call ends', async () => {
    const t = await make();
    const now = await t.say();
    t.voice.endSession();
    await t.settle();
    expect(now).toEqual({ done: true, heard: '' });
    expect(t.voice.snapshot.micLive).toBe(false);
    expect(t.log.at(-1)).toBe('stopped');
  });

  it('is not open to anything but a call', async () => {
    const t = await make();
    t.voice.endSession();
    await t.say();
    expect(t.voice.snapshot.micLive).toBe(false);
  });
});

describe('cutting ElevenLabs off', () => {
  const globals = globalThis as unknown as Record<string, unknown>;
  const before = globals['Audio'];
  const made: Array<{ currentTime: number; duration: number; playing: boolean }> = [];
  beforeEach(() => {
    made.length = 0;
    globals['Audio'] = class { currentTime = 3; duration = 6; playing = false; playbackRate = 1; constructor() { made.push(this); } addEventListener() {} play() { this.playing = true; return Promise.resolve(); } pause() { this.playing = false; } };
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined });
  });
  afterEach(() => { globals['Audio'] = before; vi.unstubAllGlobals(); });

  it('ends the sentence for whoever was waiting on it', async () => {
    const tts = new ElevenLabsTextToSpeech({ invoke: (async () => btoa('x')) as never });
    const speaking = tts.speak('hello', { voiceId: 'v' });
    await vi.waitFor(() => expect(made[0]?.playing).toBe(true));
    expect(tts.progress).toBe(0.5);
    tts.pause();
    expect(made[0]?.playing).toBe(false);
    tts.resume();
    expect(made[0]).toMatchObject({ playing: true, currentTime: 2.6 });
    tts.cancel();
    await expect(speaking).resolves.toBeUndefined();
  });
});
