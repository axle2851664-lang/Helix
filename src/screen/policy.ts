/**
 * Whether Victor may look at the screen at all, right now.
 *
 * This is a gate, not a filter. It runs before a frame is captured, and its
 * answer is yes or no with a reason - there is no "capture it and decide
 * later", because a frame that exists is a frame that can be sent, logged or
 * kept by mistake.
 *
 * THE ORDER OF THE RULES IS THE DESIGN. Each one can only refuse, never
 * permit, and the first refusal wins. Adding a rule can therefore only ever
 * make Victor look less, never more, and nothing further down the list can
 * undo a refusal above it.
 *
 * NOT BEING ABLE TO CHECK COUNTS AS A REFUSAL. If the password probe did not
 * run - the accessibility interface failed, an application does not answer it
 * - the answer is no. The alternative is a list of applications that need
 * checking, and a list like that is wrong the day a new browser ships. "I
 * could not tell" and "there is nothing there" are different answers and are
 * never collapsed into each other.
 *
 * THE EXCLUDE LIST IS NOT A PREFERENCE. The built-in entries cannot be
 * removed. They are the places where the thing on screen is a credential by
 * definition - the lock screen, the elevation prompt, a password manager -
 * and an exclude list that can be emptied is not a safeguard.
 */

/** What the shell could work out about the focused control. */
export type PasswordProbe =
  /** Checked, and focus is not in a password field. */
  | 'clear'
  /** Checked, and it is. */
  | 'in-a-password-field'
  /** Could not be checked. Treated as the worst case. */
  | 'unavailable';

export interface Foreground {
  /** The executable's own name, lowercased. Empty when it cannot be read. */
  readonly app: string;
  /**
   * The window title, carried only so a refusal can be explained. Never
   * matched against anything - a title is attacker-controlled text and
   * deciding policy on it is how a page named "not a password" gets captured.
   */
  readonly title: string;
}

export interface ScreenSample {
  readonly enabled: boolean;
  /** The one-click and hotkey stop. Separate from `enabled` so a stop does
   *  not quietly turn the feature off and leave it off. */
  readonly paused: boolean;
  readonly foreground: Foreground;
  readonly password: PasswordProbe;
  /** Lowercased executable names the person has added. */
  readonly excluded: readonly string[];
}

export type Verdict =
  | { readonly capture: true }
  | { readonly capture: false; readonly why: string };

/**
 * Applications Victor never looks at, whatever the settings say.
 *
 * Everything here is a place where what is on screen is a credential by
 * definition rather than by chance. It is not a complete list of places
 * worth protecting and does not pretend to be - a bank is a web page, and no
 * list of executables will ever cover one. That is what the password-field
 * blackout is for; this list is for the cases a blackout cannot catch,
 * because the whole window is the secret.
 */
export const ALWAYS_EXCLUDED: readonly string[] = [
  // The Windows sign-in and lock screen.
  'logonui.exe',
  'lockapp.exe',
  // The elevation prompt, which is where an administrator password is typed.
  'consent.exe',
  // The Windows credential dialogue, used by Store apps and by Office.
  'credentialuibroker.exe',
  // Password managers.
  '1password.exe',
  'bitwarden.exe',
  'keepass.exe',
  'keepass2.exe',
  'keepassxc.exe',
  'lastpass.exe',
  'dashlane.exe',
  'enpass.exe',
  'nordpass.exe',
  'proton pass.exe',
  'protonpass.exe',
  'roboform.exe',
  // Victor's own vault.
  'victor-vault.exe',
];

export function normaliseApp(app: string): string {
  return app.trim().toLowerCase();
}

/** Everything excluded: what the person added, plus what cannot be removed. */
export function excludedApps(added: readonly string[]): string[] {
  const all = new Set(ALWAYS_EXCLUDED);
  for (const app of added) {
    const name = normaliseApp(app);
    if (name !== '') all.add(name);
  }
  return [...all].sort();
}

export function decide(sample: ScreenSample): Verdict {
  if (!sample.enabled) {
    return { capture: false, why: 'screen awareness is switched off' };
  }
  if (sample.paused) {
    return { capture: false, why: 'you have paused it' };
  }
  if (sample.password === 'in-a-password-field') {
    return { capture: false, why: 'you are typing in a password box' };
  }
  if (sample.password === 'unavailable') {
    // Not a soft failure. See the note at the top.
    return { capture: false, why: 'Victor could not check for a password box' };
  }

  const app = normaliseApp(sample.foreground.app);
  if (app === '') {
    return { capture: false, why: 'Victor could not tell which application is in front' };
  }
  if (excludedApps(sample.excluded).includes(app)) {
    return { capture: false, why: `${app} is on the list Victor never looks at` };
  }

  return { capture: true };
}
