import { existsSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Allowance } from '../allowance.js';
import { BackedVoice } from '../BackedVoice.js';
import { judge } from '../interruption.js';
import { LocalVoice } from '../LocalVoice.js';
import { selectVoice } from '../selectVoice.js';
import type { SpeechVoice, TextToSpeechProvider } from '../types.js';
import { BRITISH, CutShort, fromThere, KokoroVoice, type Maker } from './KokoroVoice.js';
import type { Player } from './Player.js';
import { MODEL, VOICE, type FromMaker, type ToMaker } from './protocol.js';
import { asSaid, inPieces, inSounds } from './speakable.js';

const settle = async () => { for (let i = 0; i < 40; i += 1) await Promise.resolve(); };
const DAVID: SpeechVoice = { id: 'david', name: 'Microsoft David - English (United States)', lang: 'en-US', local: true };

/** The voice, joined to something that says it made what it was asked to. */
function make(options: { missing?: boolean; cores?: boolean; always?: () => boolean } = {}) {
  const sent: ToMaker[] = [];
  const makers: Array<Maker & { say: (message: FromMaker) => void; ended: boolean }> = [];
  const player = {
    added: 0, said: 0, within: 0, level: 0.3, empty: true, held: false, onLevel: null, onEmpty: null as (() => void) | null, stopped: 0,
    add() { this.added += 1; this.empty = false; },
    finish() { this.said = this.added; this.empty = true; this.onEmpty?.(); },
    pause() { this.held = true; }, resume() { this.held = false; },
    stop() { this.stopped += 1; this.added = 0; this.said = 0; this.empty = true; },
  };
  const voice = new KokoroVoice({
    player: player as unknown as Player,
    manyCores: () => options.cores ?? true,
    ...(options.always === undefined ? {} : { always: options.always }),
    // What Vite and Tauri both answer for a file that is not there.
    fetch: (async () => new Response('', { headers: { 'content-type': options.missing === true ? 'text/html' : 'application/octet-stream' } })) as typeof fetch,
    make: () => {
      const maker = { onmessage: null, onerror: null, ended: false, postMessage: (message: ToMaker) => void sent.push(message), terminate() { this.ended = true; }, say(message: FromMaker) { (this.onmessage as ((event: MessageEvent<FromMaker>) => void) | null)?.({ data: message } as MessageEvent<FromMaker>); } };
      makers.push(maker as never);
      return maker as never;
    },
  });
  const id = () => (sent.filter((message) => message.do === 'say').at(-1) as { id: number }).id;
  const piece = (through: number, took = 1000, seconds = 3) => makers.at(-1)?.say({ is: 'piece', id: id(), samples: new Float32Array(seconds * 24_000), took, through });
  /** Say something and have the maker ready for it. */
  const say = async (text = 'One thing. Another thing.') => {
    const state = { done: false, error: null as unknown };
    void voice.speak(text).then(() => { state.done = true; }, (error: unknown) => { state.error = error; });
    await settle();
    makers.at(-1)?.say({ is: 'ready' });
    await settle();
    return state;
  };
  return { voice, player, sent, makers, id, piece, say };
}

beforeEach(() => {
  vi.stubGlobal('AudioContext', class {});
  vi.stubGlobal('document', { baseURI: 'http://localhost:5173/' });
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('words made ready to be said', () => {
  it.each([
    ['It is $499.99.', 'It is 499 dollars and 99 cents.'], ['It costs \u00a31.', 'It costs 1 pound.'], ['A $2.5 million house.', 'A 2 point 5 million dollars house.'],
    ['At 3:05 pm.', 'At 3 oh 5 P M'], ['It is 9:00.', "It is 9 o'clock."], ['By 7 a.m. tomorrow', 'By 7 A M tomorrow'],
    ['In 1905 and 2026.', 'In 19 oh 5 and 20 26.'], ['There were 1,250 people.', 'There were 1250 people.'], ['In 2000.', 'In 2000.'],
    ['About 11.5 hours, 70%.', 'About 11 point 5 hours, 70 percent.'], ['Dr. Hale, on Dec. 30th.', 'Doctor Hale, on December 30th.'],
    ['See [the page](https://a.example/b).', 'See the page.'], ['See https://www.example.com/a?b=c now', 'See example.com now'], ['**Yes**, it is `on`.', 'Yes, it is on.'],
    ['- Milk\n- Eggs', 'Milk\nEggs'], ['It is on \u2014 finally', 'It is on, finally'],
  ])('%s', (text, said) => expect(asSaid(text)).toBe(said));

  it('starts with a short phrase, where a person would draw breath', () => {
    expect(inPieces('A black hole is a place where gravity is so strong that nothing gets out. They form when large stars collapse.').map((piece) => piece.text)).toEqual([
      'A black hole is a place,', 'where gravity is so strong that nothing gets out.', 'They form when large stars collapse.',
    ]);
    expect(inPieces('My voice is George, on this computer.').map((piece) => piece.text)).toEqual(['My voice is George, on this computer.']);
  });
  it('loses nothing, and never asks for more than can be said at once', () => {
    const long = `${'This one goes on and on without ever stopping to breathe at all '.repeat(12)}and then ends. Then 3.5 more, e.g. this!`;
    const pieces = inPieces(long);
    expect(pieces.map((piece) => piece.text).join(' ').replace(/[,\s]+/g, ' ')).toBe(long.replace(/[,\s]+/g, ' '));
    expect(Math.max(...pieces.map((piece) => piece.text.length))).toBeLessThanOrEqual(171);
    expect(inPieces('...')).toEqual([]);
  });
  it('keeps the marks that say where to pause, among the sounds', async () => {
    expect(await inSounds('Yes, now. "Really?"', async (words) => [`<${words}>`])).toBe('<Yes>, <now>. "<\u0279eally>?"'.replace('<\u0279', '<R'));
  });
});

describe('the British voice', () => {
  it('says each piece as it comes, and is done when the last has been heard', async () => {
    const t = make();
    const now = await t.say();
    t.piece(0.4);
    t.piece(1);
    expect(t.player.added).toBe(2);
    t.makers[0]?.say({ is: 'done', id: t.id() });
    await settle();
    expect(now.done).toBe(false);
    t.player.finish();
    await settle();
    expect(now.done).toBe(true);
    expect(t.voice.speaking).toBe(false);
  });

  it('is there once it has been fetched, and does its best on one core', async () => {
    expect(await make().voice.listVoices()).toEqual([BRITISH]);
    expect(await make({ missing: true }).voice.listVoices()).toEqual([]);
    const one = make({ cores: false });
    expect(await one.voice.listVoices()).toEqual([BRITISH]);
    await one.say();
    expect(one.sent[0]).toMatchObject({ do: 'load', threads: 1 });
  });

  it('is cut off at once, even before a sound, and what comes late is not said', async () => {
    const t = make();
    const now = await t.say();
    const id = t.id();
    t.voice.cancel();
    await settle();
    expect(now.done).toBe(true);
    expect(t.sent.at(-1)).toEqual({ do: 'stop', id });
    t.makers[0]?.say({ is: 'piece', id, samples: new Float32Array(10), took: 1, through: 1 });
    expect(t.player.added).toBe(0);
  });

  it('says how far through it is', async () => {
    const t = make();
    await t.say();
    t.piece(0.4);
    t.piece(1);
    t.player.said = 1;
    t.player.within = 0.5;
    expect(t.voice.progress).toBeCloseTo(0.7);
  });

  it('is put away when it has not been wanted for a while, and comes back', async () => {
    vi.useFakeTimers();
    const t = make();
    await t.say();
    t.makers[0]?.say({ is: 'done', id: t.id() });
    await settle();
    await vi.advanceTimersByTimeAsync(6 * 60_000);
    expect(t.makers[0]?.ended).toBe(true);
    await t.say();
    expect(t.makers).toHaveLength(2);
  });

  it('steps aside for a while when the computer is hopeless, and a short word is no sign of it', async () => {
    vi.useFakeTimers();
    const t = make();
    await t.say();
    for (let i = 0; i < 6; i += 1) t.piece(0.1, 1500, 0.6);
    expect(t.voice.isAvailable().available).toBe(true);
    for (let i = 0; i < 4; i += 1) t.piece(0.5, 12_000, 3);
    expect(t.voice.isAvailable().available).toBe(false);
    await vi.advanceTimersByTimeAsync(3 * 60_000);
    expect(t.voice.isAvailable().available).toBe(true);
  });

  /**
   * Four cores with nothing else running make a second of speech in about one
   * and three quarters. That is slow, and it is still George, which is the
   * whole point of him.
   */
  it('stays for a pace a plain computer actually manages', async () => {
    const t = make();
    await t.say();
    for (let i = 0; i < 6; i += 1) t.piece(0.5, 5_250, 3);
    expect(t.voice.isAvailable().available).toBe(true);
    expect(t.voice.pace).toBeCloseTo(1.75, 1);
  });

  it('stays whatever his pace when he is asked for always', async () => {
    const t = make({ always: () => true });
    await t.say();
    for (let i = 0; i < 4; i += 1) t.piece(0.5, 30_000, 3);
    expect(t.voice.isAvailable().available).toBe(true);
    expect(t.voice.tooSlow).toBe(false);
  });
});

describe('the fast one, when that is what was chosen', () => {
  it('is used and George is not so much as started', async () => {
    const t = make();
    const windows: string[] = [];
    let george = false;
    const local = new LocalVoice({
      natural: t.voice, wanted: () => george,
      windows: { id: 'browser', name: 'Windows', processing: 'unknown', speaking: false, isAvailable: () => ({ available: true }), listVoices: async () => [DAVID], speak: async (text: string) => void windows.push(text), cancel: () => undefined } as unknown as TextToSpeechProvider,
    });
    expect((await local.listVoices()).map((one) => one.name)).toEqual([DAVID.name]);
    await local.prepare();
    expect(t.sent).toEqual([]);
    expect(await local.withoutNatural()).toBeNull();
    george = true;
    expect((await local.listVoices())[0]?.name).toContain('George');
  });
});

describe('and the ones Windows came with, behind it', () => {
  function both(options: Parameters<typeof make>[0] = {}) {
    const t = make(options);
    const windows: string[] = [];
    const local = new LocalVoice({
      natural: t.voice,
      windows: { id: 'browser', name: 'Windows', processing: 'unknown', speaking: false, isAvailable: () => ({ available: true }), listVoices: async () => [DAVID], speak: async (text: string, how?: { voiceId?: string }) => void windows.push(`${how?.voiceId}: ${text}`), cancel: () => undefined } as unknown as TextToSpeechProvider,
    });
    const allowance = new Allowance();
    const voice = new BackedVoice({ main: { id: 'e', name: 'ElevenLabs', speaking: false, isAvailable: () => ({ available: true }), listVoices: async () => [], speak: async () => { throw { message: 'quota', kind: 'spent' }; }, cancel: () => undefined } as unknown as TextToSpeechProvider, backup: local, allowance });
    return { ...t, local, windows, voice, allowance };
  }

  it('it is the one he uses when ElevenLabs runs out', async () => {
    const t = both();
    void t.voice.speak('One thing.');
    await settle();
    t.makers[0]?.say({ is: 'ready' });
    await settle();
    expect(t.sent.at(-1)).toMatchObject({ do: 'say', text: 'One thing.' });
    expect(t.windows).toEqual([]);
    expect(await t.voice.describe()).toMatch(/^My voice is George, on this computer\. ElevenLabs is out of credits/);
    expect(t.voice.voiceNow).toBe('kokoro');
  });

  it('without it, one of theirs says it, and he can say how to have it', async () => {
    const t = both({ missing: true });
    await t.voice.speak('One thing.');
    expect(t.windows).toEqual(['david: One thing.']);
    expect(await t.voice.withoutNatural()).toContain('is not on this computer yet');
    expect(await both().voice.withoutNatural()).toBeNull();
  });

  it('one that will not start is not waited for, nor said to be in use', async () => {
    const t = both();
    const speaking = t.voice.speak('One thing.');
    await settle();
    t.makers[0]?.say({ is: 'broken', why: 'no' });
    await speaking;
    expect(t.windows).toEqual(['david: One thing.']);
    expect(await t.voice.describe()).toMatch(/^My voice is Microsoft David.*George, the British voice, stopped working: The British voice could not be started\. no/);
  });

  it('stopping part-way, the rest is said and not all of it again', async () => {
    const t = both();
    const speaking = t.voice.speak('The first half of it. The second half of it.');
    await settle();
    t.makers[0]?.say({ is: 'ready' });
    await settle();
    t.piece(0.5);
    t.makers[0]?.say({ is: 'failed', id: t.id(), why: 'out of memory' });
    await settle();
    expect(t.windows).toEqual([]);
    t.player.finish();
    await speaking;
    expect(t.windows).toEqual(['david: The second half of it.']);
    expect(fromThere('one two three', 0)).toBe('one two three');
    expect(new CutShort('x', 'y').rest).toBe('y');
  });

  it('is the voice without ElevenLabs as well, and not only behind it', async () => {
    const t = both();
    expect(selectVoice(await t.local.listVoices())).toEqual(BRITISH);
    void t.local.speak('One thing.', { voiceId: BRITISH.id });
    await settle();
    t.makers[0]?.say({ is: 'ready' });
    await settle();
    expect(t.sent.at(-1)).toMatchObject({ do: 'say', text: 'One thing.' });
    expect(t.windows).toEqual([]);
  });

  it('is started with the call when it will be needed, and not when it will not', async () => {
    const t = both();
    await t.voice.prepare();
    expect(t.makers).toHaveLength(0);
    await t.allowance.rest({ message: 'quota', kind: 'spent' });
    void t.voice.prepare();
    await settle();
    expect(t.makers).toHaveLength(1);
  });
});

describe('changing their mind in one breath', () => {
  it.each([['Wait. Okay, go on.', 'go on'], ['Hold on, sorry, carry on', 'go on'], ['Wait.', 'hold'], ['Wait, go on to the next one', 'take'], ['Tell me how it can go on', 'take']])('%s', (heard, meant) => {
    expect(judge({ heard, saying: 'A black hole is a place.', progress: 0.5, afterMs: 900 }).meant).toBe(meant);
  });
});

describe('what has to agree', () => {
  const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');
  it('the files it asks for are the ones that are fetched', () => {
    const script = read('scripts/fetch-models.mjs');
    expect(script).toContain(`'${MODEL}'`);
    for (const file of [`voices/${VOICE}.bin`, 'onnx/model_fp16.onnx', 'tokenizer.json', 'tokenizer_config.json', 'config.json']) expect(script).toContain(`'${file}'`);
  });
  it('several cores are allowed with Vite and without it', () => {
    const { security } = (JSON.parse(read('src-tauri/tauri.conf.json')) as { app: { security: { headers: Record<string, string> } } }).app;
    for (const [name, value] of Object.entries(security.headers)) expect(read('vite.config.ts')).toContain(`'${name}': '${value}'`);
    expect(Object.keys(security.headers)).toHaveLength(2);
  });
  it('and are fetched by starting Victor, with nothing else to remember', () => {
    expect((JSON.parse(read('package.json')) as { scripts: Record<string, string> }).scripts['tauri:dev']).toMatch(/^node scripts\/fetch-models\.mjs --voice && tauri dev$/);
  });
  it('it is described', () => expect(existsSync(new URL('../../../docs/VOICE.md', import.meta.url))).toBe(true));
});
