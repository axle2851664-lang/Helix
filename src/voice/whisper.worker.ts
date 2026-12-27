import { env, pipeline } from '@huggingface/transformers';

/**
 * Hearing, in a thread of its own.
 *
 * It takes about a second to make out a sentence. Done where the window is
 * drawn, everything stopped for that second each time somebody finished
 * speaking, and he fell silent if he was in the middle of saying something.
 */
export type ToEars =
  | { readonly do: 'load'; readonly base: string; readonly model: string; readonly threads: number }
  | { readonly do: 'hear'; readonly id: number; readonly samples: Float32Array<ArrayBuffer> };
export type FromEars =
  | { readonly is: 'loading'; readonly part: number }
  | { readonly is: 'ready' }
  | { readonly is: 'broken'; readonly why: string }
  | { readonly is: 'heard'; readonly id: number; readonly text: string }
  | { readonly is: 'failed'; readonly id: number; readonly why: string };

type Transcribe = (samples: Float32Array) => Promise<{ text: string }>;
const tell = (message: FromEars) => (self as unknown as Worker).postMessage(message);
const why = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 300);
let ears: Promise<Transcribe> | null = null;

async function load(base: string, model: string, threads: number): Promise<Transcribe> {
  // From Victor's own folder, and nowhere else. The content policy permits no
  // other, and it is what makes this genuinely on this computer.
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  // A path and not a full address: given an address, transformers.js never
  // looks for the file, finds no tokenizer, and fails much later for it.
  env.localModelPath = new URL('models/', base).pathname;
  const wasm = env.backends.onnx.wasm;
  if (wasm) {
    // Or it is fetched from a CDN, which the policy blocks, and the failure
    // reads as "no available backend".
    wasm.wasmPaths = new URL('onnx/', base).href;
    wasm.numThreads = threads;
  }
  return (await pipeline('automatic-speech-recognition', model, {
    // The weights that the fetch script installs.
    dtype: 'fp32',
    progress_callback: (info: unknown) => {
      const value = (info as { progress?: unknown }).progress;
      if (typeof value === 'number') tell({ is: 'loading', part: value / 100 });
    },
  })) as unknown as Transcribe;
}

self.onmessage = ({ data }: MessageEvent<ToEars>) => {
  if (data.do === 'load') {
    ears = load(data.base, data.model, data.threads);
    ears.then(() => tell({ is: 'ready' }), (error: unknown) => tell({ is: 'broken', why: why(error) }));
    return;
  }
  void (async () => {
    try {
      if (ears === null) throw new Error('It was not loaded.');
      const { text } = await (await ears)(data.samples);
      tell({ is: 'heard', id: data.id, text });
    } catch (error) {
      tell({ is: 'failed', id: data.id, why: why(error) });
    }
  })();
};
