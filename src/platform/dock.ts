import { tauriInvoke, type TauriInvoke } from './TauriPlatform.js';

/**
 * The always-on dock, from the web side.
 *
 * Victor keeps running when his window is closed, and a small undecorated
 * window stays at the edge of the screen as the way back in. All of that is
 * the shell's work; this is the narrow set of calls the interface makes.
 *
 * EVERY ONE OF THESE IS A NO-OP IN A BROWSER, and that is reported rather
 * than hidden. A page cannot create an always-on-top window outside itself,
 * cannot stay running once it is closed, and cannot put an icon in the
 * system tray. `dockAvailable()` says so, and the interface says so too -
 * a toggle that silently does nothing is worse than an absent one.
 */

export interface DockState {
  showing: boolean;
  mainVisible: boolean;
}

export function dockAvailable(invoke: TauriInvoke | null = tauriInvoke()): boolean {
  return invoke !== null;
}

async function call<T>(
  command: string,
  invoke: TauriInvoke | null,
  fallback: T,
  args?: Record<string, unknown>,
): Promise<T> {
  const target = invoke ?? tauriInvoke();
  if (target === null) return fallback;

  try {
    return (args === undefined
      ? await target(command)
      : await target(command, args)) as T;
  } catch {
    // A shell command that failed is a dock that is not there. Reporting it
    // as "not showing" is true, and is what the interface can act on.
    return fallback;
  }
}

export async function dockState(invoke?: TauriInvoke | null): Promise<DockState> {
  return call<DockState>('dock_state', invoke ?? null, { showing: false, mainVisible: true });
}

export async function showDock(invoke?: TauriInvoke | null): Promise<void> {
  await call<null>('dock_show', invoke ?? null, null);
}

export async function hideDock(invoke?: TauriInvoke | null): Promise<void> {
  await call<null>('dock_hide', invoke ?? null, null);
}

export async function openMainWindow(invoke?: TauriInvoke | null): Promise<void> {
  await call<null>('dock_open_main', invoke ?? null, null);
}

export async function hideMainWindow(invoke?: TauriInvoke | null): Promise<void> {
  await call<null>('dock_hide_main', invoke ?? null, null);
}

/**
 * Make room beside the sphere for the dock's own menu, or take it back.
 *
 * The dock window is sized to the sphere, so a menu drawn inside it would
 * be clipped to a 132px square. The window grows leftward instead and the
 * sphere stays exactly where it was, so the cursor is still over the thing
 * it right-clicked.
 *
 * It grows on demand rather than staying wide because that window sits on
 * top of everything: the empty part of it is invisible but not harmless,
 * and it would take clicks meant for whatever is behind it.
 *
 * Which side it grew on comes back, because now that the sphere can be
 * dragged anywhere, leftward is not always possible: against the left edge
 * of the screen the menu has to open rightward instead, and the layout has
 * to be told which it got.
 */
export async function dockMenu(
  open: boolean,
  invoke?: TauriInvoke | null,
): Promise<DockSide> {
  const side = await call<string>('dock_menu', invoke ?? null, 'left', { open });
  return side === 'right' ? 'right' : 'left';
}

/** Which side of the sphere the menu opened on. */
export type DockSide = 'left' | 'right';

/**
 * Hand the window over to the operating system to be dragged.
 *
 * The drag itself is not ours: once this is called the window follows the
 * pointer until the button comes up, and the webview stops seeing events
 * for the duration. That is why where it ended up is read back from the
 * window afterwards rather than tracked here - the only thing that knows
 * is the window.
 */
export async function dragDock(): Promise<void> {
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow().startDragging();
  } catch {
    // No shell. In a browser the sphere simply does not move, which is the
    // honest behaviour: a page cannot move its own window.
  }
}

/** Remember where the sphere has been put, so it is there next time. */
export async function rememberDock(invoke?: TauriInvoke | null): Promise<void> {
  await call<null>('dock_remember', invoke ?? null, null);
}

/** What the dock's sphere should be showing. */
export interface DockVoice {
  listening: boolean;
  speaking: boolean;
  /** On a call, whatever he is doing in it. */
  live: boolean;
  /** He has a question nobody has answered. */
  asking: boolean;
}

/**
 * Press the sphere: wake the microphone, open nothing.
 *
 * Unlike the rest of this file a failure is NOT swallowed. The others are
 * about a window that may or may not be there, where "it did not happen" is
 * a fair answer. This one is the user talking to Victor, and a press that
 * quietly did nothing is the worst possible outcome - the sphere would look
 * broken with no way to find out why. The caller shows what comes back.
 */
export async function summonVoice(invoke?: TauriInvoke | null): Promise<string | null> {
  const target = invoke ?? tauriInvoke();
  if (target === null) return 'Victor is not running in the desktop app.';

  try {
    await target('dock_summon');
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/** Tell the small sphere how the call is going. Sent by the main window. */
export async function reportCall(
  state: DockVoice,
  invoke?: TauriInvoke | null,
): Promise<void> {
  await call<null>('dock_voice', invoke ?? null, null, { ...state });
}

/**
 * Put a line beside the small sphere, when the main window is away and there
 * is nowhere else to read it.
 */
export async function sayOnDock(text: string, invoke?: TauriInvoke | null): Promise<void> {
  await call<null>('dock_say', invoke ?? null, null, { text });
}

export async function quitVictor(invoke?: TauriInvoke | null): Promise<void> {
  await call<null>('dock_quit', invoke ?? null, null);
}

/**
 * Is this window the dock rather than the main one?
 *
 * The hash, because the one bundle serves both windows and the shell opens
 * the dock at `index.html#dock`. A second HTML entry point would mean a
 * second build target for one component.
 */
export function isDockWindow(location: { hash: string } = window.location): boolean {
  return location.hash === '#dock';
}

/* ------------------------------------------------------------------ */
/* Starting at login                                                  */
/* ------------------------------------------------------------------ */

export interface AutostartStatus {
  enabled: boolean;
  /** False where there is nothing to register: anywhere but Windows, and
      in a browser. A dead switch is worse than an absent one. */
  supported: boolean;
  /** Exactly what is, or would be, written to the registry. Shown, because
      a feature that edits the registry should say what it put there. */
  command: string | null;
}

const NO_AUTOSTART: AutostartStatus = { enabled: false, supported: false, command: null };

export async function autostartStatus(invoke?: TauriInvoke | null): Promise<AutostartStatus> {
  return call<AutostartStatus>('autostart_status', invoke ?? null, NO_AUTOSTART);
}

/**
 * Turn starting at login on or off.
 *
 * Returns the status the shell read back *after* the change, rather than
 * the one that was asked for. A write the registry refused has to leave the
 * switch off, not on, or the interface is telling the person something that
 * will not happen tomorrow morning.
 *
 * `null` means the shell is not there at all, which the caller shows as the
 * feature being unavailable rather than as a failure.
 */
export async function setAutostart(
  enabled: boolean,
  invoke?: TauriInvoke | null,
): Promise<AutostartStatus | null> {
  const target = invoke ?? tauriInvoke();
  if (target === null) return null;

  return (await target(enabled ? 'autostart_enable' : 'autostart_disable')) as AutostartStatus;
}
