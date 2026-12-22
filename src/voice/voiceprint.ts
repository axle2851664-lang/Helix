/**
 * Telling whether the voice talking is the one that enrolled.
 *
 * READ THIS BEFORE TRUSTING IT WITH ANYTHING.
 *
 * This is a tripwire, not a lock. It compares pitch and the shape of the
 * spectrum, which is a real signal and a weak one: another person with a
 * similar voice can pass it, a cold can fail it, and a recording of the
 * right voice played back defeats it completely. Nothing here is defence
 * against someone who has decided to get in.
 *
 * That is not a flaw in the design, because the voice is not what keeps
 * anyone out - the passcode is. The voice only decides *when* to ask for
 * the passcode. A weak signal gating a strong check is a sound
 * arrangement; the same signal used as the check itself would be
 * security theatre, and would be described here as such.
 *
 * It runs entirely on this machine and the profile never leaves it. There
 * is no provider call in this file and no parameter that could carry
 * audio anywhere - a voice profile is biometric data, and the version of
 * this that sends it away for a better comparison is not worth having.
 *
 * WHY TWO FEATURES AND NOT ONE. Pitch alone is nearly useless: it moves
 * with mood, time of day and how near the microphone is, and millions of
 * people share any given value. The spectral envelope carries timbre -
 * roughly, the shape of the speaker's vocal tract - which is far more
 * particular to a person and much steadier within one. Pitch is kept
 * because it is cheap and catches the obvious cases.
 */

/** Hz. Below this is rumble, above it is not a speaking voice. */
const MIN_PITCH_HZ = 60;
const MAX_PITCH_HZ = 400;

/** Frames shorter than this cannot be judged and are not guessed at. */
export const MIN_UTTERANCE_MS = 700;

/** How many bands the spectrum is reduced to. */
const BANDS = 16;

/** Below this, a frame is silence and contributes nothing. */
const SILENCE_RMS = 0.01;

export interface Voiceprint {
  /** Median pitch across voiced frames, in Hz. */
  pitchHz: number;
  /** How much the pitch moves, in Hz. A person is not a tone generator. */
  pitchSpreadHz: number;
  /** Log energy per band, normalised. The timbre of the voice. */
  bands: number[];
  /** How many voiced frames went into this. More is steadier. */
  frames: number;
}

export interface Comparison {
  /** 0 is identical. Above `threshold` is a different voice. */
  distance: number;
  matches: boolean;
  /** Why, in words, for the log and for the person. */
  reason: string;
}

/* ------------------------------------------------------------------ */
/* Signal bits                                                         */
/* ------------------------------------------------------------------ */

export function rms(frame: Float32Array): number {
  let total = 0;
  for (const sample of frame) total += sample * sample;
  return Math.sqrt(total / Math.max(1, frame.length));
}

/**
 * Fundamental frequency by autocorrelation.
 *
 * Returns null for silence and for frames with no clear period, which is
 * most consonants. A detector that returned its best guess for every frame
 * would fill the profile with noise from the unvoiced ones.
 */
export function pitchOf(frame: Float32Array, sampleRate: number): number | null {
  if (rms(frame) < SILENCE_RMS) return null;

  const minLag = Math.floor(sampleRate / MAX_PITCH_HZ);
  const maxLag = Math.min(Math.floor(sampleRate / MIN_PITCH_HZ), frame.length - 1);
  if (maxLag <= minLag) return null;

  let bestLag = -1;
  let bestScore = 0;

  /*
    Properly normalised, so the score is a correlation coefficient in
    [-1, 1] and the threshold below means the same thing at any volume
    and any frame length. An unnormalised sum grows with both, which
    makes any fixed threshold meaningless.
  */
  for (let lag = minLag; lag <= maxLag; lag += 1) {
    let correlation = 0;
    let energyA = 0;
    let energyB = 0;
    for (let i = 0; i + lag < frame.length; i += 1) {
      const a = frame[i] ?? 0;
      const b = frame[i + lag] ?? 0;
      correlation += a * b;
      energyA += a * a;
      energyB += b * b;
    }
    const denominator = Math.sqrt(energyA * energyB);
    const score = denominator > 0 ? correlation / denominator : 0;
    if (score > bestScore) {
      bestScore = score;
      bestLag = lag;
    }
  }

  // A weak best peak means there was no real period, only the least bad
  // lag. Reporting it would be inventing a pitch for a consonant.
  if (bestLag < 0 || bestScore < 0.5) return null;

  return sampleRate / bestLag;
}

/** Magnitude spectrum, by a plain radix-2 FFT on the next power of two. */
export function spectrum(frame: Float32Array): number[] {
  let size = 1;
  while (size < frame.length) size *= 2;

  const real = new Float64Array(size);
  const imag = new Float64Array(size);
  for (let i = 0; i < frame.length; i += 1) {
    // Hann window, so the edges of the frame do not ring across the bands.
    const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / Math.max(1, frame.length - 1));
    real[i] = (frame[i] ?? 0) * window;
  }

  for (let i = 1, j = 0; i < size; i += 1) {
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [real[i], real[j]] = [real[j] as number, real[i] as number];
      [imag[i], imag[j]] = [imag[j] as number, imag[i] as number];
    }
  }

  for (let length = 2; length <= size; length <<= 1) {
    const angle = (-2 * Math.PI) / length;
    for (let i = 0; i < size; i += length) {
      for (let k = 0; k < length / 2; k += 1) {
        const cos = Math.cos(angle * k);
        const sin = Math.sin(angle * k);
        const aReal = real[i + k] as number;
        const aImag = imag[i + k] as number;
        const bReal = real[i + k + length / 2] as number;
        const bImag = imag[i + k + length / 2] as number;
        const tReal = bReal * cos - bImag * sin;
        const tImag = bReal * sin + bImag * cos;
        real[i + k] = aReal + tReal;
        imag[i + k] = aImag + tImag;
        real[i + k + length / 2] = aReal - tReal;
        imag[i + k + length / 2] = aImag - tImag;
      }
    }
  }

  const half = size / 2;
  const out: number[] = new Array(half);
  for (let i = 0; i < half; i += 1) {
    out[i] = Math.hypot(real[i] as number, imag[i] as number);
  }
  return out;
}

/**
 * The spectrum reduced to a few log-spaced bands.
 *
 * Log-spaced because hearing is, and because the detail that separates one
 * voice from another sits low. Normalised to sum to one, so speaking
 * louder or standing nearer does not read as a different person.
 */
export function bandsOf(frame: Float32Array, sampleRate: number): number[] {
  const magnitudes = spectrum(frame);
  const nyquist = sampleRate / 2;
  const lowest = 80;
  const bands = new Array<number>(BANDS).fill(0);

  for (let b = 0; b < BANDS; b += 1) {
    const from = lowest * (nyquist / lowest) ** (b / BANDS);
    const to = lowest * (nyquist / lowest) ** ((b + 1) / BANDS);
    const fromBin = Math.floor((from / nyquist) * magnitudes.length);
    const toBin = Math.min(magnitudes.length, Math.ceil((to / nyquist) * magnitudes.length));

    let total = 0;
    for (let i = fromBin; i < toBin; i += 1) total += magnitudes[i] ?? 0;
    bands[b] = Math.log1p(total / Math.max(1, toBin - fromBin));
  }

  const sum = bands.reduce((a, b) => a + b, 0);
  return sum > 0 ? bands.map((value) => value / sum) : bands;
}

/* ------------------------------------------------------------------ */
/* Profiles                                                            */
/* ------------------------------------------------------------------ */

/**
 * Build a profile from recorded audio.
 *
 * Takes several recordings rather than one, because a profile from a
 * single phrase is a profile of that phrase: it learns the vowels in it
 * and rejects the person the moment they say something else.
 */
export function profileFrom(
  recordings: ReadonlyArray<Float32Array>,
  sampleRate: number,
): Voiceprint | null {
  const frameSize = Math.floor(sampleRate * 0.04);
  const pitches: number[] = [];
  const bandTotals = new Array<number>(BANDS).fill(0);
  let voiced = 0;

  for (const recording of recordings) {
    for (let start = 0; start + frameSize <= recording.length; start += frameSize) {
      const frame = recording.subarray(start, start + frameSize);
      if (rms(frame) < SILENCE_RMS) continue;

      const pitch = pitchOf(frame, sampleRate);
      if (pitch !== null) pitches.push(pitch);

      const bands = bandsOf(frame, sampleRate);
      for (let b = 0; b < BANDS; b += 1) bandTotals[b] = (bandTotals[b] ?? 0) + (bands[b] ?? 0);
      voiced += 1;
    }
  }

  if (voiced === 0 || pitches.length === 0) return null;

  pitches.sort((a, b) => a - b);
  const median = pitches[Math.floor(pitches.length / 2)] ?? 0;
  const spread =
    Math.sqrt(
      pitches.reduce((total, value) => total + (value - median) ** 2, 0) / pitches.length,
    ) || 1;

  return {
    pitchHz: median,
    pitchSpreadHz: spread,
    bands: bandTotals.map((total) => total / voiced),
    frames: voiced,
  };
}

/**
 * How far a sample is from the enrolled voice.
 *
 * Pitch is scored against the spread seen at enrolment rather than a fixed
 * number of Hz: a person whose pitch moves a lot should not be challenged
 * for moving it a lot.
 */
export function compare(
  profile: Voiceprint,
  sample: Voiceprint,
  threshold = 1,
): Comparison {
  const pitchGap = Math.abs(profile.pitchHz - sample.pitchHz);
  const pitchScore = pitchGap / Math.max(12, profile.pitchSpreadHz * 2);

  let timbre = 0;
  for (let b = 0; b < BANDS; b += 1) {
    timbre += ((profile.bands[b] ?? 0) - (sample.bands[b] ?? 0)) ** 2;
  }
  const timbreScore = Math.sqrt(timbre) * 12;

  /*
    Timbre carries more weight than pitch, because it is the more
    particular of the two. Pitch is kept as a cheap sanity check rather
    than as the decision.
  */
  const distance = pitchScore * 0.35 + timbreScore * 0.65;

  return {
    distance,
    matches: distance <= threshold,
    reason:
      distance <= threshold
        ? 'The voice matches the enrolled one.'
        : pitchScore > timbreScore
          ? 'The pitch is well outside the enrolled range.'
          : 'The voice has a different timbre to the enrolled one.',
  };
}
