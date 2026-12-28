import { MODEL, VOICE } from './protocol.js';
import type { KokoroVoice } from './KokoroVoice.js';

/**
 * Why George is not talking, step by step.
 *
 * He is made of several parts, and when any one of them is not there he falls
 * back to a Windows voice without a word. The user then has a robot and no
 * reason. This walks the whole chain and says which step failed, in words, so
 * that one button and one paragraph are enough to know what is wrong.
 */
export interface Step {
  readonly what: string;
  readonly ok: boolean | 'warn';
  readonly says: string;
}
export interface Checked {
  readonly steps: readonly Step[];
  readonly ok: boolean;
  /** One sentence: what to do about it. */
  readonly verdict: string;
}
const FILES = ['onnx/model_fp16.onnx', `voices/${VOICE}.bin`, 'tokenizer.json'] as const;
/** What each should weigh, near enough to catch a file that stopped half way. */
const size = (bytes: number): string => (bytes < 1e6 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1e6).toFixed(1)} MB`);
const LEAST_RUNTIME = 1_000_000;
const LEAST: Readonly<Record<string, number>> = { 'onnx/model_fp16.onnx': 100_000_000, [`voices/${VOICE}.bin`]: 400_000, 'tokenizer.json': 2_000 };

export interface CheckOptions {
  readonly voice: KokoroVoice;
  readonly fetch?: typeof globalThis.fetch;
  readonly base?: string;
  readonly now?: () => number;
  /** What the player's sound card is doing, after he has tried to speak. */
  readonly sound?: () => { state: string; spoken: number };
}

/** One file, by asking for its first few bytes: a HEAD can be answered differently. */
async function askFor(get: typeof globalThis.fetch, base: string, path: string): Promise<Step> {
  const url = new URL(path, base);
  const name = path.split('/').at(-1) as string;
  try {
    const response = await get(url, { headers: { Range: 'bytes=0-63' } });
    const type = response.headers.get('content-type') ?? '';
    if (!response.ok) return { what: name, ok: false, says: `The file is not there (${response.status}).` };
    // A missing file under a single-page app is answered with the app itself.
    if (type.includes('html')) return { what: name, ok: false, says: 'That address gives back the application, which means the file is missing.' };
    const whole = Number(/\/(\d+)$/.exec(response.headers.get('content-range') ?? '')?.[1] ?? response.headers.get('content-length') ?? 0);
    const wanted = LEAST[path.replace(`models/${MODEL}/`, '')] ?? (path.includes('ort-wasm') ? LEAST_RUNTIME : 0);
    if (whole > 0 && whole < wanted) return { what: name, ok: false, says: `Only ${size(whole)} of it is there, so it did not finish downloading. Delete public/models and start Victor again.` };
    return { what: name, ok: true, says: whole > 0 ? `There, ${size(whole)}.` : 'There.' };
  } catch (error) {
    return { what: name, ok: false, says: `It could not be read: ${error instanceof Error ? error.message : String(error)}` };
  }
}

export async function checkGeorge(options: CheckOptions): Promise<Checked> {
  const get = options.fetch ?? globalThis.fetch.bind(globalThis);
  const base = options.base ?? document.baseURI;
  const now = options.now ?? (() => Date.now());
  const steps: Step[] = [];

  const sound = typeof AudioContext !== 'undefined';
  const worker = typeof Worker !== 'undefined';
  steps.push({ what: 'This computer', ok: sound && worker, says: sound && worker ? 'Can make sound and run a thread of its own.' : `Missing ${[sound ? '' : 'sound', worker ? '' : 'threads'].filter((one) => one !== '').join(' and ')}.` });
  const many = typeof crossOriginIsolated === 'boolean' && crossOriginIsolated;
  const cores = typeof navigator === 'undefined' ? 0 : navigator.hardwareConcurrency ?? 0;
  steps.push({ what: 'Cores', ok: many && cores >= 4 ? true : 'warn', says: `${cores} on this computer, shared between threads: ${many ? 'yes' : 'no'}.${many && cores >= 4 ? '' : ' He will be slower, which can make him give up part way.'}` });

  const files = await Promise.all(FILES.map((path) => askFor(get, base, `models/${MODEL}/${path}`)));
  // Not under the model: it sits beside it, and without it the error a person
  // sees is "no available backend found", which reads as a broken model.
  const runtime = await askFor(get, base, 'onnx/ort-wasm-simd-threaded.wasm');
  steps.push(...files, { ...runtime, what: 'Speech runtime' });

  const missing = files.some((one) => one.ok !== true);
  if (missing) {
    return { steps, ok: false, verdict: 'George is not on this computer. Close Victor, run `npm run tauri:dev` again and let it finish fetching: it is 156 MB and only happens once.' };
  }
  const available = options.voice.isAvailable();
  if (!available.available) {
    steps.push({ what: 'Ready to speak', ok: false, says: available.reason ?? 'Not available.' });
    return { steps, ok: false, verdict: available.reason ?? 'George cannot run on this computer at the moment.' };
  }

  const from = now();
  try {
    await options.voice.speak('Good evening, sir. George here.');
    const took = ((now() - from) / 1000).toFixed(1);
    const heard = options.sound?.();
    steps.push({ what: 'Speaking', ok: true, says: `He said a sentence, in ${took} seconds.` });
    if (heard !== undefined) {
      const quiet = heard.state !== 'running' || heard.spoken <= 0;
      steps.push({ what: 'Sound', ok: quiet ? 'warn' : true, says: heard.spoken <= 0 ? 'No sound was handed to the sound card.' : `${heard.spoken.toFixed(1)} seconds of sound, and the sound card is ${heard.state}.` });
      if (heard.state === 'suspended') return { steps, ok: false, verdict: 'He spoke, but Windows is holding the sound back until something is clicked in the window. Click anywhere in Victor and try again.' };
    }
    return { steps, ok: true, verdict: `George works. He took ${took} seconds to say one sentence${Number(took) > 6 ? ', which is slow enough that he may be passed over mid-reply on a call' : ''}.` };
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    steps.push({ what: 'Speaking', ok: false, says: why });
    return { steps, ok: false, verdict: `George broke while speaking: ${why}` };
  }
}
