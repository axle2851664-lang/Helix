import { tauriInvoke } from './TauriPlatform.js';

/** Fill the whole screen, or stop. Resolves with which it is now. */
export async function setWindowFullScreen(on: boolean): Promise<boolean> {
  const invoke = tauriInvoke();
  try {
    if (invoke !== null) return await invoke<boolean>('frame_fullscreen', { on });
    if (on) await document.documentElement.requestFullscreen();
    else if (document.fullscreenElement !== null) await document.exitFullscreen();
    return on;
  } catch {
    // It stayed as it was, which is what the button then says.
    return false;
  }
}
