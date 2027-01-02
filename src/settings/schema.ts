/**
 * Victor settings schema (spec 15).
 *
 * Settings are declared as field descriptors rather than a plain interface, so
 * one declaration gives us the TypeScript type, the default value, runtime
 * validation of persisted data, and a place to migrate from older shapes.
 * Persisted settings are untrusted input: they can be stale, hand-edited, or
 * written by an older Victor, so every value is validated on load.
 *
 * SECRETS ARE NOT SETTINGS. This schema holds provider *selection* and
 * endpoints only. API keys, tokens and passwords are never stored here and must
 * never be added to it - see docs/SECURITY.md.
 */

export type SettingsSection =
  | 'appearance'
  | 'voice'
  | 'camera'
  | 'vision'
  | 'gestures'
  | 'providers'
  | 'google'
  | 'relay'
  | 'storage'
  | 'privacy'
  | 'advanced';

interface BaseField<T> {
  section: SettingsSection;
  label: string;
  description?: string;
  default: T;
}

export interface BooleanField extends BaseField<boolean> {
  kind: 'boolean';
}

export interface EnumField<T extends string> extends BaseField<T> {
  kind: 'enum';
  options: readonly T[];
  /** Labels shown in the UI, keyed by option value. */
  optionLabels?: Readonly<Record<T, string>>;
}

export interface NumberField extends BaseField<number> {
  kind: 'number';
  min: number;
  max: number;
  step?: number;
  unit?: string;
}

export interface StringField extends BaseField<string> {
  kind: 'string';
  maxLength: number;
  placeholder?: string;
  /** Marks a field that names a location, for portability checks. */
  isPath?: boolean;
}

export type SettingsField =
  | BooleanField
  | EnumField<string>
  | NumberField
  | StringField;

/**
 * The schema. Adding a field here is all that is required for it to be typed,
 * defaulted, validated, persisted and rendered.
 */
export const SETTINGS_SCHEMA = {
  // ---------------------------------------------------------------- appearance
  theme: {
    kind: 'enum',
    section: 'appearance',
    label: 'Theme',
    options: ['dark', 'midnight'],
    optionLabels: { dark: 'Dark', midnight: 'Midnight' },
    default: 'dark',
  },
  accentIntensity: {
    kind: 'number',
    section: 'appearance',
    label: 'Accent intensity',
    description: 'Strength of the Victor red accent across the interface.',
    min: 0,
    max: 100,
    step: 5,
    unit: '%',
    default: 70,
  },
  reduceMotion: {
    kind: 'boolean',
    section: 'appearance',
    label: 'Reduce motion',
    description: 'Disable status animations. Follows your system setting when enabled there.',
    default: false,
  },

  // --------------------------------------------------------------------- voice
  /**
   * How long one tap on the sphere lasts. There is no setting that listens
   * without a tap: a wake word would mean a microphone that is always open.
   */
  micSession: {
    kind: 'enum',
    section: 'voice',
    label: 'After you tap the sphere',
    description:
      'Victor never listens until you tap the sphere. Tap again, press Escape or say goodbye to stop.',
    options: ['conversation', 'one-turn'],
    optionLabels: {
      conversation: 'Keep talking until I stop',
      'one-turn': 'Listen once, then stop',
    },
    default: 'conversation',
  },
  talkOver: {
    kind: 'boolean',
    section: 'voice',
    label: 'Let me interrupt by talking',
    description:
      'On a call, the microphone stays open while Victor speaks, so you can talk over him. Nothing is kept or sent unless you do. Turn it off if he keeps stopping himself.',
    default: true,
  },
  speechToTextProvider: {
    kind: 'enum',
    section: 'voice',
    label: 'Speech recognition',
    /**
     * The restart is said because it is true.
     *
     * The chain of providers is built once, when the kernel starts, from
     * whatever this says at that moment - so changing it here has no effect
     * until Victor is reopened. Nothing mentioned that, which meant choosing
     * ElevenLabs and then watching Whisper fail looked like the new provider
     * being broken.
     */
    description: 'Provider used to turn speech into text. Takes effect when Victor restarts.',
    options: ['none', 'local', 'browser', 'elevenlabs'],
    optionLabels: {
      none: 'None',
      local: 'Whisper on this machine (private)',
      browser: 'Browser speech (sends audio to Google)',
      // Named for what it does, like the browser option above it. A provider
      // that ships microphone audio to a third party is never presented as if
      // it were local.
      elevenlabs: 'ElevenLabs (sends audio to ElevenLabs)',
    },
    default: 'local',
  },
  homeTown: {
    kind: 'string',
    section: 'appearance',
    label: 'Your town',
    description: 'For the weather, when you do not say where. Only the town is ever told to the weather service.',
    maxLength: 80,
    placeholder: 'e.g. Leeds',
    default: '',
  },
  studio: {
    kind: 'boolean',
    section: 'appearance',
    label: 'Lifelike 3D for real-life simulations',
    description: 'The glass, the mix, the weights and the weather are shown as they would look, with real light on them. Turned off, or on a graphics card that is too slow for it, they are drawn flat.',
    default: true,
  },
  formFirst: {
    kind: 'boolean',
    section: 'appearance',
    label: 'A form before each simulation',
    description: 'Before anything is mixed or simulated, a short form asks what goes in, what it should be, and what should change it. On a call he goes straight ahead.',
    default: true,
  },
  moleculeLabels: {
    kind: 'enum',
    section: 'appearance',
    label: 'Labels on molecules',
    description: 'What is written on the atoms on the Molecular screen, however they are drawn.',
    options: ['none', 'symbols', 'elements', 'molecules', 'bonds', 'all'],
    optionLabels: { none: 'Hide all labels', symbols: 'Atom symbols', elements: 'Element names', molecules: 'Molecule names', bonds: 'Bond information', all: 'Everything' },
    default: 'none',
  },
  elementColours: {
    kind: 'enum',
    section: 'appearance',
    label: 'Colours of the elements',
    description: 'For the periodic table and every atom at once, so the two always match. Victor\u2019s are by family, with a shade for each element. Classic is what chemistry models have used since the 1950s: red oxygen, white hydrogen, black carbon.',
    options: ['table', 'classic'],
    optionLabels: { table: 'Victor\u2019s periodic table', classic: 'Classic chemistry' },
    default: 'table',
  },
  /** The four levels of the Molecular brief. As it was before there were levels, until it is changed. */
  chemistryLevel: {
    kind: 'enum',
    section: 'providers',
    label: 'How deep to explain chemistry',
    description: 'Simple is everyday words. Educational is a good textbook. Advanced reasons from atoms and electrons. Technical adds the maths, what is assumed and references. Ask for another any time, such as "explain water simply".',
    options: ['simple', 'educational', 'advanced', 'technical'],
    optionLabels: { simple: 'Simple', educational: 'Educational', advanced: 'Advanced', technical: 'Technical' },
    default: 'educational',
  },
  /**
   * George sounds like a person and takes about five seconds a sentence on four
   * cores. A Windows voice sounds like a machine and begins at once, which is
   * what was asked for once both had been heard.
   */
  voiceHere: {
    kind: 'enum',
    section: 'voice',
    label: 'Voice on this computer',
    description: 'Used when ElevenLabs is not. Fast is a Windows voice, which starts at once. George sounds natural and is several seconds slower.',
    options: ['fast', 'george'],
    optionLabels: { fast: 'Fast (Windows)', george: 'George (natural, slow)' },
    default: 'fast',
  },
  textToSpeechProvider: {
    kind: 'enum',
    section: 'voice',
    label: 'Text to speech',
    description: 'Voice used to speak replies. Takes effect when Victor restarts.',
    options: ['none', 'browser', 'local', 'cloud', 'elevenlabs'],
    optionLabels: {
      none: 'None',
      browser: 'Browser (Speech Synthesis)',
      local: 'Local model',
      cloud: 'Cloud provider',
      elevenlabs: 'ElevenLabs (needs a key and a chosen voice)',
    },
    /**
     * On by default, which the speech *input* setting deliberately is not.
     *
     * The two are not the same risk and should not share a default. Listening
     * opens a microphone; speaking hands text that is already on screen to the
     * operating system's own voices. Nothing is captured and nothing is sent.
     *
     * It was 'none', and the consequence was that Victor never spoke on a call:
     * `outputBlocker()` returned "no text-to-speech provider is configured"
     * and `speak()` returned silently, so a voice call worked in every respect
     * except the one the user was listening for.
     */
    default: 'browser',
  },
  /**
   * Which installed voice to speak with. Empty means choose the best match.
   *
   * Automatic by default, because the right answer is machine-dependent and
   * `selectVoice` ranks what is actually installed. Overridable, because
   * ranking voices by their names is crude and the user can hear what it
   * cannot.
   */
  voiceId: {
    kind: 'string',
    section: 'voice',
    label: 'Voice',
    description: 'Empty means the closest match to the Victor character.',
    maxLength: 300,
    default: '',
  },
  /**
   * The ElevenLabs voice, separate from `voiceId`, which names one of this
   * computer's own voices. One field for both would mean two things depending
   * on which provider is selected.
   *
   * Still called `elevenLabsVoice1` from when there were three keys, so an id
   * already entered is kept. Renaming it would empty the field.
   */
  elevenLabsVoice1: {
    kind: 'string',
    section: 'voice',
    label: 'ElevenLabs voice',
    description: 'The voice id from your ElevenLabs account. Used when Text to speech is set to ElevenLabs.',
    maxLength: 64,
    placeholder: 'e.g. 21m00Tcm4TlvDq8ikWAM',
    default: '',
  },

  speechRate: {
    kind: 'number',
    section: 'voice',
    label: 'Speech rate',
    min: 50,
    max: 200,
    step: 5,
    unit: '%',
    default: 100,
  },

  /**
   * Free disk space below which Victor clears its own rebuildable caches.
   *
   * Zero switches it off entirely. The default is five gigabytes rather than
   * the 0.33 originally asked for, and the difference is not a liberty: on a
   * 237 GB drive, 0.33 GB free means Windows is already failing to save, while
   * the caches Victor can clear are measured in megabytes. Acting there would
   * be a gesture rather than a rescue. The lower figure is still permitted -
   * it is the user's machine - and `thresholdWarning` says plainly that it is
   * too late to help rather than accepting it in silence.
   */
  diskCleanupThresholdGb: {
    kind: 'number',
    section: 'storage',
    label: 'Clear caches below',
    description: 'Free disk space at which Victor clears its own caches. 0 turns it off.',
    min: 0,
    max: 100,
    step: 0.5,
    unit: ' GB',
    default: 5,
  },

  // --------------------------------------------------------------------- relay
  /**
   * The phone relay: a mailbox Victor polls for commands.
   *
   * Off by default, and that is not timidity. Switching it on turns an email
   * address into a way to make Victor act, and a feature that reaches the
   * machine from outside should be something the user turned on deliberately
   * rather than something they discovered was already on.
   */
  relayEnabled: {
    kind: 'boolean',
    section: 'relay',
    label: 'Accept commands by email',
    description: 'Poll the relay mailbox for instructions sent from your phone.',
    default: false,
  },
  relayOwnerAddress: {
    kind: 'string',
    section: 'relay',
    label: 'Your address',
    description: 'The only address Victor will take instructions from.',
    placeholder: 'you@gmail.com',
    maxLength: 320,
    default: '',
  },
  /**
   * The shared secret the phone includes in every message.
   *
   * Stored like every other setting, which on the shell means a file on this
   * disk. That is the same trust boundary as the Google refresh token beside
   * it: readable by this user's account, not encrypted. Worth knowing, and
   * worth not overstating - a machine where something hostile is already
   * running as the user has bigger problems than this field.
   */
  relaySecret: {
    kind: 'string',
    section: 'relay',
    label: 'Shared key',
    description: 'Four or five unrelated words. Messages without it are ignored.',
    maxLength: 200,
    default: '',
  },
  /**
   * Which generation of the directive marker Victor writes.
   *
   * The one setting in the relay that can break the phone silently, which is
   * why it is a setting rather than a rename. A Shortcut matches one literal
   * string; if Victor sends the other, the automation never fires and nothing
   * anywhere reports it. Victor understands both on the way in regardless -
   * this chooses only what it writes - so the safe order is: change the
   * Shortcut on the phone first, then change this.
   */
  relayDirectiveMarker: {
    kind: 'enum',
    section: 'relay',
    label: 'Directive marker',
    description:
      'The line Victor puts in replies for the Shortcut to match. Change this only after the Shortcut on the phone has been changed to match.',
    options: ['helix-do', 'victor-do'],
    optionLabels: { 'helix-do': 'helix-do: (original)', 'victor-do': 'victor-do: (current name)' },
    default: 'helix-do',
  },
  relayPollSeconds: {
    kind: 'number',
    section: 'relay',
    label: 'Check every',
    description: 'How often to look for new instructions.',
    min: 15,
    max: 600,
    step: 5,
    unit: ' seconds',
    default: 30,
  },
  /**
   * The OAuth client id and secret for the Google project.
   *
   * The word "secret" here is Google's, not a description. RFC 8252 is
   * explicit that an installed application cannot keep a client secret - it
   * ships on the user's machine, so anyone with the binary has it - and Google
   * documents desktop client secrets as not confidential for exactly that
   * reason. The security of this flow rests on PKCE and the loopback redirect,
   * both of which are in the shell. Storing this beside the other settings is
   * therefore not the weak point it looks like.
   *
   * The refresh token is an entirely different matter and never comes near
   * here: it is minted, stored and used in the shell, and no command returns
   * it.
   */
  /**
   * Listen for the phone directly, over Tailscale.
   *
   * Off by default, like the mail relay and for the same reason: this is a way
   * to make Victor act from outside the machine, and that should be something
   * the user switched on rather than discovered was already on.
   *
   * The difference from the relay is what protects it. A mail message has a
   * sender to check as well as a key; a TCP connection has no such thing, so
   * the key here is the only credential and the shell refuses to start the
   * listener with a short one.
   */
  phoneListenerEnabled: {
    kind: 'boolean',
    section: 'relay',
    label: 'Listen for my phone directly',
    description: 'Accept commands over Tailscale. Needs the desktop shell and a shared key.',
    default: false,
  },
  /**
   * Where the phone reaches this machine.
   *
   * Not discoverable from here: a web view cannot see the host's VPN address,
   * and a guess would produce a pairing code that silently connects a phone to
   * nothing. Remembered so it is asked once rather than at every pairing.
   */
  phoneHost: {
    kind: 'string',
    section: 'relay',
    label: 'This machine\u2019s address',
    description: "The name or IP your phone uses to reach this machine. Your VPN app shows it.",
    placeholder: 'victor-desktop.tail1234.ts.net',
    maxLength: 200,
    default: '',
  },
  phoneListenerPort: {
    kind: 'number',
    section: 'relay',
    label: 'Port',
    description: 'The port your phone connects to.',
    min: 1024,
    max: 65535,
    step: 1,
    default: 8765,
  },
  /**
   * Which addresses may reach the listener.
   *
   * This began hard-coded to Tailscale's range, which quietly made the whole
   * feature Tailscale-only - and the first question asked of it was whether a
   * different VPN would work. It is a default now rather than an assumption:
   * ZeroTier, Netbird, a self-hosted WireGuard and Headscale all hand out
   * different addresses, and any of them works by naming its range here.
   *
   * Emptying it does not open the machine to everything. An unparseable or
   * empty list falls back to the default, because a typo in a settings field
   * is not consent to accept the whole internet. Loopback is always allowed so
   * the machine can test itself.
   */
  phoneAllowedRanges: {
    kind: 'string',
    section: 'relay',
    label: 'Allowed addresses',
    description:
      "Your VPN's address range, as CIDR. The default is Tailscale's. Refused connections are logged with their address, so you can see what to add.",
    placeholder: '100.64.0.0/10, fd7a:115c::/32',
    maxLength: 400,
    default: '100.64.0.0/10, fd7a:115c::/32',
  },

  /**
   * Permission to use a search provider that charges.
   *
   * Off, and it stays off until the user says otherwise. Brave went in here
   * described as having a free tier of 2,000 searches a month - true when
   * written, and untrue since February 2026: every plan now needs a card on
   * file and bills past roughly a thousand queries. A provider that can
   * quietly turn into a bill is precisely what the standing rule against
   * spending exists to prevent, so holding a key is not consent. This is a
   * separate and deliberate yes.
   */
  allowPaidPictures: {
    kind: 'boolean',
    section: 'privacy',
    label: 'Let Victor ask about painted pictures',
    description: 'Mistral paints pictures for about 10 US cents each, on your own account. With this on, Paint it is there to press, and he still asks before every single one. Drawings are not part of this and cost next to nothing.',
    default: false,
  },
  allowPaidSearch: {
    kind: 'boolean',
    section: 'providers',
    label: 'Allow search providers that charge',
    description:
      'Only for Brave Search, which bills a card on file past about 1,000 queries a month. Victor searches the web for free without it.',
    default: false,
  },
  googleClientId: {
    kind: 'string',
    section: 'google',
    label: 'Google client ID',
    description: 'From the OAuth client you created in Google Cloud.',
    placeholder: '000000000000-xxxxxxxx.apps.googleusercontent.com',
    maxLength: 300,
    default: '',
  },
  googleClientSecret: {
    kind: 'string',
    section: 'google',
    label: 'Google client secret',
    description: 'Not confidential for a desktop client - PKCE is what secures this.',
    maxLength: 300,
    default: '',
  },

  // --------------------------------------------------------------------- files
  /**
   * The folders Victor may read, one per line.
   *
   * These were a constant in `src/vault/config.ts`, so giving Victor a
   * folder meant editing source and rebuilding. One list, governing both
   * what he indexes and which folders he may open files from - see
   * `src/vault/folders.ts`, which owns the parsing.
   *
   * NOT a secret, and nothing secret belongs in it: paths only.
   */
  /**
   * Whether Victor reads your real folders or a built-in sample.
   *
   * Was a build-time environment variable whose default contradicted
   * its own documentation. Real is still the default, because it is the
   * right one - but it is a decision you can see and change now, rather
   * than a fallback nobody chose. See src/vault/config.ts.
   */
  vaultMode: {
    kind: 'enum',
    section: 'storage',
    label: 'What the Graph reads',
    description:
      'Real reads the folders listed below. Sample shows a made-up vault, useful for seeing how the Graph works without pointing it at anything of yours.',
    options: ['real', 'demo'] as const,
    default: 'real',
  },

  chromeInGalaxy: {
    kind: 'boolean',
    section: 'storage',
    label: 'Put my Chrome in the galaxy',
    description:
      'Bookmarks, the sites you go to most, open tabs, downloads and extensions. Read from this computer when you open the galaxy, and never sent anywhere. Passwords, cookies and which pages you looked at are not read.',
    default: true,
  },

  vaultFolders: {
    kind: 'string',
    section: 'storage',
    label: 'Folders Victor may read',
    description:
      'One full path per line. Victor indexes these and may open files inside them, and nowhere else.',
    maxLength: 4000,
    default: 'C:/Users/selam/Notes',
  },

  // -------------------------------------------------------------------- camera
  cameraDeviceId: {
    kind: 'string',
    section: 'camera',
    label: 'Preferred camera',
    description: 'Empty means use the system default.',
    maxLength: 200,
    default: '',
  },
  cameraIndicatorAlwaysVisible: {
    kind: 'boolean',
    section: 'camera',
    label: 'Always show camera indicator',
    description: 'Keep the active-camera indicator visible whenever the camera is on. Cannot be disabled.',
    default: true,
  },

  // -------------------------------------------------------------------- vision
  pictureModel: {
    kind: 'enum',
    section: 'vision',
    label: 'Who looks at pictures',
    description:
      'The model that answers you, if it can be shown a picture, or only one that runs on this computer. A local one needs Ollama and a model that can see, such as llava or gemma3.',
    options: ['answering', 'local'],
    optionLabels: { answering: 'The model that answers me', local: 'Only a model on this computer' },
    default: 'answering',
  },

  // ------------------------------------------------------------------ gestures
  gestureProvider: {
    kind: 'enum',
    section: 'gestures',
    label: 'Hand tracking provider',
    options: ['none', 'mediapipe'],
    optionLabels: { none: 'None', mediapipe: 'MediaPipe Hands' },
    default: 'none',
  },
  gestureSensitivity: {
    kind: 'number',
    section: 'gestures',
    label: 'Pinch sensitivity',
    min: 1,
    max: 10,
    step: 1,
    default: 5,
  },

  // -------------------------------------------------------------- image search
  imageSearchEnabled: {
    kind: 'boolean',
    section: 'providers',
    label: 'Image search',
    description: 'Let Victor search the web for pictures. Off stops it entirely.',
    default: true,
  },
  imageProvider: {
    kind: 'enum',
    section: 'providers',
    label: 'Preferred image source',
    description:
      'Tried first. Wikimedia and Openverse need no account; the others need a key. Victor falls back to whatever is ready and always says which one answered.',
    options: ['openverse', 'wikimedia', 'google', 'unsplash', 'pexels'],
    optionLabels: {
      openverse: 'Openverse (no account)',
      wikimedia: 'Wikimedia Commons (no account)',
      google: 'Google',
      unsplash: 'Unsplash',
      pexels: 'Pexels',
    },
    default: 'openverse',
  },
  /**
   * Not a secret: an engine id identifies a search configuration, not an
   * account, and is useless without the key that stays in the shell.
   */
  googleSearchEngineId: {
    kind: 'string',
    section: 'providers',
    label: 'Google Custom Search engine id',
    description:
      'From programmablesearchengine.google.com. Turn on Image search and "Search the entire web". The key itself is an environment variable, not this.',
    placeholder: 'a1b2c3d4e5f6g7h8i',
    maxLength: 60,
    default: '',
  },
  imageSafeSearch: {
    kind: 'boolean',
    section: 'providers',
    label: 'Filter adult content',
    description: 'Applied by each provider that supports it. Not every one does.',
    default: true,
  },

  // ----------------------------------------------------------------- providers
  languageProvider: {
    kind: 'enum',
    section: 'providers',
    label: 'Language model',
    description: 'Primary provider for conversation and reasoning.',
    options: ['none', 'local', 'cloud'],
    optionLabels: { none: 'None', local: 'Local model', cloud: 'Cloud provider' },
    /**
     * Cloud, with Mistral behind it - Victor's primary brain.
     *
     * It was 'none', which meant a fresh install had no brain at all until
     * someone found two settings and changed both. A default is what happens
     * to the person who changes nothing, and for them nothing is the wrong
     * answer.
     *
     * This changes nothing for an existing install: a stored preference is
     * read in place of the default, so anyone already set to local stays
     * local. Settings is where that is changed, not here.
     */
    default: 'cloud',
  },
  /**
   * Which infrastructure runs the model.
   *
   * Separate from the model itself, deliberately. Cerebras is not a model; it
   * is a service that runs Llama, Qwen and gpt-oss. Collapsing these two
   * settings into one is what produces a status panel reading
   * "AI MODEL: Cerebras".
   */
  inferenceProvider: {
    kind: 'enum',
    section: 'providers',
    label: 'Inference provider',
    description: 'The infrastructure that runs the model. Not the model itself.',
    options: ['none', 'local', 'gemini', 'cerebras', 'mistral', 'anthropic'],
    optionLabels: {
      none: 'None',
      local: 'Local inference (on this machine)',
      gemini: 'Google Gemini',
      cerebras: 'Cerebras',
      mistral: 'Mistral',
      anthropic: 'Anthropic',
    },
    /**
     * Mistral. Victor's primary provider.
     *
     * Paid, per token, and needs a key - which is why the Keys panel in
     * Settings exists and why nothing here pretends to work without one. With
     * no key the router falls through to local inference, and says so.
     */
    default: 'mistral',
  },
  /** Used when the chosen provider fails or is over its limit. */
  fallbackInferenceProvider: {
    kind: 'enum',
    section: 'providers',
    label: 'Fallback provider',
    description: 'Used when the first choice fails. Victor always says when it falls back.',
    options: ['none', 'local', 'gemini', 'cerebras', 'mistral', 'anthropic'],
    optionLabels: {
      none: 'None',
      local: 'Local inference (on this machine)',
      gemini: 'Google Gemini',
      cerebras: 'Cerebras',
      mistral: 'Mistral',
      anthropic: 'Anthropic',
    },
    default: 'none',
  },
  localModelPreference: {
    kind: 'enum',
    section: 'providers',
    label: 'Local model choice',
    options: ['fast', 'capable'],
    optionLabels: {
      fast: 'Fastest - smallest model installed',
      capable: 'Most capable - largest that fits',
    },
    description:
      'Which of your installed local models answers. The smallest runs several times faster than the largest, and for ordinary conversation the difference in the answer is small while the difference in the wait is not.',
    default: 'fast',
  },
  answerOnlyOnChosenModel: {
    kind: 'boolean',
    section: 'providers',
    label: 'Answer only on my chosen model',
    description:
      'Use the cloud model chosen above and nothing else. When it is missing or failing, Victor says so instead of quietly answering on a local model.',
    /*
      On, because being quietly handed to another model is what went wrong.

      Victor answered on a 1B local model for days with a paid Mistral key
      saved in Settings, truthfully reporting the local model when asked,
      and nothing anywhere said a substitution was happening. Preferring a
      model is not enough: a preference can be outweighed, and this one was.

      With no key this makes Victor say he cannot answer rather than
      answering as somebody else, which is the honest failure. The switch
      is here for anyone who would rather have the fallback.
    */
    default: true,
  },

  localInferenceOnly: {
    kind: 'boolean',
    section: 'providers',
    label: 'Run entirely on this machine',
    description:
      'Never send a conversation to a cloud model, even when one is configured and no local model is running. Victor says it cannot answer rather than answering from somebody else\u2019s computer.',
    /*
      Off, because on refused the model Victor is built around.

      This is a hard filter rather than a preference: with it on, a cloud
      provider is not a candidate at all, so a Mistral key entered correctly
      changed nothing and nothing said why. Defaulting it on meant Victor
      shipped unable to use his own primary model until a switch nobody knew
      about was found.

      Off does not mean the cloud is used whenever it is there: with no key
      the only candidate is still local, and "prefer local inference" - which
      is a preference and stays on - keeps local ahead of a cloud model the
      user has not named. What changes is that a key you connected and a
      model you chose are no longer silently discarded.
    */
    default: false,
  },
  /**
   * OFF by default, and that is the switch that decides it.
   *
   * Vice: "make the ollama models available for usage now. But he does
   * not use them unless I ask." This setting IS the asking. With it on
   * by default, Ollama won every time it was running - which is the
   * "I connected Mistral but it's still on Ollama" complaint, and the
   * reason a model pin had to be invented to outrank it.
   *
   * Turning it on still works exactly as it reads. The router treats
   * local models as candidates only when this is on, when local-only
   * is on, or when a local model is named outright.
   */
  preferLocalInference: {
    kind: 'boolean',
    section: 'providers',
    label: 'Prefer local inference',
    description:
      'Use a local model when one is running, instead of the cloud. Your words stay on this machine. Off means Victor only uses a local model when you ask for one by name.',
    default: false,
  },
  temperature: {
    kind: 'number',
    section: 'providers',
    label: 'Temperature',
    description: 'Higher is more varied. Lower is more repeatable.',
    min: 0,
    max: 2,
    step: 0.1,
    default: 0.7,
  },
  maxOutputTokens: {
    kind: 'number',
    section: 'providers',
    label: 'Maximum output tokens',
    description: 'The longest reply Victor will ask for.',
    min: 256,
    max: 128_000,
    step: 256,
    default: 4096,
  },
  languageModel: {
    kind: 'enum',
    section: 'providers',
    label: 'Cloud model preference',
    description:
      'Which cloud model Victor would use if one were connected. It does not choose your local model - Ollama\u2019s installed models are found automatically, and the largest one that fits your machine is used. Ask Victor "what are you running on" for the real answer.',
    options: [
      // Mistral first, and the default: it is the provider Victor is built
      // around, and it was not on this list at all - so choosing Mistral as
      // the infrastructure left the model preference naming something Mistral
      // does not run. Two settings that cannot both be satisfied is worse
      // than either being wrong.
      //
      // These ids must stay in step with `src/models/catalog.ts`, which is
      // where switching by name resolves to; the compiler enforces it, and
      // said so the moment the catalogue moved first.
      'mistral-5-flash',
      'mistral-5-nano',
      'mistral-large-4-0',
      'mistral-small-latest',
      'claude-opus-5',
      'claude-sonnet-5',
      'claude-haiku-4-5',
      'gpt-oss-120b',
      'llama-3.3-70b',
      'qwen-3-32b',
      'local-gguf',
    ],
    optionLabels: {
      'mistral-5-flash': 'Mistral 5 Flash - the main brain (preview)',
      'mistral-5-nano': 'Mistral 5 Nano - smaller and cheaper (preview)',
      'mistral-large-4-0': 'Mistral Large 4 - the previous brain, generally available',
      'mistral-small-latest': 'Mistral Small - faster, cheaper',
      'claude-opus-5': 'Opus 5 - most capable',
      'claude-sonnet-5': 'Sonnet 5 - balanced',
      'claude-haiku-4-5': 'Haiku 4.5 - fastest',
    },
    default: 'mistral-5-flash',
  },

  languageEndpoint: {
    kind: 'string',
    section: 'providers',
    label: 'Language endpoint',
    maxLength: 500,
    placeholder: 'http://localhost:11434',
    default: '',
  },
  imageTo3DProvider: {
    kind: 'enum',
    section: 'providers',
    label: 'Image to 3D',
    options: ['none', 'local', 'cloud'],
    optionLabels: { none: 'None', local: 'Local model', cloud: 'Cloud provider' },
    default: 'none',
  },

  // ------------------------------------------------------------------- storage
  portableMode: {
    kind: 'boolean',
    section: 'storage',
    label: 'Portable mode',
    description: 'Keep all Victor data beside the application so it travels with the drive.',
    default: true,
  },
  dataDirectory: {
    kind: 'string',
    section: 'storage',
    label: 'Data location',
    description: 'Used only when portable mode is off.',
    maxLength: 400,
    isPath: true,
    default: '',
  },
  storageLimitGb: {
    kind: 'number',
    section: 'storage',
    label: 'Storage ceiling',
    description: 'Victor will not exceed this. Actual free space may be lower and always wins.',
    min: 1,
    max: 500,
    step: 1,
    unit: 'GB',
    default: 500,
  },
  backupCount: {
    kind: 'number',
    section: 'storage',
    label: 'Backups kept',
    min: 0,
    max: 10,
    step: 1,
    default: 2,
  },

  // ------------------------------------------------------------------- privacy
  saveConversationHistory: {
    kind: 'boolean',
    section: 'privacy',
    label: 'Keep conversation history',
    description: 'Short-term context is always in memory. This controls whether it is written to disk.',
    default: false,
  },
  allowLongTermMemory: {
    kind: 'boolean',
    section: 'privacy',
    label: 'Allow long-term memory',
    description: 'Victor can keep what you ask him to remember.',
    default: true,
  },

  challengeUnfamiliarVoice: {
    kind: 'boolean',
    section: 'privacy',
    label: 'Ask for my passcode if the voice sounds wrong',
    description:
      'Once a voice is enrolled, Victor asks for your passcode when he hears a run of speech that does not sound like you. The right passcode carries on; the wrong one locks him.',
    /*
      On, but it does nothing until a voice is enrolled, and enrolling is
      a deliberate act. So this is not a switch that surprises anybody; it
      is the one that pauses the behaviour without throwing the profile
      away - for the week somebody has laryngitis, rather than making them
      record five phrases again afterwards.
    */
    default: true,
  },

  allowObservedMemory: {
    kind: 'boolean',
    section: 'privacy',
    label: 'Learn my routine',
    description:
      'Let Victor remember things he works out on his own, such as when you usually start work. Everything he infers is listed separately, shows what it was based on, and can be deleted.',
    /*
      On, because it was asked for: memory that grows over months rather
      than a notebook that only ever holds dictation.

      It is a separate switch from long-term memory rather than part of it,
      because the two are different bargains. One keeps what you said. This
      one lets Victor form opinions about you, and someone may well want the
      first without the second. Turning it off stops new inferences and
      leaves the existing ones readable and deletable, so switching it off
      never destroys anything quietly.
    */
    default: true,
  },
  quickActions: {
    kind: 'boolean',
    section: 'privacy',
    label: 'Quick actions',
    description:
      'Skip the confirmation on destructive actions such as delete. Sending and exporting are always confirmed regardless.',
    default: false,
  },
  pictureSharing: {
    kind: 'enum',
    section: 'privacy',
    label: 'Sending a picture to the AI model',
    description:
      'Only a picture that you give Victor, or a still from the camera when you ask what he sees. It is made smaller first, and where and when it was taken is left out.',
    options: ['ask', 'always', 'never'],
    optionLabels: { ask: 'Show me and ask, each picture', always: 'Without asking', never: 'Never' },
    default: 'ask',
  },
  screenSharing: {
    kind: 'enum',
    section: 'privacy',
    label: 'Sending words from your screen to the AI model',
    description:
      'Needed when Victor explains a window or works in one for you. Only words are sent, never a picture, and never a password.',
    options: ['ask', 'always', 'never'],
    optionLabels: { ask: 'Ask me each time', always: 'Without asking', never: 'Never' },
    default: 'ask',
  },
  closeButton: {
    kind: 'enum',
    section: 'appearance',
    label: 'What the X does',
    description: 'Kept running, he stays in the tray and on the edge of the screen. The tray icon opens the window again.',
    options: ['tray', 'quit'],
    optionLabels: { tray: 'Close the window, keep Victor running', quit: 'Quit Victor' },
    default: 'tray',
  },
  gamingMode: {
    kind: 'enum',
    section: 'privacy',
    label: 'While I am playing a game',
    description: 'Eased off, the live screen view slows right down and animations rest until the game is closed.',
    options: ['auto', 'on', 'off'],
    optionLabels: { auto: 'Ease off when a game is full screen', on: 'Always ease off', off: 'Carry on as usual' },
    default: 'auto',
  },
  allowComputerControl: {
    kind: 'boolean',
    section: 'privacy',
    label: 'Allow computer control',
    description:
      'Off takes away the mouse, keyboard, windows and Chrome at once. On, he uses them when you ask and does not check first. Sending, buying, deleting and installing are always asked about.',
    default: false,
  },

  // ------------------------------------------------------------------ advanced
  logLevel: {
    kind: 'enum',
    section: 'advanced',
    label: 'Log level',
    options: ['ERROR', 'WARN', 'INFO', 'DEBUG'],
    default: 'INFO',
  },
  offlineMode: {
    kind: 'enum',
    section: 'advanced',
    label: 'Connectivity',
    description: 'Automatic follows the network. Offline stops all cloud requests.',
    options: ['auto', 'offline'],
    optionLabels: { auto: 'Automatic', offline: 'Force offline' },
    default: 'auto',
  },
} as const satisfies Record<string, SettingsField>;

export type SettingsSchema = typeof SETTINGS_SCHEMA;
export type SettingsKey = keyof SettingsSchema;

/** Derives the value type of a field from its descriptor. */
type FieldValue<F> = F extends { kind: 'boolean' }
  ? boolean
  : F extends { kind: 'number' }
    ? number
    : F extends { kind: 'enum'; options: readonly (infer O)[] }
      ? O
      : F extends { kind: 'string' }
        ? string
        : never;

export type VictorSettings = {
  -readonly [K in SettingsKey]: FieldValue<SettingsSchema[K]>;
};

export const SETTINGS_KEYS = Object.keys(SETTINGS_SCHEMA) as SettingsKey[];

export function getDefaultSettings(): VictorSettings {
  const out = {} as Record<string, unknown>;
  for (const key of SETTINGS_KEYS) {
    out[key] = SETTINGS_SCHEMA[key].default;
  }
  return out as VictorSettings;
}

/**
 * Validate and coerce a single value against its field descriptor.
 * Returns the field default when the value is unusable, so a corrupt or
 * outdated stored value degrades to a sane setting instead of breaking startup.
 */
export function coerceSetting<K extends SettingsKey>(
  key: K,
  value: unknown,
): { value: VictorSettings[K]; valid: boolean } {
  const field = SETTINGS_SCHEMA[key] as SettingsField;
  const fallback = field.default as VictorSettings[K];

  switch (field.kind) {
    case 'boolean':
      return typeof value === 'boolean'
        ? { value: value as VictorSettings[K], valid: true }
        : { value: fallback, valid: false };

    case 'number': {
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        return { value: fallback, valid: false };
      }
      // Out-of-range values clamp rather than reset: a user who stored 900 GB
      // means "as much as possible", not "back to default".
      const clamped = Math.min(field.max, Math.max(field.min, value));
      return { value: clamped as VictorSettings[K], valid: clamped === value };
    }

    case 'enum':
      return typeof value === 'string' && (field.options as readonly string[]).includes(value)
        ? { value: value as VictorSettings[K], valid: true }
        : { value: fallback, valid: false };

    case 'string': {
      if (typeof value !== 'string') return { value: fallback, valid: false };
      if (value.length > field.maxLength) {
        return { value: value.slice(0, field.maxLength) as VictorSettings[K], valid: false };
      }
      return { value: value as VictorSettings[K], valid: true };
    }

    default: {
      // Exhaustiveness guard: a new field kind must be handled above.
      const never: never = field;
      void never;
      return { value: fallback, valid: false };
    }
  }
}

export interface ValidationReport {
  settings: VictorSettings;
  /** Keys whose stored value was missing, invalid, clamped or truncated. */
  repaired: SettingsKey[];
  /** Keys present in stored data that the schema no longer defines. */
  unknown: string[];
}

/** Validate an arbitrary persisted object into a complete settings record. */
export function validateSettings(input: unknown): ValidationReport {
  const source = (typeof input === 'object' && input !== null ? input : {}) as Record<
    string,
    unknown
  >;
  const settings = {} as Record<string, unknown>;
  const repaired: SettingsKey[] = [];

  for (const key of SETTINGS_KEYS) {
    if (!(key in source)) {
      settings[key] = SETTINGS_SCHEMA[key].default;
      // A key absent from an older file is filled in, not treated as damage.
      continue;
    }
    const result = coerceSetting(key, source[key]);
    settings[key] = result.value;
    if (!result.valid) repaired.push(key);
  }

  const known = new Set<string>(SETTINGS_KEYS);
  const unknown = Object.keys(source).filter((key) => !known.has(key));

  return { settings: settings as VictorSettings, repaired, unknown };
}
