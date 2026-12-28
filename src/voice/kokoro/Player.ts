import { rmsFromBytes } from '../silence.js';
import { every } from '../steady.js';
import { RATE } from './protocol.js';

const REWIND_S = 0.4;
const LEVEL_MS = 50;

/** Says pieces of sound one after another, as they come. Can be held. */
export class Player {
  #context: AudioContext | null = null;
  #analyser: AnalyserNode | null = null;
  #waiting: AudioBuffer[] = [];
  #now: { source: AudioBufferSourceNode; buffer: AudioBuffer; from: number; began: number } | null = null;
  #held: { buffer: AudioBuffer; from: number } | null = null;
  #stopLevel: (() => void) | null = null;
  #paused = false;
  /** How many have been said to the end. */
  #said = 0;
  #spokenFor = 0;
  level = 0;
  onLevel: ((level: number) => void) | null = null;
  /** Nothing is left to say. More may be on its way. */
  onEmpty: (() => void) | null = null;

  get said(): number {
    return this.#said;
  }
  /** How far through the piece being said, 0 to 1. */
  get within(): number {
    const [buffer, at] = this.#now !== null && this.#context !== null
      ? [this.#now.buffer, this.#now.from + this.#context.currentTime - this.#now.began]
      : [this.#held?.buffer, this.#held?.from ?? 0];
    return buffer === undefined ? 0 : Math.min(1, at / buffer.duration);
  }
  /** What the sound card is doing: none yet, running, or held by the browser. */
  get state(): 'none' | AudioContextState {
    return this.#context?.state ?? 'none';
  }
  /** Seconds of sound handed to it since it began. */
  get spoken(): number {
    return this.#spokenFor;
  }
  get empty(): boolean {
    return this.#now === null && this.#held === null && this.#waiting.length === 0;
  }

  add(samples: Float32Array<ArrayBuffer>): void {
    const context = (this.#context ??= new AudioContext());
    // Asked for a gesture first, and there has been one: he was called.
    if (!this.#paused) void context.resume().catch(() => undefined);
    this.#spokenFor += samples.length / RATE;
    const buffer = context.createBuffer(1, samples.length, RATE);
    buffer.copyToChannel(samples, 0);
    this.#waiting.push(buffer);
    this.#measure(context);
    this.#next();
  }

  #next(): void {
    if (this.#paused || this.#now !== null) return;
    const held = this.#held;
    this.#held = null;
    const buffer = held?.buffer ?? this.#waiting.shift();
    const context = this.#context;
    if (buffer === undefined || context === null || this.#analyser === null) return;
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.#analyser);
    const playing = { source, buffer, from: held?.from ?? 0, began: context.currentTime };
    this.#now = playing;
    source.onended = () => {
      if (this.#now !== playing) return;
      this.#now = null;
      this.#said += 1;
      this.#next();
      if (this.empty) this.onEmpty?.();
    };
    source.start(0, playing.from);
  }

  pause(): void {
    if (this.#paused) return;
    this.#paused = true;
    const now = this.#now;
    if (now === null || this.#context === null) return;
    this.#now = null;
    // From a moment before, so that no word is lost to having been stopped.
    this.#held = { buffer: now.buffer, from: Math.max(0, now.from + this.#context.currentTime - now.began - REWIND_S) };
    now.source.stop();
  }
  resume(): void {
    if (!this.#paused) return;
    this.#paused = false;
    this.#next();
  }

  stop(): void {
    const now = this.#now;
    this.#now = null;
    this.#held = null;
    this.#waiting = [];
    this.#paused = false;
    this.#said = 0;
    now?.source.stop();
    this.#stopLevel?.();
    this.#stopLevel = null;
    this.level = 0;
    this.onLevel?.(0);
  }

  /** How loud he really is, for the sphere and for telling him from others. */
  #measure(context: AudioContext): void {
    if (this.#analyser === null) {
      this.#analyser = context.createAnalyser();
      this.#analyser.fftSize = 1024;
      this.#analyser.connect(context.destination);
    }
    if (this.#stopLevel !== null) return;
    const analyser = this.#analyser;
    const bytes = new Uint8Array(analyser.fftSize);
    this.#stopLevel = every(LEVEL_MS, () => {
      analyser.getByteTimeDomainData(bytes);
      // As ElevenLabs is measured, so that the sphere moves as much for either.
      this.level = Math.min(1, rmsFromBytes(bytes) * 4);
      this.onLevel?.(this.level);
    });
  }
}
