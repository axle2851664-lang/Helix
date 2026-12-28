import { beforeAll, describe, expect, it } from 'vitest';
import { checkGeorge } from './check.js';
import type { KokoroVoice } from './KokoroVoice.js';

const BASE = 'http://victor.local/';
const WHOLE: Readonly<Record<string, number>> = { 'model_fp16.onnx': 163_000_000, 'bm_george.bin': 523_000, 'tokenizer.json': 1_200_000, 'ort-wasm-simd-threaded.wasm': 11_000_000 };
/** A server with everything on it, unless `missing` or `half` says otherwise. */
const server = ({ missing = [], half = [], gone = [] }: { missing?: string[]; half?: string[]; gone?: string[] } = {}): typeof globalThis.fetch =>
  (async (url: URL | string) => {
    const name = String(url).split('/').at(-1) as string;
    if (gone.includes(name)) return new Response('', { status: 404 });
    // A single-page app answers for a file it has not got with itself.
    if (missing.includes(name)) return new Response('<!doctype html><html></html>', { status: 200, headers: { 'content-type': 'text/html' } });
    const whole = half.includes(name) ? 400_000 : WHOLE[name] ?? 1_000_000;
    return new Response('x'.repeat(64), { status: 206, headers: { 'content-range': `bytes 0-63/${whole}`, 'content-type': 'application/octet-stream' } });
  }) as unknown as typeof globalThis.fetch;

const voice = (options: { speak?: () => Promise<void>; available?: { available: boolean; reason?: string } } = {}) =>
  ({
    isAvailable: () => options.available ?? { available: true },
    speak: options.speak ?? (async () => undefined),
  }) as unknown as KokoroVoice;
let clock = 0;
const now = () => (clock += 2_000);
const sound = (state = 'running', spoken = 1.8) => () => ({ state, spoken });

/** Node has no sound card and no workers; the browser this runs in does. */
beforeAll(() => {
  (globalThis as { AudioContext?: unknown }).AudioContext ??= class {};
  (globalThis as { Worker?: unknown }).Worker ??= class {};
});

describe('why George is not talking', () => {
  it('says he works, and how long he took', async () => {
    clock = 0;
    const got = await checkGeorge({ voice: voice(), fetch: server(), base: BASE, now, sound: sound() });
    expect(got.ok).toBe(true);
    expect(got.verdict).toContain('George works');
    expect(got.steps.filter((one) => one.ok === false)).toEqual([]);
    expect(got.steps.map((one) => one.what)).toContain('Speaking');
  });
  it('catches a file that is simply not there', async () => {
    const got = await checkGeorge({ voice: voice(), fetch: server({ missing: ['model_fp16.onnx'] }), base: BASE, now });
    expect(got.ok).toBe(false);
    expect(got.verdict).toContain('not on this computer');
    expect(got.steps.find((one) => one.what === 'model_fp16.onnx')?.says).toContain('the file is missing');
  });
  it('catches one that stopped half way down, which looks present', async () => {
    const got = await checkGeorge({ voice: voice(), fetch: server({ half: ['model_fp16.onnx'] }), base: BASE, now });
    expect(got.ok).toBe(false);
    expect(got.steps.find((one) => one.what === 'model_fp16.onnx')?.says).toContain('did not finish downloading');
  });
  it('says when the sound card is being held back, which is silence with no error', async () => {
    const got = await checkGeorge({ voice: voice(), fetch: server(), base: BASE, now, sound: sound('suspended', 1.5) });
    expect(got.ok).toBe(false);
    expect(got.verdict).toContain('Click anywhere in Victor');
  });
  it('repeats what broke while he spoke, rather than a shrug', async () => {
    const got = await checkGeorge({ voice: voice({ speak: () => Promise.reject(new Error('no available backend found')) }), fetch: server(), base: BASE, now });
    expect(got.ok).toBe(false);
    expect(got.verdict).toContain('no available backend found');
  });
  it('passes on why he says he cannot run at all', async () => {
    const got = await checkGeorge({ voice: voice({ available: { available: false, reason: 'This computer is too busy.' } }), fetch: server(), base: BASE, now });
    expect(got.verdict).toBe('This computer is too busy.');
  });
  it('notices the speech runtime being gone, which is the error nobody can read', async () => {
    const got = await checkGeorge({ voice: voice(), fetch: server({ gone: ['ort-wasm-simd-threaded.wasm'] }), base: BASE, now, sound: sound() });
    expect(got.steps.find((one) => one.what === 'Speech runtime')?.ok).toBe(false);
  });
});
