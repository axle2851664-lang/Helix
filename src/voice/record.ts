/**
 * Getting a few seconds of audio out of the microphone.
 *
 * `MediaRecorder` into a blob, then decoded to samples, rather than
 * polling an analyser node. Polling drops whatever happens between reads,
 * which is fine for drawing a level meter and wrong for building a
 * voiceprint: the gaps are silent, they land in the profile as silence,
 * and the profile ends up describing a voice with holes in it.
 *
 * The stream is stopped in a `finally`. A microphone left open is an
 * indicator light that stays on after Victor has finished listening, and
 * there is no version of that which is acceptable.
 */

export interface Recording {
  samples: Float32Array;
  sampleRate: number;
  durationMs: number;
}

export interface Recorder {
  stop(): void;
  /** Resolves when stopped, with what was captured. */
  done: Promise<Recording>;
}

/** What the browser could not do, in words a person can act on. */
export class RecordingUnavailable extends Error {}

/**
 * Start recording. The caller decides when to stop.
 *
 * Deliberately not a "record for N seconds" helper: somebody reading a
 * phrase aloud takes as long as they take, and cutting them off mid-word
 * produces exactly the clipped take enrolment then refuses.
 */
export async function record(): Promise<Recorder> {
  if (typeof navigator === 'undefined' || navigator.mediaDevices?.getUserMedia === undefined) {
    throw new RecordingUnavailable('This browser will not give Victor a microphone.');
  }

  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const chunks: Blob[] = [];
  const startedAt = Date.now();

  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(stream);
  } catch (error) {
    for (const track of stream.getTracks()) track.stop();
    throw new RecordingUnavailable(
      error instanceof Error ? error.message : 'The microphone could not be opened.',
    );
  }

  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data);
  };

  const done = new Promise<Recording>((resolve, reject) => {
    recorder.onstop = () => {
      void (async () => {
        // Whatever happens to the audio, the microphone closes.
        try {
          const blob = new Blob(chunks, { type: recorder.mimeType });
          const context = new AudioContext();
          try {
            const decoded = await context.decodeAudioData(await blob.arrayBuffer());
            resolve({
              // Channel 0 only. A voiceprint from a mixdown of two
              // microphones is a print of the room as much as the person.
              samples: decoded.getChannelData(0),
              sampleRate: decoded.sampleRate,
              durationMs: Date.now() - startedAt,
            });
          } finally {
            void context.close();
          }
        } catch (error) {
          reject(
            error instanceof Error ? error : new Error('That recording could not be read.'),
          );
        } finally {
          for (const track of stream.getTracks()) track.stop();
        }
      })();
    };
  });

  recorder.start();

  return {
    stop: () => {
      if (recorder.state !== 'inactive') recorder.stop();
    },
    done,
  };
}
