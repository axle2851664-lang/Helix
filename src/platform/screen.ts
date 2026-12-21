import type { Foreground, PasswordProbe } from '../screen/policy.js';
import type { CapturedFrame, ScreenPort } from '../screen/ScreenWatch.js';

import { tauriInvoke, type TauriInvoke } from './TauriPlatform.js';

/**
 * Reading the screen, from the web side.
 *
 * EVERY FAILURE HERE RESOLVES TOWARDS NOT LOOKING. A probe that throws
 * reports `unavailable`, which the gate treats as a refusal. A capture that
 * throws returns null, which drops the frame. There is no error path that
 * ends with Victor looking at something it could not vet - which is the
 * opposite of the usual rule for a bridge, where swallowing an error and
 * carrying on is the kind thing to do.
 *
 * NOTHING UNREDACTED CROSSES THIS BOUNDARY. The shell paints the password
 * boxes black on the raw pixels before it encodes anything, so the worst this
 * file can receive is a frame with no picture in it and a count explaining
 * why. It cannot receive a frame that was not vetted, because one is never
 * made.
 */

export class ShellScreen implements ScreenPort {
  readonly #invoke: TauriInvoke | null;

  constructor(invoke: TauriInvoke | null = tauriInvoke()) {
    this.#invoke = invoke;
  }

  get available(): boolean {
    return this.#invoke !== null;
  }

  async look(): Promise<{ foreground: Foreground; password: PasswordProbe }> {
    const nothing = {
      foreground: { app: '', title: '' },
      password: 'unavailable' as const,
    };
    if (this.#invoke === null) return nothing;
    try {
      const raw = await this.#invoke<unknown>('screen_look');
      if (raw === null || typeof raw !== 'object') return nothing;
      const record = raw as Record<string, unknown>;
      return {
        foreground: readForeground(record['foreground']),
        password: readProbe(record['password']),
      };
    } catch {
      return nothing;
    }
  }

  async grab(): Promise<CapturedFrame | null> {
    if (this.#invoke === null) return null;
    try {
      const raw = await this.#invoke<unknown>('screen_grab');
      return readFrame(raw);
    } catch {
      return null;
    }
  }
}

function readForeground(raw: unknown): Foreground {
  if (raw === null || typeof raw !== 'object') return { app: '', title: '' };
  const record = raw as Record<string, unknown>;
  const app = record['app'];
  const title = record['title'];
  return {
    app: typeof app === 'string' ? app : '',
    title: typeof title === 'string' ? title : '',
  };
}

/**
 * Anything that is not one of the two definite answers is `unavailable`.
 *
 * Including an answer that is missing, misspelled or of the wrong type. The
 * failure mode this avoids is a typo somewhere turning into "there was no
 * password box here".
 */
function readProbe(raw: unknown): PasswordProbe {
  if (raw === 'clear') return 'clear';
  if (raw === 'in-a-password-field') return 'in-a-password-field';
  return 'unavailable';
}

function readFrame(raw: unknown): CapturedFrame | null {
  if (raw === null || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  const png = record['png'];
  const width = record['width'];
  const height = record['height'];
  const found = record['found'];
  const painted = record['painted'];
  const at = record['at'];
  if (typeof png !== 'string') return null;
  if (typeof width !== 'number' || typeof height !== 'number') return null;
  if (typeof found !== 'number' || typeof painted !== 'number') return null;
  if (typeof at !== 'number') return null;
  // A frame with counts that do not match comes back deliberately, carrying
  // no picture, so the reason can be shown. Passing it through rather than
  // nulling it is what lets the watch say what happened.
  if (png === '' && painted >= found) return null;
  return { png, width, height, found, painted, at };
}
