/**
 * A picture drawn by the graphics card, kept going.
 *
 * The card can be taken away at any time and it is nobody's fault: Windows resets
 * the driver when it is slow to answer, the computer sleeps, or too many
 * pictures are open and the oldest is dropped. It used to be the end of the
 * picture until Victor was started again. Now a new canvas is made and all of it
 * is drawn again, and only when that keeps failing is it said that it cannot be.
 *
 * A canvas is made here for each try, since one that has lost the card may never
 * get it back. It is given back when it is finished with and not left for the
 * browser to find, which is how so many came to be open at once.
 */
export interface Drawing { dispose(): void }
export interface Keeping<T extends Drawing> {
  /** A canvas in its place, underneath whatever is over it. */
  readonly canvas: () => HTMLCanvasElement;
  /** Throws where this computer cannot. `light` asks for less of the card. */
  readonly make: (canvas: HTMLCanvasElement, light: boolean) => T;
  /** There is one to draw with, and nothing has been put in it yet. */
  readonly ready: (drawing: T, canvas: HTMLCanvasElement, light: boolean) => void;
  /** There is none for now. */
  readonly gone: () => void;
  /** It has been tried enough. */
  readonly failed: (why: string) => void;
  readonly hidden?: () => boolean;
  readonly now?: () => number;
  readonly later?: (what: () => void, ms: number) => () => void;
}
const WAITS_MS = [250, 1_000, 3_000, 8_000];
/** Losses further apart than this have nothing to do with each other. */
const TOGETHER_MS = 2 * 60_000;
const HIDDEN_MS = 1_000;

export function keepDrawing<T extends Drawing>(it: Keeping<T>): () => void {
  const now = it.now ?? (() => performance.now());
  const later = it.later ?? ((what, ms) => { const timer = setTimeout(what, ms); return () => clearTimeout(timer); });
  const hidden = it.hidden ?? (() => document.hidden);
  let stopped = false;
  let cancel: (() => void) | null = null;
  let release: (() => void) | null = null;
  let losses: number[] = [];
  let reason = '';

  const again = () => {
    losses = [...losses.filter((at) => now() - at < TOGETHER_MS), now()];
    const wait = WAITS_MS[losses.length - 1];
    if (wait === undefined) return it.failed(reason);
    cancel = later(start, wait);
  };
  const start = (): void => {
    cancel = null;
    if (stopped) return;
    // Nobody is looking, and a computer that is asleep has no card to give.
    if (losses.length > 0 && hidden()) { cancel = later(start, HIDDEN_MS); return; }
    const canvas = it.canvas();
    const light = losses.length >= 2;
    let drawing: T;
    try {
      drawing = it.make(canvas, light);
    } catch (error) {
      canvas.remove();
      reason = error instanceof Error ? error.message : String(error);
      // The first time, it is that this computer cannot. After a loss, it may only not be back yet.
      if (losses.length === 0) return it.failed(reason);
      return again();
    }
    const lost = (event: Event) => {
      const said = (event as WebGLContextEvent).statusMessage;
      reason = `The graphics card keeps dropping the picture.${said ? ` It says: ${said}.` : ''}`;
      release?.();
      it.gone();
      again();
    };
    canvas.addEventListener('webglcontextlost', lost);
    release = () => {
      release = null;
      // First, or giving it back would look like losing it.
      canvas.removeEventListener('webglcontextlost', lost);
      drawing.dispose();
      canvas.remove();
    };
    it.ready(drawing, canvas, light);
  };
  start();
  return () => {
    stopped = true;
    cancel?.();
    release?.();
  };
}
/** Gives the card back at once. */
export const giveBack = (gl: WebGLRenderingContext | WebGL2RenderingContext | null): void => { gl?.getExtension('WEBGL_lose_context')?.loseContext(); };
