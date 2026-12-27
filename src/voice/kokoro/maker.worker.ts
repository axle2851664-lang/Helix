import { AutoTokenizer, env, StyleTextToSpeech2Model, Tensor } from '@huggingface/transformers';
import { phonemize } from 'phonemizer';
import { MODEL, RATE, VOICE, type FromMaker, type ToMaker } from './protocol.js';
import { asSaid, inPieces, inSounds } from './speakable.js';

/**
 * The British voice, made in a thread of its own.
 *
 * Making a second of speech keeps several processor cores busy for most of
 * one. Done where the window is drawn, Windows would call Victor frozen every
 * time he spoke.
 *
 * It all happens here. The words are not sent anywhere, and the model is read
 * from Victor's own folder.
 */
const STYLE = 256;
/** The most sounds it can take at once. */
const MOST_SOUNDS = 509;

type Loaded = {
  readonly model: (input: Record<string, Tensor>) => Promise<{ waveform: Tensor }>;
  readonly tokens: (text: string, options: { truncation: boolean }) => { input_ids: Tensor };
  readonly style: Float32Array;
};

const tell = (message: FromMaker, give: Transferable[] = []) => (self as unknown as Worker).postMessage(message, give);
const why = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 300);

let loaded: Promise<Loaded> | null = null;
const stopped = new Set<number>();

async function load(base: string, threads: number): Promise<Loaded> {
  // From Victor's own folder and nowhere else, as with the ears.
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  env.useBrowserCache = false;
  env.localModelPath = new URL('models/', base).pathname;
  const wasm = env.backends.onnx.wasm;
  if (wasm) {
    wasm.wasmPaths = new URL('onnx/', base).href;
    wasm.numThreads = threads;
  }
  const [model, tokens, style] = await Promise.all([
    // Half precision on disk and whole when it runs: half the download of the
    // full one and just as fast. The smallest one is not quick enough to talk.
    StyleTextToSpeech2Model.from_pretrained(MODEL, { dtype: 'fp16', device: 'wasm' }),
    AutoTokenizer.from_pretrained(MODEL),
    fetch(new URL(`models/${MODEL}/voices/${VOICE}.bin`, base)).then((response) => response.arrayBuffer()),
  ]);
  return { model: model as unknown as Loaded['model'], tokens: tokens as unknown as Loaded['tokens'], style: new Float32Array(style) };
}

/** Without the silence it puts round everything, which on a call is waiting. */
function trimmed(samples: Float32Array, ends: boolean): Float32Array<ArrayBuffer> {
  const step = RATE / 100;
  const quiet = (from: number) => {
    let sum = 0;
    for (let i = from; i < from + step; i += 1) sum += (samples[i] ?? 0) ** 2;
    return Math.sqrt(sum / step) < 0.006;
  };
  let from = 0;
  while (from + step < samples.length && quiet(from)) from += step;
  let to = samples.length - step;
  while (to > from && quiet(to)) to -= step;
  return samples.slice(Math.max(0, from - 4 * step), Math.min(samples.length, to + step + (ends ? 24 : 8) * step));
}

async function say(id: number, text: string, speed: number): Promise<void> {
  const { model, tokens, style } = await (loaded as Promise<Loaded>);
  const pieces = inPieces(asSaid(text));
  const letters = pieces.reduce((sum, piece) => sum + piece.text.length, 0);
  tell({ is: 'plan', id, letters: pieces.map((piece) => piece.text.length) });
  let through = 0;
  for (const piece of pieces) {
    // So that being told to stop is heard between one and the next.
    await new Promise((resolve) => setTimeout(resolve));
    if (stopped.delete(id)) return;
    const began = performance.now();
    const sounds = await inSounds(piece.text, (words) => phonemize(words, 'en'));
    through += piece.text.length;
    if (sounds === '') continue;
    const { input_ids: ids } = tokens(sounds, { truncation: true });
    const at = STYLE * Math.min(Math.max((ids.dims.at(-1) ?? 2) - 2, 0), MOST_SOUNDS);
    const { waveform } = await model({
      input_ids: ids,
      style: new Tensor('float32', style.slice(at, at + STYLE), [1, STYLE]),
      speed: new Tensor('float32', [speed], [1]),
    });
    if (stopped.delete(id)) return;
    const samples = trimmed(waveform.data as Float32Array, piece.ends);
    tell({ is: 'piece', id, samples, took: performance.now() - began, through: through / letters }, [samples.buffer]);
  }
  stopped.delete(id);
  tell({ is: 'done', id });
}

let line: Promise<void> = Promise.resolve();
self.onmessage = ({ data }: MessageEvent<ToMaker>) => {
  if (data.do === 'load') {
    loaded = load(data.base, data.threads);
    loaded.then(() => tell({ is: 'ready' }), (error: unknown) => tell({ is: 'broken', why: why(error) }));
  } else if (data.do === 'stop') {
    stopped.add(data.id);
  } else {
    line = line.then(() => say(data.id, data.text, data.speed)).catch((error: unknown) => tell({ is: 'failed', id: data.id, why: why(error) }));
  }
};
