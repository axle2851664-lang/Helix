/**
 * Victor's own place on the tailnet.
 *
 * A thin wrapper over the Rust commands, with one job of its own: turning
 * the helper's states into something a person can act on. The helper
 * reports what is true; this decides what to say about it.
 *
 * In a browser there is no helper, so everything here answers "not on a
 * desktop" rather than throwing. The settings panel shows that as a fact
 * about where Victor is running, not as a failure.
 */

export type LinkState =
  | 'off'
  | 'starting'
  | 'needs-login'
  | 'up'
  | 'unreachable'
  | 'stopped'
  | 'failed';

export interface LinkStatus {
  state: LinkState;
  /** Where to approve this machine. Only with 'needs-login'. */
  authUrl?: string;
  /** This machine's name on the tailnet. Only with 'up'. */
  name?: string;
  detail?: string;
}

const STATES: readonly LinkState[] = [
  'off',
  'starting',
  'needs-login',
  'up',
  'unreachable',
  'stopped',
  'failed',
];

/**
 * Normalise whatever came back.
 *
 * An unrecognised state is reported as a failure rather than passed
 * through: the panel decides what to show from this value, and a state it
 * has no case for would render as nothing at all, which looks like the
 * feature quietly not existing.
 */
export function toStatus(value: unknown): LinkStatus {
  const raw = (value ?? {}) as Record<string, unknown>;
  const state = typeof raw.state === 'string' ? raw.state : '';

  if (!STATES.includes(state as LinkState)) {
    return { state: 'failed', detail: 'Victor could not read the link\u2019s state.' };
  }

  return {
    state: state as LinkState,
    ...(typeof raw.authUrl === 'string' ? { authUrl: raw.authUrl } : {}),
    ...(typeof raw.name === 'string' ? { name: raw.name } : {}),
    ...(typeof raw.detail === 'string' ? { detail: raw.detail } : {}),
  };
}

/** What to say about a state, in words rather than a status code. */
export function describe(status: LinkStatus): string {
  switch (status.state) {
    case 'off':
    case 'stopped':
      return 'Victor is not on your private network.';
    case 'starting':
      return 'Joining your private network\u2026';
    case 'needs-login':
      return 'Approve this machine to finish joining.';
    case 'up':
      return status.name === undefined
        ? 'Victor is on your private network.'
        : `Victor is on your private network as ${status.name}.`;
    case 'unreachable':
      return status.detail ?? 'Victor cannot reach Tailscale.';
    case 'failed':
    default:
      return status.detail ?? 'Victor could not join your private network.';
  }
}

type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>;

/**
 * The desktop's invoke, or null in a browser.
 *
 * The presence of the module is not the test. `@tauri-apps/api` resolves
 * perfectly well in a browser build and in the test runner - it is in
 * `node_modules` either way - and calling through it there throws a
 * Tauri-internal error that gets shown to the user as if Victor were
 * broken. `withGlobalTauri` is off by default in Tauri 2, so the
 * reliable marker is the internals object the shell injects.
 */
async function tauri(): Promise<Invoke | null> {
  const runtime = globalThis as { __TAURI_INTERNALS__?: unknown };
  if (runtime.__TAURI_INTERNALS__ === undefined) return null;

  try {
    const api = await import('@tauri-apps/api/core');
    return api.invoke as Invoke;
  } catch {
    return null;
  }
}

export async function startLink(localPort: number, invoke?: Invoke): Promise<LinkStatus> {
  const call = invoke ?? (await tauri());
  if (call === null) return { state: 'off', detail: 'The link only runs on the desktop.' };

  try {
    return toStatus(await call('link_start', { localPort }));
  } catch (error) {
    return { state: 'failed', detail: error instanceof Error ? error.message : String(error) };
  }
}

export async function linkStatus(invoke?: Invoke): Promise<LinkStatus> {
  const call = invoke ?? (await tauri());
  if (call === null) return { state: 'off', detail: 'The link only runs on the desktop.' };

  try {
    return toStatus(await call('link_status'));
  } catch {
    return { state: 'off' };
  }
}

export async function stopLink(invoke?: Invoke): Promise<void> {
  const call = invoke ?? (await tauri());
  if (call === null) return;
  try {
    await call('link_stop');
  } catch {
    // Stopping something that is not running is not worth reporting.
  }
}
