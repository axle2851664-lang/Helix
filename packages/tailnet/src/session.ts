import { IDLE } from './state.js';
import type { NodeFailure, PeerReachability, TailnetStatus } from './state.js';

/**
 * Driving the network helper, and refusing to overstate what it reported.
 *
 * The helper is a separate process speaking one JSON object per line. This
 * class owns the small amount of judgement in that exchange: which lines move
 * the state, which do not, and — most of it — what may not be concluded.
 *
 * ## The auth key goes on stdin, never in the arguments
 *
 * On a borrowed computer the process list is readable by every other user on
 * the machine. A key passed as a command-line argument is a key handed to
 * anyone with a terminal, and a key on a drive that gets plugged into other
 * people's machines is exactly the key that must not be. `start()` takes the
 * key and hands it to `writeConfig`; it never reaches `spawn`.
 *
 * A local TCP port would be worse again, since any process on the host could
 * connect to it.
 *
 * ## The residue path is recorded before anything else
 *
 * The helper emits its temporary state directory as its first line, before it
 * has tried to reach the network. That ordering is deliberate on both sides: if
 * the helper is killed rather than exiting, its own cleanup never runs, and the
 * only record of what to delete is the one this process already holds.
 */
export interface HelperProcess {
  /** Write the single configuration line. The only path the key travels. */
  writeConfig(line: string): Promise<void>;
  /** Resolves when the process exits. */
  readonly exited: Promise<number>;
  /** Ask it to stop, so an ephemeral node goes offline and is reaped. */
  stop(): Promise<void>;
}

export interface SessionEffects {
  /**
   * Launch the helper for this host, or null when the drive carries no build
   * for it. Never given the key.
   */
  spawn(onLine: (line: string) => void): Promise<HelperProcess | null>;
  /** Record a host artefact for later cleanup. Called before the network is tried. */
  recordResidue(path: string): void;
}

export interface SessionOptions {
  readonly hostname: string;
  readonly timeoutSeconds?: number;
}

export class TailnetSession {
  #status: TailnetStatus = IDLE;
  readonly #effects: SessionEffects;
  readonly #options: SessionOptions;
  #helper: HelperProcess | null = null;

  constructor(effects: SessionEffects, options: SessionOptions) {
    this.#effects = effects;
    this.#options = options;
  }

  get status(): TailnetStatus {
    return this.#status;
  }

  /**
   * Join the network.
   *
   * Returns when the helper has either come up or failed. An empty key fails
   * here rather than being sent, because an empty key is a paired-ness question
   * and not a network one.
   */
  async start(authKey: string): Promise<TailnetStatus> {
    if (authKey === '') return this.#fail('no-key');

    this.#status = { ...IDLE, node: 'starting' };

    let settle: (status: TailnetStatus) => void;
    const settled = new Promise<TailnetStatus>((resolve) => {
      settle = resolve;
    });

    const helper = await this.#effects.spawn((line) => {
      const next = this.#consume(line);
      if (next !== null) settle(next);
    });
    if (helper === null) return this.#fail('helper-missing');
    this.#helper = helper;

    // The key's only journey. Not argv, not a port, not a file.
    await helper.writeConfig(
      JSON.stringify({
        authKey,
        hostname: this.#options.hostname,
        // Always true: a node that outlives the session is a node in the
        // device list, which is the thing being avoided.
        ephemeral: true,
        timeoutSeconds: this.#options.timeoutSeconds ?? 45,
      }),
    );

    void helper.exited.then(() => {
      // A helper that exits while still starting died; one that exits after a
      // clean 'down' did what it was told.
      if (this.#status.node === 'starting') settle(this.#fail('helper-died'));
      else if (this.#status.node === 'up') this.#status = { ...this.#status, node: 'stopped' };
    });

    return settled;
  }

  /**
   * Record that the other assistant answered, or did not.
   *
   * Separate from the node state on purpose, and only ever set from a real
   * exchange with the other side. Nothing about this node coming up may set it:
   * that inference is the fabrication the brief rules out.
   */
  notePeer(reachability: PeerReachability): TailnetStatus {
    if (this.#status.node !== 'up') {
      // A peer verdict while this node is down is meaningless, and recording it
      // would let a stale "answered" outlive the connection that earned it.
      return this.#status;
    }
    this.#status = { ...this.#status, peer: reachability };
    return this.#status;
  }

  /** Leave the network, so the ephemeral node goes offline and is reaped. */
  async stop(): Promise<TailnetStatus> {
    if (this.#helper !== null) {
      await this.#helper.stop();
      this.#helper = null;
    }
    if (this.#status.failure === null) {
      this.#status = { ...this.#status, node: 'stopped', peer: 'unknown' };
    }
    return this.#status;
  }

  /**
   * One line from the helper. Returns a settled status, or null to keep waiting.
   *
   * Unparseable lines are ignored rather than treated as failures: the helper's
   * output is a protocol this code owns both ends of, and a line it cannot read
   * is a bug to find in testing, not a network event to report to the user.
   */
  #consume(line: string): TailnetStatus | null {
    let event: unknown;
    try {
      event = JSON.parse(line);
    } catch {
      return null;
    }
    if (typeof event !== 'object' || event === null) return null;
    const record = event as Record<string, unknown>;

    switch (record['kind']) {
      case 'residue': {
        const path = record['path'];
        if (typeof path !== 'string' || path === '') return null;
        this.#status = { ...this.#status, stateDirectory: path };
        // Recorded now, before the network is tried, so a killed helper still
        // leaves a cleanable trail.
        this.#effects.recordResidue(path);
        return null;
      }
      case 'up': {
        const addrs = record['addrs'];
        const addresses = Array.isArray(addrs) ? addrs.filter((a): a is string => typeof a === 'string') : [];
        // An 'up' with no address is not up. The helper should not send one,
        // and if it does, believing it would put AXUM on a network it has no
        // address on.
        if (addresses.length === 0) return this.#fail('tailnet-refused');
        this.#status = { ...this.#status, node: 'up', addresses, failure: null };
        return this.#status;
      }
      case 'error': {
        const reason = typeof record['reason'] === 'string' ? record['reason'] : '';
        return this.#fail(classify(reason));
      }
      case 'down': {
        if (this.#status.node === 'up') {
          this.#status = { ...this.#status, node: 'stopped', peer: 'unknown' };
        }
        return null;
      }
      default:
        return null;
    }
  }

  #fail(failure: NodeFailure): TailnetStatus {
    this.#status = { ...this.#status, node: 'failed', peer: 'unknown', failure, addresses: [] };
    return this.#status;
  }
}

/**
 * Turn the helper's reason into one of the failures AXUM can explain.
 *
 * Deliberately a short list of substrings rather than a parse of Tailscale's
 * error text: the text is not a contract and will change. Anything unrecognised
 * becomes `tailnet-refused`, whose sentence names both of the likely causes
 * rather than guessing one.
 */
function classify(reason: string): NodeFailure {
  const text = reason.toLowerCase();
  if (text.includes('deadline') || text.includes('timeout') || text.includes('timed out')) {
    return 'tailnet-timeout';
  }
  if (text.includes('stdin') || text.includes('no auth key') || text.includes('no hostname')) {
    return 'helper-died';
  }
  return 'tailnet-refused';
}
