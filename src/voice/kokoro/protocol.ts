/** What passes between the voice and the thread it is made in. */
export type ToMaker =
  | { readonly do: 'load'; readonly base: string; readonly threads: number }
  | { readonly do: 'say'; readonly id: number; readonly text: string; readonly speed: number }
  | { readonly do: 'stop'; readonly id: number };

export type FromMaker =
  | { readonly is: 'ready' }
  | { readonly is: 'broken'; readonly why: string }
  /** `took` is how long it was in the making. `through`: how much of the text this ends. */
  | { readonly is: 'piece'; readonly id: number; readonly samples: Float32Array<ArrayBuffer>; readonly took: number; readonly through: number }
  /** What is going to be made, in letters, before any of it is. */
  | { readonly is: 'plan'; readonly id: number; readonly letters: readonly number[] }
  | { readonly is: 'done'; readonly id: number }
  | { readonly is: 'failed'; readonly id: number; readonly why: string };

export const RATE = 24_000;
/** Where it is kept, under the application's own `models` folder. */
export const MODEL = 'onnx-community/Kokoro-82M-v1.0-ONNX';
/**
 * Of its four British men, the one its makers grade highest. The other as good,
 * `bm_fable`, is a storyteller.
 */
export const VOICE = 'bm_george';
