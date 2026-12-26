import type { HardwareProfile } from '@hx/platform';
import type { DriveCatalogue, HostPlan } from '@hx/modelfit';

/**
 * AXUM's startup, as the seven steps the brief asks for.
 *
 * Written as a sequence with an explicit state rather than one long function,
 * for a reason that is specific to this program: AXUM starts on machines it has
 * never seen, from a drive that may be slow, half-full, or missing a build for
 * the host. Most of the ways it fails to start are ordinary and expected, and
 * the user is standing there waiting. **What it says while it is starting, and
 * what it says when it cannot finish, is most of the product.**
 *
 * A long function would report that by throwing, and a thrown error cannot say
 * "I got as far as reading the drive's configuration, so I know I am AXUM
 * version 0.1 and I know nothing else about you yet."
 *
 * ## Two properties this file exists to make structural
 *
 * **1. The password derives the key; it does not gate a window.**
 *
 * This was a real finding against an earlier sketch. If a password is checked
 * against a stored hash and the profile is then read, the password is a
 * *gate* — and anyone holding the drive can walk round a gate by reading the
 * files directly. The only version that means anything is one where the
 * password is the input to the key derivation and the proof of a correct
 * password is **that the profile decrypts at all**.
 *
 * So `authenticate` is not a stage. There is no stage that compares a password
 * to anything, because there is nothing stored to compare it to. The sequence
 * is: take the passphrase, derive, attempt decryption. A wrong passphrase
 * surfaces as `profile-undecryptable`, which is indistinguishable from a
 * corrupted profile — and that is correct, because to the cryptography they are
 * the same event.
 *
 * **2. A status may never claim more than the sequence has reached.**
 *
 * Before the profile is loaded, AXUM knows its own name and version and nothing
 * whatever about the person. The interesting failure is not a crash; it is a
 * greeting that reads as though the drive had been unlocked when it has not.
 * `describe()` is derived from the stage reached rather than written per
 * screen, so a screen cannot overstate it.
 */

/**
 * The steps, in order.
 *
 * `authenticate` from the brief's list is absent on purpose — see above. It
 * collapses into `derive-key` and `load-profile`, which is what authentication
 * actually is here.
 */
export type StartupStage =
  | 'resolve-root'
  | 'read-config'
  | 'derive-key'
  | 'load-profile'
  | 'start-interface'
  | 'start-engine';

export const STARTUP_STAGES: readonly StartupStage[] = [
  'resolve-root',
  'read-config',
  'derive-key',
  'load-profile',
  'start-interface',
  'start-engine',
];

/**
 * Why a start stopped.
 *
 * Each one is a sentence AXUM can say to someone standing at a borrowed
 * computer, which is the test for belonging on this list. "Unknown error" is
 * not on it.
 */
export type StartupFailure =
  | 'root-not-found'
  | 'config-unreadable'
  | 'config-unsupported-version'
  | 'profile-missing'
  | 'profile-undecryptable'
  | 'interface-unavailable';

/** What AXUM knows about itself before the drive is unlocked. Non-secret by definition. */
export interface DriveConfig {
  /** The config format version, so a newer drive in an older launcher says so. */
  readonly formatVersion: number;
  /** AXUM's own version, as shipped on this drive. */
  readonly appVersion: string;
  /** Present only so a user with two drives can tell them apart. Not a secret. */
  readonly driveLabel: string | null;
  /** What the drive carries, for the engine decision at the last stage. */
  readonly catalogue: DriveCatalogue;
  /**
   * Whether a profile has already been written here.
   *
   * Non-secret, and it has to be: the unlock screen must say whether the
   * passphrase it is asking for will *create* the profile or *open* it, and
   * nobody should type into a box that means something other than what they
   * think it means. Someone holding the computer can see the file exists
   * anyway, so stating it costs nothing.
   *
   * This lives on the config rather than being inferred from `state.profile`,
   * which was the first version's bug: `profile` is null before `load-profile`
   * by design, so a screen reading it concluded "first run" every single time —
   * and went on offering to create a profile that already existed.
   */
  readonly profileExists: boolean;
}

/**
 * The unlocked profile. Nothing here is readable before `load-profile`.
 *
 * The two secrets are separate fields rather than one credential because they
 * answer different questions and are revoked in different places — see
 * `PROFILE_KEEPS` in `@hx/portable` for why merging them makes the lost-drive
 * story wrong in both directions.
 */
export interface Profile {
  readonly preferences: Readonly<Record<string, unknown>>;
  /**
   * Authenticates *messages* to the other assistant. Present once this drive
   * has been paired with it.
   */
  readonly linkKey: Uint8Array | null;
  /**
   * Where the other assistant listens, e.g. `http://100.64.1.2:8765`.
   *
   * Kept beside the key and not in `preferences`, because the two are one
   * fact: a key with no address reaches nothing and an address with no key is
   * refused by it. Separate fields that must be set together are a pair of
   * fields that will one day be set apart.
   *
   * Inside the encrypted profile, like the key — an address on a private
   * network is not a secret in the way a key is, but it does say which
   * machines exist and where, which is not something a lost drive should
   * volunteer.
   */
  readonly victorOrigin: string | null;
  /**
   * Authenticates *joining the private network*. Present once the drive has
   * been given a key for one.
   *
   * A string rather than bytes because that is the form Tailscale issues it in
   * and the form the helper expects; re-encoding it would only create a place
   * for it to be re-encoded wrongly. It is held in memory for as long as the
   * session lasts, which is unavoidable — the helper needs it at every restart
   * — and it is never written outside the encrypted profile.
   */
  readonly tailnetAuthKey: string | null;
}

/**
 * The engine AXUM ended up with, which is allowed to be none.
 *
 * A borrowed machine with no build for its architecture, or too little memory
 * for the smallest model on the drive, is **not a failed start**. AXUM still
 * runs, still holds the profile, still writes notes, and still syncs when it
 * gets home. It simply cannot think locally, and says so.
 *
 * Treating that as a failure would be the easy mistake and the wrong one: it
 * would turn a usable program into a refusal on exactly the machines the drive
 * exists for.
 *
 * ## Why this is no longer just a drive plan
 *
 * It was, and the page showed why that was wrong. A browser build has no
 * drive, so the drive plan came back "this drive has no build for this
 * machine, so nothing on it will start here" — printed at the top of a page
 * that was visibly running. Below it sat "there is no local model on this
 * machine", directly above "Ollama is running here with 2 models".
 *
 * Both sentences were produced by correct code. The drive planner was right
 * about the drive; it was simply being asked a question about a host that has
 * no drive, and it had no way to know that. So the stage now asks the host
 * *"what can you think with?"* and lets the host answer in whatever terms
 * apply to it — a drive plan where there is a drive, a local runtime where
 * there is one.
 */
export interface EngineOutcome {
  /** True only where a model can actually be reached from here. */
  readonly local: boolean;
  /** One sentence, written by whichever host answered. */
  readonly description: string;
  /** The drive's plan, where there is a drive. Null in a browser. */
  readonly plan: HostPlan | null;
}

export interface StartupState {
  /** The last stage completed, or null before anything has been. */
  readonly reached: StartupStage | null;
  readonly failure: StartupFailure | null;
  readonly root: string | null;
  readonly config: DriveConfig | null;
  readonly profile: Profile | null;
  readonly engine: EngineOutcome | null;
}

/**
 * The effects, injected.
 *
 * Every one of these touches a drive, a keyboard, a filesystem or a GPU, and
 * none of them can be exercised in a test. The sequence — which is the part
 * with the decisions in it — is therefore pure and fully testable, and the
 * untestable parts are six functions with narrow signatures.
 */
export interface StartupEffects {
  /**
   * Where AXUM lives, from the running executable's own location.
   *
   * Never a drive letter, never a mount point, never a filesystem assumption —
   * the brief is explicit and the reasons are ordinary: the same stick is `E:`
   * on one machine, `/Volumes/AXUM` on the next, and `/run/media/user/AXUM` on
   * the third.
   */
  resolveRoot(): Promise<string | null>;
  readConfig(root: string): Promise<DriveConfig | null>;
  /** Derive the profile key from the passphrase. No comparison, no stored hash. */
  deriveKey(passphrase: string, root: string): Promise<CryptoKey>;
  /** Null when the profile will not decrypt, which includes a wrong passphrase. */
  loadProfile(root: string, key: CryptoKey): Promise<Profile | null>;
  /**
   * Write the profile back, re-sealed.
   *
   * Added when pairing needed somewhere to put a key, and its absence until
   * then was a real gap rather than a simplification: a profile that can only
   * be created and read is a profile whose preferences, persona and keys can
   * never change.
   */
  saveProfile(root: string, key: CryptoKey, profile: Profile): Promise<void>;
  startInterface(profile: Profile): Promise<boolean>;
  readHardware(): Promise<HardwareProfile>;
  /**
   * What this host can think with.
   *
   * Asynchronous because finding out can mean asking something — a browser has
   * to probe for a local runtime, and a drive only has to read its own
   * catalogue. Making the slower case the shape of the interface is cheaper
   * than making the fast one lie about it.
   */
  planEngine(catalogue: DriveCatalogue, hardware: HardwareProfile): Promise<EngineOutcome>;
}

/** The newest config format this launcher understands. */
export const SUPPORTED_CONFIG_VERSION = 1;

const EMPTY: StartupState = {
  reached: null,
  failure: null,
  root: null,
  config: null,
  profile: null,
  engine: null,
};

export class AxumStartup {
  #state: StartupState = EMPTY;
  readonly #effects: StartupEffects;

  constructor(effects: StartupEffects) {
    this.#effects = effects;
  }

  get state(): StartupState {
    return this.#state;
  }

  /** True once the sequence has run to the end without failing. */
  get running(): boolean {
    return this.#state.reached === 'start-engine' && this.#state.failure === null;
  }

  /**
   * Run as far as the drive's own configuration, before any passphrase.
   *
   * Split from the rest deliberately. This is the part that lets AXUM put its
   * name and version on the unlock screen, and it must be possible to reach it
   * without holding anything secret — otherwise the only honest unlock screen
   * would be a blank one.
   */
  async open(): Promise<StartupState> {
    const root = await this.#effects.resolveRoot();
    if (root === null) return this.#fail('root-not-found');
    this.#state = { ...this.#state, reached: 'resolve-root', root };

    const config = await this.#effects.readConfig(root);
    if (config === null) return this.#fail('config-unreadable');
    if (config.formatVersion > SUPPORTED_CONFIG_VERSION) {
      // A newer drive in an older launcher. Refusing is right — guessing at a
      // format would risk writing a profile the newer launcher cannot read.
      this.#state = { ...this.#state, config };
      return this.#fail('config-unsupported-version');
    }

    this.#state = { ...this.#state, reached: 'read-config', config };
    return this.#state;
  }

  /**
   * Unlock and finish starting.
   *
   * Refuses to run before `open()` has succeeded, rather than quietly calling
   * it: a caller that reaches for `unlock` first has a bug in its screen order,
   * and starting the sequence from the middle would hide it.
   */
  async unlock(passphrase: string): Promise<StartupState> {
    if (this.#state.reached !== 'read-config' || this.#state.config === null) {
      throw new Error('The drive must be opened before it can be unlocked.');
    }
    const { root, config } = this.#state;
    if (root === null) throw new Error('The drive has no resolved root.');

    const key = await this.#effects.deriveKey(passphrase, root);
    this.#state = { ...this.#state, reached: 'derive-key' };

    // A wrong passphrase and a corrupt profile arrive here as the same event,
    // because to the cryptography they are the same event.
    const profile = await this.#effects.loadProfile(root, key);
    if (profile === null) return this.#fail('profile-undecryptable');
    this.#state = { ...this.#state, reached: 'load-profile', profile };

    const started = await this.#effects.startInterface(profile);
    if (!started) return this.#fail('interface-unavailable');
    this.#state = { ...this.#state, reached: 'start-interface' };

    const hardware = await this.#effects.readHardware();
    const engine = await this.#effects.planEngine(config.catalogue, hardware);
    this.#state = { ...this.#state, reached: 'start-engine', engine };
    return this.#state;
  }

  /**
   * A wrong passphrase leaves the drive open, not shut.
   *
   * Someone mistyping a passphrase should get another go at the same screen,
   * not be sent back to a drive-detection step that already succeeded. The
   * failure is cleared; the config is kept.
   */
  retry(): StartupState {
    if (this.#state.failure !== 'profile-undecryptable') return this.#state;
    this.#state = { ...this.#state, reached: 'read-config', failure: null };
    return this.#state;
  }

  /**
   * What AXUM may honestly say about itself right now.
   *
   * Derived from the stage reached rather than written per screen, because a
   * sentence written on a screen is a sentence that can overstate. Before the
   * profile loads, the truthful answer about the person is "nothing", and this
   * is the only place that answer is computed.
   */
  describe(): { identity: string; knowsUser: boolean; canThinkLocally: boolean; detail: string } {
    const { reached, failure, config, engine } = this.#state;
    const identity = config === null ? 'AXUM' : `AXUM ${config.appVersion}`;
    const knowsUser = reached === 'load-profile' || reached === 'start-interface' || this.running;

    if (failure !== null) {
      return { identity, knowsUser, canThinkLocally: false, detail: FAILURE_DETAIL[failure] };
    }
    if (!this.running) {
      return {
        identity,
        knowsUser,
        canThinkLocally: false,
        detail: reached === null ? 'Looking for the drive.' : STAGE_DETAIL[reached],
      };
    }
    return {
      identity,
      knowsUser: true,
      canThinkLocally: engine?.local === true,
      // The host's own sentence, which already says why when there is nothing.
      detail: engine?.description ?? 'Running.',
    };
  }

  #fail(failure: StartupFailure): StartupState {
    this.#state = { ...this.#state, failure };
    return this.#state;
  }
}

const STAGE_DETAIL: Readonly<Record<StartupStage, string>> = {
  'resolve-root': 'Found the drive. Reading its configuration.',
  'read-config': 'Ready. The profile is locked.',
  'derive-key': 'Checking the passphrase.',
  'load-profile': 'Profile unlocked. Starting up.',
  'start-interface': 'Interface up. Choosing an engine.',
  'start-engine': 'Running.',
};

/**
 * What each failure means, in a sentence someone can act on.
 *
 * None of these says "error". Each one says what happened and, where there is
 * one, what to do about it.
 */
const FAILURE_DETAIL: Readonly<Record<StartupFailure, string>> = {
  'root-not-found':
    'AXUM could not work out which drive it is running from, so it cannot find its own files.',
  'config-unreadable':
    "The drive's configuration is missing or unreadable. The drive may not have finished copying.",
  'config-unsupported-version':
    'This drive was written by a newer version of AXUM than the one in this launcher. Update the launcher rather than running this one.',
  'profile-missing': 'There is no profile on this drive yet.',
  'profile-undecryptable':
    'The profile did not open. Either the passphrase is wrong or the profile is damaged — from here the two look identical.',
  'interface-unavailable':
    'The profile opened but the interface would not start on this machine.',
};
