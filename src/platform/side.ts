import { messageFrom } from '../ai/transport.js';
import type { SideAsk, SideState } from '../side/protocol.js';
import { tauriInvoke } from './TauriPlatform.js';

/** The side chat's window, from the web side. */
export function isSideWindow(): boolean {
  return typeof window !== 'undefined' && window.location.hash === '#side';
}

/** Null when it worked, or what to say when it did not. */
async function call(command: string, args?: Record<string, unknown>): Promise<string | null> {
  const invoke = tauriInvoke();
  if (invoke === null) return 'The side chat is only in the desktop app.';
  try {
    await invoke(command, args);
    return null;
  } catch (error) {
    return messageFrom(error);
  }
}

export const openSide = () => call('side_open');
export const closeSide = () => call('side_close');
export const askVictor = (ask: SideAsk) => call('side_ask', { ask });
export const tellSide = (state: SideState) => call('side_tell', { state });

/** Hear one of the two events. Returns how to stop. */
export function hear(event: 'side:ask' | 'side:state', handler: (payload: unknown) => void): () => void {
  let stop: (() => void) | undefined;
  let live = true;
  void import('@tauri-apps/api/event')
    .then(({ listen }) => listen<unknown>(event, (message) => handler(message.payload)))
    .then((unlisten) => {
      if (live) stop = unlisten;
      else unlisten();
    })
    .catch(() => undefined);
  return () => {
    live = false;
    stop?.();
  };
}
