import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ActivityManager } from '../core/ActivityManager.js';
import { EventBus } from '../core/EventBus.js';
import { Logger } from '../core/Logger.js';
import { SettingsManager } from '../settings/SettingsManager.js';
import { MemoryKeyValueStore } from '../storage/KeyValueStore.js';
import type { SpeechToTextProvider } from './types.js';
import { VoiceManager } from './VoiceManager.js';
import { VoiceWatch } from './VoiceWatch.js';
import type { VoiceIdentity } from './VoiceIdentity.js';

/**
 * Victor listens after the sphere is tapped and at no other time.
 */
const logger = new Logger('test', { level: 'ERROR', sinks: [] });

async function make() {
  const settings = new SettingsManager({ store: new MemoryKeyValueStore(), logger });
  await settings.load();
  await settings.set('speechToTextProvider', 'browser' as never);
  let open = 0;
  let opening: (() => void) | null = null;
  let end: () => void = () => {};
  const stt = {
    id: 'fake', name: 'Fake', processing: 'local', requiresNetwork: false,
    get listening() {
      return open > 0;
    },
    isAvailable: () => ({ available: true }),
    slow: false,
    async start(handlers: { onEnd: () => void }) {
      if (this.slow) await new Promise<void>((resolve) => (opening = resolve));
      open += 1;
      end = () => handlers.onEnd();
    },
    stop() {
      if (open > 0) open -= 1;
      end();
    },
  };
  const voice = new VoiceManager({
    settings, logger, activity: new ActivityManager(), isOnline: () => true,
    stt: stt as unknown as SpeechToTextProvider,
  });
  return { voice, stt, open: () => open, finishOpening: () => opening?.() };
}

describe('the sphere is the only way in', () => {
  it('starts with the microphone closed and refuses to open it', async () => {
    const { voice, open } = await make();
    expect(voice.sessionOpen).toBe(false);
    await expect(voice.listen()).rejects.toThrow(/tap the sphere/);
    expect(open()).toBe(0);
  });

  it('opens after a tap, and closes at once when told to', async () => {
    const { voice, open } = await make();
    voice.beginSession();
    const heard = voice.listen();
    await vi.waitFor(() => expect(voice.snapshot.micLive).toBe(true));
    voice.endSession();
    await heard;
    expect(open()).toBe(0);
    expect(voice.snapshot.micLive).toBe(false);
    await expect(voice.listen()).rejects.toThrow(/tap the sphere/);
  });

  it('does not open late when stopped while the device was still opening', async () => {
    const { voice, stt, open, finishOpening } = await make();
    stt.slow = true;
    voice.beginSession();
    const heard = voice.listen();
    await vi.waitFor(() => { finishOpening(); }, 50).catch(() => undefined);
    voice.endSession();
    finishOpening();
    await heard;
    expect(open()).toBe(0);
    expect(voice.snapshot.micLive).toBe(false);
  });
});

describe('the voice check', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('closes a microphone that arrives after it was stopped', async () => {
    const stopped = vi.fn();
    let give: (stream: unknown) => void = () => {};
    vi.stubGlobal('navigator', {
      mediaDevices: { getUserMedia: () => new Promise((resolve) => (give = resolve)) },
    });
    const watch = new VoiceWatch({
      identity: { active: true } as unknown as VoiceIdentity, logger, bus: new EventBus(),
    });
    const starting = watch.start();
    await watch.stop();
    give({ getTracks: () => [{ stop: stopped }] });
    expect(await starting).toBe(false);
    expect(stopped).toHaveBeenCalledOnce();
    expect(watch.listening).toBe(false);
  });
});

/** A new way to open a microphone has to be added here on purpose. */
it('nothing else in Victor asks for a microphone', () => {
  const root = join(__dirname, '..');
  const asks: string[] = [];
  const walk = (folder: string) => {
    for (const name of readdirSync(folder)) {
      const path = join(folder, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.tsx?$/.test(name) && !/\.test\./.test(name)) {
        const text = readFileSync(path, 'utf8');
        if (/getUserMedia\(|voice\.listen\(|voiceWatch\.start\(|beginSession\(\)/.test(text)) {
          asks.push(path.slice(root.length + 1).replace(/\\/g, '/'));
        }
      }
    }
  };
  walk(root);
  expect(asks.sort()).toEqual([
    'camera/CameraManager.ts', // The camera. Asks for video only.
    'core/VictorKernel.ts', // Runs the voice check while the microphone is live.
    'voice/Call.ts', // The call, which only a tap on a sphere starts.
    'voice/ElevenLabsProvider.ts',
    'voice/LocalWhisperProvider.ts',
    'voice/VoiceManager.ts', // Holds the door the two providers are behind.
    'voice/VoiceWatch.ts',
    'voice/record.ts', // Recording a phrase in Settings, on its own button.
  ]);
  expect(readFileSync(join(root, 'camera/CameraManager.ts'), 'utf8')).not.toMatch(/audio: true/);
});
