import { TurnTimer, type TalkOver } from './overlap.js';
import { rmsFromBytes } from './silence.js';
import { every } from './steady.js';

const TICK_MS = 50;

/**
 * One turn on an open microphone: how loud it is, when it is over, and the
 * sound of it. Both recognisers that record use this and differ only in what
 * they do with the recording.
 *
 * Nothing is recorded before somebody might be talking, and what turns out to
 * be nobody is dropped where it is, unread.
 */
export class LiveTurn {
  readonly #stream: MediaStream;
  readonly #context: AudioContext;
  readonly #stopClock: () => void;
  #recording: { recorder: MediaRecorder; chunks: Blob[] } | null = null;

  constructor(stream: MediaStream, options: {
    over?: TalkOver | undefined;
    level: (level: number) => void;
    ended: (why: 'silence' | 'no-speech' | 'too-long') => void;
  }) {
    this.#stream = stream;
    const context = new AudioContext();
    this.#context = context;
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    context.createMediaStreamSource(stream).connect(analyser);
    const buffer = new Uint8Array(analyser.fftSize);
    const timer = new TurnTimer(options.over);
    if (options.over === undefined) this.#record();

    let over = false;
    // Not requestAnimationFrame, which stops in a window nobody can see and
    // would leave the microphone open and the turn never ending.
    this.#stopClock = every(TICK_MS, () => {
      if (over) return;
      analyser.getByteTimeDomainData(buffer);
      const level = rmsFromBytes(buffer);
      options.level(level);
      const { record, end } = timer.push(level, performance.now());
      if (record && this.#recording === null) this.#record();
      else if (!record) this.#drop();
      if (end === null) return;
      over = true;
      options.ended(end);
    });
  }

  #record(): void {
    const recorder = new MediaRecorder(this.#stream);
    const chunks: Blob[] = [];
    recorder.addEventListener('dataavailable', (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    });
    recorder.start();
    this.#recording = { recorder, chunks };
  }

  #drop(): void {
    const recording = this.#recording;
    this.#recording = null;
    if (recording === null) return;
    try {
      recording.recorder.stop();
    } catch {
      // Already stopped.
    }
  }

  /** Close the microphone. Resolves with what was recorded, if anything. */
  close(): Promise<Blob[]> {
    this.#stopClock();
    const recording = this.#recording;
    this.#recording = null;
    const recorded = recording === null || recording.recorder.state === 'inactive'
      ? Promise.resolve(recording?.chunks ?? [])
      : new Promise<Blob[]>((resolve) => {
          recording.recorder.addEventListener('stop', () => resolve(recording.chunks));
          try {
            recording.recorder.stop();
          } catch {
            resolve(recording.chunks);
          }
        });
    for (const track of this.#stream.getTracks()) {
      try {
        track.stop();
      } catch {
        // Already stopped.
      }
    }
    void this.#context.close().catch(() => undefined);
    return recorded;
  }
}
