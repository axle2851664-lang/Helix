import { EventBus } from './EventBus.js';
import { VictorError } from './VictorError.js';
import { ConsoleSink, Logger, MemorySink, type LogLevel } from './Logger.js';
import { IndexedDbStore } from '../storage/IndexedDbStore.js';
import { MemoryKeyValueStore, type KeyValueStore } from '../storage/KeyValueStore.js';
import { PathManager } from '../storage/PathManager.js';
import { ImageResultsStore } from '../images/ImageResultsStore.js';
import { ImageSearch } from '../images/ImageSearch.js';
import {
  GoogleImageProvider,
  OpenverseImageProvider,
  PexelsImageProvider,
  UnsplashImageProvider,
  WikimediaImageProvider,
} from '../images/providers.js';
import { ActionRegistry } from '../actions/ActionRegistry.js';
import { ActionRunner } from '../actions/ActionRunner.js';
import { builtinActions } from '../actions/builtin.js';
import { PermissionManager } from '../security/PermissionManager.js';
import { SettingsManager } from '../settings/SettingsManager.js';
import { BrowserPlatform } from '../platform/BrowserPlatform.js';
import {
  TauriPlatform,
  detectTauri,
  shellInstallRoot,
  tauriInvoke,
} from '../platform/TauriPlatform.js';
import type { PlatformAdapter } from '../platform/PlatformAdapter.js';
import { ActivityManager } from './ActivityManager.js';
import { VictorOrchestrator } from './VictorOrchestrator.js';
import { ConversationStore } from '../conversations/ConversationStore.js';
import { ProjectManager } from '../projects/ProjectManager.js';
import { MemoryManager } from '../memory/MemoryManager.js';
import { NotepadManager } from '../notepad/NotepadManager.js';
import { TimeKeeper } from '../time/TimeKeeper.js';
import { Recall } from '../conversations/Recall.js';
import { RoutineMemory } from '../routine/RoutineMemory.js';
import { rememberHabits } from '../routine/remember.js';
import { BrightnessKeeper } from '../display/BrightnessKeeper.js';
import { BrightnessMemory } from '../display/BrightnessMemory.js';
import { ShellDisplays } from '../platform/display.js';
import { ScreenMemory } from '../screen/ScreenMemory.js';
import { ScreenWatch } from '../screen/ScreenWatch.js';
import { desktopActions } from '../actions/desktop.js';
import { pageText, webActions } from '../actions/web.js';
import { Desktop } from '../desktop/Desktop.js';
import { Feed } from '../desktop/Feed.js';
import { Gaming } from '../desktop/Gaming.js';
import { Glances } from '../desktop/Glances.js';
import { shellDesktop } from '../desktop/port.js';
import { allowWithoutAsking, linkComputerControl } from '../desktop/control.js';
import type { ActivityToken } from './ActivityManager.js';
import { ShellScreen } from '../platform/screen.js';

import { FoundFiles } from '../vault/FoundFiles.js';
import { REAL_VAULT } from '../vault/config.js';
import { parseFolders } from '../vault/folders.js';
import { Shelf } from '../projects/Shelf.js';
import { Filing } from '../molecular/saved/Filing.js';
import { shelfActions } from '../actions/shelf.js';
import { selfActions } from '../actions/self.js';
import { DomScreen } from '../ui/ownScreen.js';
import { Passcode } from '../security/passcode.js';
import { VoiceIdentity } from '../voice/VoiceIdentity.js';
import { VoiceWatch } from '../voice/VoiceWatch.js';
import { pinDecision } from '../ai/pinLarge.js';
import { KnowledgeIndex } from '../knowledge/KnowledgeIndex.js';
import { StorageManager } from '../storage/StorageManager.js';
import { BackupManager } from '../backup/BackupManager.js';
import { bringAlong } from '../portable/fromStick.js';
import { OutboundManager } from '../outbound/OutboundManager.js';
import { GmailTransport } from '../outbound/GmailTransport.js';
import { VoiceManager } from '../voice/VoiceManager.js';
import { BrowserSpeechRecognition } from '../voice/BrowserSpeechRecognition.js';
import { LocalWhisperProvider } from '../voice/LocalWhisperProvider.js';
import {
  ElevenLabsSpeechToText,
  ElevenLabsTextToSpeech,
} from '../voice/ElevenLabsProvider.js';
import type { SpeechToTextProvider } from '../voice/types.js';
import { SpeechChain } from '../voice/SpeechChain.js';
import { AIRouter, classify } from '../ai/AIRouter.js';
import { ModelRegistry } from '../ai/registry.js';
import { backgroundActions } from '../actions/background.js';
import { BackgroundWork } from '../agent/BackgroundWork.js';
import { StatusEngine } from '../status/StatusEngine.js';
import { reportStatus } from '../status/StatusReporter.js';
import { fileActions } from '../actions/files.js';
import { FileCatalogueStore } from '../vault/FileCatalogueStore.js';
import { connectAgent } from '../agent/connect.js';
import { howHardToRead } from '../ai/effort.js';
import { SYSTEM_PROMPT } from '../persona/systemPrompt.js';
import { Ready } from './Ready.js';
import { OllamaProvider } from '../ai/OllamaProvider.js';
import { GeminiProvider } from '../ai/GeminiProvider.js';
import { DocsProvider } from '../integrations/google/DocsProvider.js';
import { CalendarProvider } from '../integrations/google/CalendarProvider.js';
import { CerebrasProvider } from '../ai/CerebrasProvider.js';
import { MistralProvider } from '../ai/MistralProvider.js';
import { assessInstalledModels, preferredLocalModel } from '../ai/localModels.js';
import { fastestLocalModel } from '../ai/speed.js';
import { assessDiskPressure } from '../storage/pressure.js';
import { RelayWatcher } from '../relay/RelayWatcher.js';
import { PhoneListener } from '../relay/PhoneListener.js';
import { GmailProvider } from '../integrations/google/GmailProvider.js';
import { WebResearch } from '../web/WebResearch.js';
import {
  BraveProvider,
  OwnBrowserProvider,
  TavilyProvider,
  DuckDuckGoProvider,
  HackerNewsProvider,
  NewsProvider,
  WikipediaProvider,
} from '../web/providers.js';
import { BrowserWebTransport, TauriWebTransport } from '../web/transport.js';
import {
  BrowserInferenceTransport,
  canRefreshCredentials,
  TauriGoogleTransport,
  TauriInferenceTransport,
} from '../ai/transport.js';
import { Allowance, shareCredits } from '../voice/allowance.js';
import { BackedVoice } from '../voice/BackedVoice.js';
import { BrowserSpeechSynthesis } from '../voice/BrowserSpeechSynthesis.js';
import { KokoroVoice } from '../voice/kokoro/KokoroVoice.js';
import { LocalVoice } from '../voice/LocalVoice.js';
import { voiceSwapped } from '../voice/standing.js';
import { Stage } from '../spatial/stage.js';
import { buildAside } from '../solid/buildAside.js';
import { SpatialDesk } from '../spatial/SpatialDesk.js';
import { spatialActions, stageActions } from '../actions/spatial.js';
import type { KeyStanding, Running } from '../understanding/running.js';
import { CameraManager } from '../camera/CameraManager.js';
import { visionActions } from '../actions/vision.js';
import { VisionDesk } from '../vision/VisionDesk.js';
import { Album } from '../photos/Album.js';
import { PhotoDesk } from '../photos/PhotoDesk.js';
import { photoActions } from '../actions/photos.js';
import { earthActions } from '../actions/earth.js';
import { solidActions } from '../actions/solid.js';
import { paintActions } from '../actions/paint.js';
import { PaintDesk } from '../images/PaintDesk.js';
import { pngOf, pointsOf } from '../ui/paint/look.js';
import { SolidDesk } from '../solid/SolidDesk.js';
import { toComputer, type ToComputer } from '../projects/keepMade.js';
import { EarthDesk } from '../earth/EarthDesk.js';
import type { Fetch } from '../earth/Squares.js';
import { prepare } from '../vision/prepare.js';
import { cameraActions } from '../actions/camera.js';
import { credentialActions } from '../actions/credentials.js';
import { libraryActions } from '../actions/library.js';
import { chemistryActions } from '../actions/chemistry.js';
import { WebDesk } from '../web/WebDesk.js';
import { Experiments } from '../molecular/saved/Experiments.js';
import { ChemistryDesk } from '../molecular/ask.js';
import { Lab } from '../molecular/Lab.js';
import { GUESS } from '../molecular/outdoors/stuffs.js';
import { elementRegistry } from '../molecular/registry.js';
import { Galaxy } from '../galaxy/Galaxy.js';
import type { ChromeLibrary } from '../galaxy/universe.js';
import { workspaceActions } from '../actions/workspace.js';

/**
 * The Victor service container (spec 19).
 *
 * The kernel owns construction order and lifetime for the long-lived managers
 * and hands them to consumers by interface. It is deliberately *not* an
 * orchestrator: it does not interpret user input or decide what Victor should
 * do. That is VictorCore's job, and keeping the two apart is what stops the
 * kernel becoming the god object the specification warns against.
 *
 * Startup degrades rather than fails. If durable storage is unavailable, Victor
 * still starts on an in-memory store and reports that nothing will be saved -
 * an assistant that refuses to open because IndexedDB is blocked is worse than
 * one that opens and says so.
 */

/**
 * How often to ask whether a local model has appeared.
 *
 * Ten seconds is short enough that starting Ollama and going back to the
 * window feels immediate, and long enough that it is one localhost request
 * every ten seconds rather than a busy loop. It stops on the first success.
 */
const LOCAL_PROBE_INTERVAL_MS = 10_000;

/**
 * How often to ask what the person is doing.
 *
 * Two seconds, against the settling rules in `ActivitySettle`: three agreeing
 * samples to dim, five to come back. So a film takes about six seconds to
 * settle the brightness and a pause has ten seconds before Victor accepts it
 * has ended - long enough to read a message without the screen flickering.
 */
/**
 * The provider that serves a given model id, from the seeded registry.
 *
 * Undefined for `local-gguf` and anything the registry does not list, which
 * the caller treats as "no stated provider" rather than as a provider that
 * cannot answer.
 */
function providerForChosenModel(modelId: string): string | undefined {
  const seeded = new ModelRegistry().get(modelId);
  if (!seeded) return undefined;
  return seeded.inferenceProvider === 'ollama' ? undefined : seeded.inferenceProvider;
}

const BRIGHTNESS_POLL_MS = 2_000;

/**
 * How often Victor may glance at the screen.
 *
 * Three seconds. Slow enough that this is a glance and not a recording, and
 * deliberately longer than the minimum gap the watch enforces for itself, so
 * the limit that actually binds is the tested one rather than this constant.
 */
const SCREEN_POLL_MS = 3_000;

export interface KernelServices {
  readonly bus: EventBus;
  readonly logger: Logger;
  readonly logBuffer: MemorySink;
  readonly platform: PlatformAdapter;
  readonly paths: PathManager;
  readonly store: KeyValueStore;
  readonly settings: SettingsManager;
  /** The gate in front of every sensitive capability (spec 6). */
  readonly permissions: PermissionManager;
  /** Searching the web for pictures. */
  readonly images: ImageSearch;
  /** The most recent image search, shared between the panel and the stage. */
  readonly imageResults: ImageResultsStore;
  /** What is on the spatial stage, for the parts that do not draw it. */
  readonly stage: Stage;
  /** The molecule or element that is on the bench. */
  /** Pictures that he has been shown, and what is asked about them. */
  readonly vision: VisionDesk;
  /** Their own pictures: when each was taken, and what is in it. */
  readonly album: Album;
  readonly photoDesk: PhotoDesk;
  readonly earthDesk: EarthDesk;
  readonly solidDesk: SolidDesk;
  readonly paintDesk: PaintDesk;
  /** The stage in Spatial, and all that can be put on it. */
  readonly spatialDesk: SpatialDesk;
  /** Puts something that was made where they can get at it. */
  readonly saveMade: ToComputer;
  /** A piece of somebody's map. Null where nothing outside may be asked. */
  readonly mapSquares: Fetch | null;
  /** What can be got ready while a question is still being typed. */
  readonly ready: Ready;
  /** What is on the Web Research screen. */
  readonly web: WebDesk;
  readonly research: WebResearch;
  readonly lab: Lab;
  readonly experiments: Experiments;
  /** Experiments on their way into Files. */
  readonly filing: Filing;
  readonly shelf: Shelf;
  /** Chrome, and what was put out of sight, for the galaxy. */
  readonly galaxy: Galaxy;
  /** Everything Victor can do to its own application (spec 5). */
  readonly actions: ActionRegistry;
  /** The one path from an intended action to a performed one (spec 5). */
  readonly runner: ActionRunner;
  readonly activity: ActivityManager;
  readonly conversations: ConversationStore;
  readonly projects: ProjectManager;
  readonly memory: MemoryManager;
  /** Victor's own notes (Notepad). */
  readonly notepad: NotepadManager;
  readonly timekeeper: TimeKeeper;
  /** What was said in earlier conversations, cached and searchable. */
  readonly recall: Recall;
  readonly passcode: Passcode;
  readonly voiceIdentity: VoiceIdentity;
  readonly voiceWatch: VoiceWatch;
  readonly knowledge: KnowledgeIndex;
  /** What the last file search found, for the galaxy to mark. */
  readonly found: FoundFiles;
  /** Work running out of sight. */
  readonly background: BackgroundWork;
  /** What files exist on this machine, by name. */
  readonly fileCatalogue: FileCatalogueStore;
  /** What colour Victor is, and why. */
  readonly status: StatusEngine;
  readonly storage: StorageManager;
  readonly backup: BackupManager;
  readonly ai: AIRouter;
  readonly outbound: OutboundManager;
  readonly voice: VoiceManager;
  /** The British voice itself, for the test in Settings. */
  readonly george: KokoroVoice;
  readonly camera: CameraManager;
  readonly orchestrator: VictorOrchestrator;
  /** The screen brightness while a film or a game is on. */
  readonly brightness: BrightnessKeeper;
  /** Victor glancing at the screen. Off until asked for. */
  readonly screen: ScreenWatch;
  /** The real desktop. Null in a browser, which has none to reach. */
  readonly desktop: Desktop | null;
  readonly feed: Feed | null;
  readonly glances: Glances;
  readonly gaming: Gaming;
  /** The Google bridge, or null in a browser where no token can be held. */
  readonly google: TauriGoogleTransport | null;
  /** The mailbox. Present always; it reports for itself whether it can act. */
  readonly gmail: GmailProvider;
  /** The calendar, on the same terms. */
  readonly calendar: CalendarProvider;
  /** The mailbox watcher, or null where there is no shell to run it. */
  readonly relay: RelayWatcher | null;
  /** The direct phone listener, or null where there is no shell. */
  readonly listener: PhoneListener | null;
}

export interface KernelOptions {
  /** Override the host adapter. Tests and the future Tauri shell use this. */
  platform?: PlatformAdapter;
  /** Override persistence. Tests inject a memory store. */
  store?: KeyValueStore;
  /**
   * Installation root. The browser host has no real filesystem, so a virtual
   * root is used and paths are exercised without being written to.
   */
  root?: string;
  logLevel?: LogLevel;
  /** Emit log records to the console. Off by default in tests. */
  consoleLogging?: boolean;
}

export type KernelStatus = 'idle' | 'starting' | 'ready' | 'failed';

export class VictorKernel {
  #services: KernelServices | null = null;
  #status: KernelStatus = 'idle';
  #starting: Promise<KernelServices> | null = null;
  #warnings: string[] = [];
  readonly #options: KernelOptions;

  constructor(options: KernelOptions = {}) {
    this.#options = options;
  }

  get status(): KernelStatus {
    return this.#status;
  }

  /** Non-fatal problems encountered during startup, for display in the UI. */
  get warnings(): readonly string[] {
    return this.#warnings;
  }

  /** Services, once started. Throws if accessed before `start()` resolves. */
  get services(): KernelServices {
    if (!this.#services) {
      throw new VictorError('INTERNAL', 'Victor is still starting up.', {
        technical: 'KernelServices accessed before start() completed.',
      });
    }
    return this.#services;
  }

  /** Idempotent: concurrent callers share one startup. */
  async start(): Promise<KernelServices> {
    if (this.#services) return this.#services;
    if (this.#starting) return this.#starting;

    this.#status = 'starting';
    this.#starting = this.#doStart();

    try {
      this.#services = await this.#starting;
      this.#status = 'ready';
      return this.#services;
    } catch (error) {
      this.#status = 'failed';
      this.#starting = null;
      throw error;
    }
  }

  async #doStart(): Promise<KernelServices> {
    this.#warnings = [];

    const bus = new EventBus();
    const logBuffer = new MemorySink(500);
    const sinks = this.#options.consoleLogging ? [logBuffer, new ConsoleSink()] : [logBuffer];
    const logger = new Logger('victor', {
      level: this.#options.logLevel ?? 'INFO',
      sinks,
    });

    // A bus handler that throws must not be lost; route it into the log.
    const busLogger = logger.child('bus');
    // The shell when it is there, the browser when it is not. Detected rather
    // than configured, so one build runs in both and reports honestly about
    // which it is in.
    //
    // The order here is awkward and deliberate: the shell needs the data root
    // to know which volume to measure, and the root depends on which host this
    // is. Resolved in two steps rather than by guessing either one.
    const inShell = this.#options.platform?.kind === 'tauri' || detectTauri();

    // The browser host has no installation path. A virtual root keeps path
    // arithmetic honest and testable without implying a real filesystem. In
    // the shell there is a real one, and only the shell knows it - this branch
    // used to be left empty, which PathManager rejects, so reaching it at all
    // stopped Victor before it started.
    const root =
      this.#options.root ?? (inShell ? ((await shellInstallRoot()) ?? '') : '/victor');
    const paths = new PathManager({ root, portable: true });

    const platform =
      this.#options.platform ??
      (inShell ? new TauriPlatform({ dataRoot: paths.dataRoot }) : new BrowserPlatform());

    const store = await this.#resolveStore(logger);

    const settings = new SettingsManager({ store, logger, bus });
    await settings.load();

    // Settings own the log level, so apply it as soon as they are loaded.
    logger.setLevel(settings.get('logLevel'));
    settings.subscribe((values, changed) => {
      if (changed.includes('logLevel')) logger.setLevel(values.logLevel);
    });

    if (!settings.persistent) {
      this.#warnings.push('Settings could not be saved. Changes will be lost when Victor closes.');
      bus.emit('SETTINGS_PERSISTENCE_LOST', { reason: 'Settings store unavailable at startup.' });
    }

    // Loaded before anything that could want a capability, so no subsystem can
    // start up in a state where "not yet loaded" reads as "not granted" and a
    // permission the user already gave gets asked for again. Nothing is granted
    // here: it starts empty and only a decision the user made fills it in.
    const permissions = new PermissionManager({ store, logger, bus });
    await permissions.load();
    if (!permissions.persistent) {
      this.#warnings.push(
        'Permission choices could not be saved. Victor will ask again when it next starts.',
      );
    }

    busLogger.debug('Event bus ready.');
    logger.info('Victor kernel started.', {
      host: platform.kind,
      portable: paths.isPortable,
      durableStorage: (store as { durable?: boolean }).durable ?? false,
    });

    const activity = new ActivityManager(bus);
    const conversations = new ConversationStore({ store, settings, logger, bus });
    const projects = new ProjectManager({ store, logger, paths, bus });
    const memory = new MemoryManager({ store, settings, logger, bus });

    const notepad = new NotepadManager({ store, logger, bus });
    /**
     * Timers, alarms and stopwatches, kept against the system clock.
     *
     * Loaded below rather than here, because `load` brings back what was
     * running before and can discover that a timer rang while Victor was
     * closed - which is something to report, not something to do during
     * construction.
     */
    const timekeeper = new TimeKeeper({ store });

    /**
     * The lock on the front of Victor.
     *
     * Constructed here so the interface can ask whether one is set before it
     * paints anything, and so nothing else has to know where the hash lives.
     * It gates the interface and does not encrypt the store - see
     * docs/FOUNDATION.md.
     */
    const passcode = new Passcode({ store, logger });

    /*
      The enrolled voice, loaded below with everything else.

      Built here next to the passcode because it is useless without one:
      all it does is decide when to ask for it. Keeping them apart in the
      code would make it easy to ship one without the other, which would
      be a voice check that locks nothing.
    */
    const voiceIdentity = new VoiceIdentity({ store, settings, logger, bus });
    /**
     * Read back what was running before Victor was closed.
     *
     * Not fire-and-forget: a timer restored half a second after the first
     * paint shows up as a clock that was empty and then was not. Awaited
     * alongside the other state the interface is built from.
     */
    await timekeeper.load();

    /*
      Awaited, not fired off.

      The interface asks whether a voice is enrolled the moment the
      settings screen opens, and a profile still loading reads as no
      profile - which offers to enrol a voice that is already enrolled,
      and quietly stops challenging anyone until the next restart.
    */
    await voiceIdentity.load();

    // Not started here. It follows the microphone; see where `voice` is made.
    const voiceWatch = new VoiceWatch({ identity: voiceIdentity, logger, bus });

    const knowledge = new KnowledgeIndex({ store, projects, logger, bus });
    /*
      What the last search found, so the galaxy can mark it. Held here
      rather than emitted as an event because the Graph screen is
      usually opened AFTER the search, and an event it was not mounted
      to hear is an event it never gets.
    */
    const found = new FoundFiles();
    /* Work Victor does out of sight; results are pulled, never pushed. */
    const background = new BackgroundWork();

    /*
      The status engine, and the reporter that feeds it from real
      events. Created early so that a condition raised during startup
      - no usable model, settings that will not save - is on the
      record rather than lost because nothing was listening yet.
    */
    const status = new StatusEngine();
    reportStatus({ bus, engine: status });
    /*
      What files exist on this machine, by name only - no content.
      Given the same folder list as everything else, through a function
      so a folder added in Settings counts on the next scan.
    */
    const fileCatalogue = new FileCatalogueStore({
      platform,
      roots: () => parseFolders(settings.get('vaultFolders')),
      ignoredDirectories: REAL_VAULT.ignoredDirectories,
    });


    // Built after the subsystems it measures, then attached to the import
    // path. Attached here rather than left to a screen, so the ceiling holds
    // for every caller including ones written later.
    const storage = new StorageManager({
      store,
      platform,
      settings,
      projects,
      knowledge,
      conversations,
      memory,
      logger,
    });
    projects.setBudget(storage);

    // A snapshot costs real storage, so it goes through the same ceiling as
    // an imported file rather than being exempt for being Victor's own.
    const backup = new BackupManager({ store, settings, logger, budget: storage });
    storage.setBackups(backup);
    // From a disk that is carried about, the first time: what was put on it comes along.
    if (platform.kind === 'tauri' && typeof window !== 'undefined') {
      const call = tauriInvoke();
      const brought = call === null ? null : await bringAlong({ call, store, restore: (archive) => backup.restore(archive) }).catch((error: unknown) => { logger.warn('What was brought on the disk could not be read', { error: error instanceof Error ? error.message : String(error) }); return null; });
      // Everything that has been read so far was read before it was there.
      if (brought !== null && brought > 0) window.location.reload();
    }

    const camera = new CameraManager({ platform, settings, logger, bus });

    /*
      Whether ElevenLabs can be used just now, for his voice and for his ears.
      Apart, because a key can be good for one and not the other; the credits
      are the same ones, so running out is shared.
    */
    const credits = () => tauriInvoke()?.<{ left: number | null; resets: number | null }>('elevenlabs_credits') ?? Promise.resolve(null);
    const speakingAllowance = new Allowance({
      resetsAt: async () => {
        const seconds = (await credits())?.resets;
        return typeof seconds === 'number' ? seconds * 1000 : null;
      },
    });
    const hearingAllowance = new Allowance();
    shareCredits(speakingAllowance, hearingAllowance);
    const earsHere = new LocalWhisperProvider();
    // In hand before the next thing is said, and not while he is speaking,
    // which is when every core is wanted.
    hearingAllowance.subscribe((resting) => {
      if (resting === null || !voice.sessionOpen) return;
      const quiet = voice.subscribe(({ state }) => {
        if (state === 'speaking') return;
        quiet();
        void earsHere.load().catch(() => undefined);
      });
    });
    // A new key or a different voice may be all that was wrong.
    bus.on('CREDENTIALS_CHANGED', ({ name }) => {
      if (name !== 'ELEVENLABS_API_KEY') return;
      speakingAllowance.again();
      hearingAllowance.again();
    });
    bus.on('SETTINGS_CHANGED', ({ keys }) => {
      if (keys.includes('elevenLabsVoice1')) speakingAllowance.again();
    });

    // Voice providers are constructed only where the platform supports them,
    // so VoiceManager reports 'not available in this build' rather than
    // failing at the moment the user presses the microphone.
    /** The British voice, made here so Settings can test the very one in use. */
    const natural = new KokoroVoice({ always: () => settings.get('voiceHere') === 'george' });

    const voice = new VoiceManager({
      settings,
      logger,
      activity,
      bus,
      isOnline: () => platform.isOnline(),
      // 'local' keeps audio on the machine; 'browser' streams it to Google.
      // The default is local, so privacy is not something to opt into.
      //
      // Local first, with the browser provider behind it as a fallback - and
      // that fallback only runs when the user has explicitly chosen the
      // browser provider. Falling back from Whisper to Google silently would
      // move the user's voice off the machine because the local model had a
      // bad moment, which is not a trade anything should make on their behalf.
      ...(() => {
        const choice = settings.get('speechToTextProvider');
        const wantsBrowser = choice === 'browser';
        const wantsElevenLabs = choice === 'elevenlabs';
        const browserUsable = BrowserSpeechRecognition.isSupported();

        // The shell is where the ElevenLabs key is held, so the provider is
        // only built where there is one to ask.
        const shell = platform.kind === 'tauri' ? tauriInvoke() : null;

        const providers: SpeechToTextProvider[] = wantsElevenLabs && shell
          ? // Chosen explicitly, and the only remote recogniser that is. When
            // it cannot, what is on this computer hears the same recording.
            // That way round nothing goes anywhere it was not going already.
            [new ElevenLabsSpeechToText({ invoke: shell, allowance: hearingAllowance, backup: earsHere })]
          : wantsBrowser && browserUsable
            ? [new BrowserSpeechRecognition()]
            : browserUsable
              ? [new LocalWhisperProvider(), new BrowserSpeechRecognition()]
              : [new LocalWhisperProvider()];

        return {
          stt: new SpeechChain({
            providers,
            // Never true by default. The setting is the user saying so.
            allowRemoteFallback: wantsBrowser || wantsElevenLabs,
            onProviderChange: (report) => {
              if (report.fellBackBecause === null) return;
              logger.warn('Speech fell back to another provider.', {
                provider: report.provider.name,
                because: report.fellBackBecause,
                movesAudioOffDevice: report.escalatesPrivacy,
              });
            },
          }),
        };
      })(),
      ...(() => {
        const wantsElevenLabs = settings.get('textToSpeechProvider') === 'elevenlabs';
        // Kept, so Settings can put it through its paces and say what failed.
        const george = natural;
        // George first, whether he is the voice or stands behind ElevenLabs.
        const voicesHere = () => new LocalVoice({
          natural: george,
          wanted: () => settings.get('voiceHere') === 'george',
          windows: new BrowserSpeechSynthesis(),
          trouble: (why) => logger.warn('The British voice stopped, so a Windows one is used.', { why }),
        });
        const shell = platform.kind === 'tauri' ? tauriInvoke() : null;

        if (wantsElevenLabs && shell) {
          const elevenLabs = new ElevenLabsTextToSpeech({
            invoke: shell,
            // Read per reply, not captured, so a voice changed in Settings
            // applies to the next thing Victor says.
            voice: () => settings.get('elevenLabsVoice1'),
          });
          return {
            tts: BrowserSpeechSynthesis.isSupported()
              ? new BackedVoice({
                  main: elevenLabs,
                  backup: voicesHere(),
                  allowance: speakingAllowance,
                  // About a call's worth. Where it is not known, better ready than late.
                  runningLow: async () => {
                    const low = ((await credits().catch(() => null))?.left ?? 0) < 2_000;
                    // The same credits hear him, so what hears instead is
                    // started as well, and not in the middle of a sentence.
                    if (low && settings.get('speechToTextProvider') === 'elevenlabs') void earsHere.load().catch(() => undefined);
                    return low;
                  },
                })
              : elevenLabs,
          };
        }
        return BrowserSpeechSynthesis.isSupported()
          ? { tts: voicesHere() }
          : {};
      })(),
    });

    // Heard as a different voice, and said once in writing so it is no puzzle.
    speakingAllowance.subscribe((resting) => {
      void (async () => {
        const text = voiceSwapped(resting, (await voice.backed?.localVoice()) ?? null, Date.now(), (await voice.backed?.withoutNatural()) ?? null);
        logger.info('The voice changed.', { why: resting?.why ?? 'back' });
        bus.emit('VOICE_SWAPPED', { text });
      })();
    });

    /** What he can truthfully say he is running on. Never a key's value. */
    const running: Running = {
      keys: async () => (await tauriInvoke()?.<KeyStanding[]>('key_status').catch(() => null)) ?? null,
      voice: async () => {
        if (voice.outputBlocker() !== null) return null;
        return { text: await voice.describeVoice(), elevenLabs: voice.backed?.onMain ?? voice.speakerName === 'ElevenLabs' };
      },
    };
    const stage = new Stage();

    // The voice check listens exactly when Victor does. A second microphone
    // that outlived the first would be Victor listening after he had stopped.
    let watching = false;
    voice.subscribe((now) => {
      // Not while he is speaking, when the microphone is open so that he can be
      // talked over. It would be checking whether Victor sounds like the owner.
      const theirs = now.micLive && now.state !== 'speaking';
      if (theirs === watching) return;
      watching = theirs;
      void (watching ? voiceWatch.start() : voiceWatch.stop()).catch(() => undefined);
    });
    /**
     * The brain.
     *
     * Local is primary and cloud is optional, which is the whole point: an
     * ordinary conversation should not need a paid API, and what someone says
     * to their own assistant should not have to leave the machine to get an
     * answer.
     *
     * Both providers share one transport, and in a web build that transport
     * refuses everything - a page cannot hold a credential and cannot reach an
     * outside origin. Local inference therefore needs the desktop shell too,
     * even though the model itself is on this machine.
     */
    /**
     * One way to call the shell, rather than the same lambda written out at
     * every call site. It was inlined three times and about to be a fourth.
     *
     * Declared before the transports that use it: `const` is not hoisted, and
     * putting it after them was a temporal dead zone waiting to happen.
     */
    const shellInvoke = <T>(command: string, args?: Record<string, unknown>): Promise<T> => {
      // Asked for through the platform's own resolver rather than reading a
      // global here. This file looked for `window.__TAURI__` alone, which
      // Tauri 2 does not define unless `withGlobalTauri` is turned on - so
      // every shell command failed with "the bridge did not load" inside a
      // window that was demonstrably the desktop app. The platform already
      // had the working lookup; having a second copy here is what let the two
      // disagree.
      const invoke = tauriInvoke();
      if (!invoke) return Promise.reject(new Error('The shell command bridge did not load.'));
      return invoke(command, args) as Promise<T>;
    };

    const inferenceTransport =
      platform.kind === 'tauri' && typeof window !== 'undefined'
        ? new TauriInferenceTransport({
            invoke: shellInvoke as never,
            // Ollama needs no key, so it counts as configured wherever the
            // shell can reach it. The shell confirms the rest.
            configuredProviders: ['ollama'],
          })
        : new BrowserInferenceTransport();

    /**
     * The Google bridge, or null in a browser.
     *
     * Null rather than a refusing stand-in, because there is nothing for a
     * refusing one to do here: without the shell there is no relay to start,
     * and `GmailProvider` already says why when the interface asks.
     */
    const googleTransport =
      platform.kind === 'tauri' && typeof window !== 'undefined'
        ? new TauriGoogleTransport({
            invoke: shellInvoke as never,
          })
        : null;

    // Held by its concrete type: the repeating probe below needs `refresh()`,
    // which is Ollama's own and not part of the provider interface.
    const ollama = new OllamaProvider({ transport: inferenceTransport });

    const ai = new AIRouter({
      providers: [
        ollama,
        new GeminiProvider({ transport: inferenceTransport }),
        new CerebrasProvider({ transport: inferenceTransport }),
        new MistralProvider({ transport: inferenceTransport }),
      ],
      preferLocal: settings.get('preferLocalInference'),
      /*
        Which provider the chosen cloud model belongs to.

        Read from the seeded registry rather than hardcoded, so choosing a
        Gemini or Anthropic model in Settings means that provider, not
        Mistral with a different name. Seeded entries exist from the first
        moment, so this is known before any network call - which matters,
        because the rule below refuses everything else and must not refuse
        everything while waiting for a model list to arrive.
      */
      ...(providerForChosenModel(settings.get('languageModel')) !== undefined
        ? { preferredProvider: providerForChosenModel(settings.get('languageModel')) as string }
        : {}),
      chosenProviderOnly: settings.get('answerOnlyOnChosenModel'),
      // A filter rather than a preference: with this on, a cloud provider is
      // not a candidate at all. Preferring local still answers from the cloud
      // the moment Ollama is not running, and nobody who asked for local
      // would ever find out that happened.
      localOnly: settings.get('localInferenceOnly'),
      temperature: settings.get('temperature'),
      maxOutputTokens: settings.get('maxOutputTokens'),
    });

    /**
     * Live web search.
     *
     * Built in both hosts rather than only in the shell, because the browser
     * transport refuses with a sentence the interface can show, and "the
     * content policy forbids this, use the desktop app" is a far more useful
     * answer than a research tool that is silently absent.
     *
     * In the shell, his own browser searches the web with nothing set up, and
     * Tavily goes first when there is a free key for it. The narrow sources
     * are kept for the news and for when no search answers. Brave costs money
     * and is left out, unmentioned, unless it is turned on in Settings.
     */
    const webTransport =
      platform.kind === 'tauri' && typeof window !== 'undefined'
        ? new TauriWebTransport({
            invoke: shellInvoke as never,
          })
        : new BrowserWebTransport();

    const searching = webTransport instanceof TauriWebTransport ? webTransport : null;
    const research = new WebResearch({
      ...(searching !== null
        ? {
            refresh: () => searching.refreshKeys(),
            readPage: async (url: string) => {
              const page = await searching.fetch(url);
              return page.status >= 400 ? '' : pageText(page.body).text;
            },
          }
        : {}),
      providers: [
        ...(searching !== null
          ? [
              new TavilyProvider({ invoke: shellInvoke as never, hasKey: () => searching.hasKeyFor('api.tavily.com') }),
              new OwnBrowserProvider(shellInvoke as never),
            ]
          : []),
        new WikipediaProvider(webTransport),
        new DuckDuckGoProvider(webTransport),
        new NewsProvider(webTransport),
        new HackerNewsProvider(webTransport),
        new BraveProvider({
          transport: webTransport,
          hasKey:
            webTransport instanceof TauriWebTransport &&
            webTransport.hasKeyFor('api.search.brave.com'),
          allowBilling: settings.get('allowPaidSearch'),
        }),
      ],
    });

    /**
     * Google Docs.
     *
     * The account is read at the moment of use rather than captured here:
     * OAuth completes after the kernel is built, so a value frozen now would
     * be null forever.
     */
    const googleAccount = () => googleTransport?.account ?? null;
    const googleApi = googleTransport ?? inferenceTransport;

    const docs = new DocsProvider({ transport: googleApi, account: googleAccount });
    const calendar = new CalendarProvider({ transport: googleApi, account: googleAccount });
    const mail = new GmailProvider({ transport: googleApi, account: googleAccount });

    // The outbox, now with one real transport.
    //
    // It is constructed here rather than with the other managers because it
    // needs the mailbox, and the mailbox needs the Google bridge. Nothing
    // between there and here touches the outbox, so moving it costs nothing.
    //
    // The transport changes none of the rules. A draft is still refused if it
    // reads as a purchase, still confirmed one at a time, and still re-checked
    // by `dispatch` against its expiry before it is handed over. What changes
    // is only that the far end now exists.
    const outbound = new OutboundManager({
      store,
      logger,
      transports: [new GmailTransport(mail)],
    });

    /**
     * Image providers.
     *
     * The keyless pair work with nothing configured; the rest ask the shell
     * whether it holds their key, without ever receiving it. Google also needs
     * an engine id, which is not a secret and so lives in settings.
     */
    const imageProviderOptions = {
      transport: webTransport,
      hasKeyFor: (host: string) =>
        webTransport instanceof TauriWebTransport && webTransport.hasKeyFor(host),
    };

    const images = new ImageSearch({
      providers: [
        new OpenverseImageProvider(imageProviderOptions),
        new WikimediaImageProvider(imageProviderOptions),
        new GoogleImageProvider({
          ...imageProviderOptions,
          engineId: settings.get('googleSearchEngineId'),
        }),
        new UnsplashImageProvider(imageProviderOptions),
        new PexelsImageProvider(imageProviderOptions),
      ],
      logger,
      defaultProvider: () => settings.get('imageProvider'),
    });
    const imageResults = new ImageResultsStore();

    // Registered here rather than at each screen, so that what Victor can do is
    // one list rather than whatever happens to be reachable from the UI. The
    // runner reads quick actions on every run, so turning it off takes effect
    // at once.
    const actions = new ActionRegistry();
    actions.registerAll(
      builtinActions({
        settings,
        knowledge,
        memory,
        found,
        notepad,
        images: { search: images, results: imageResults },
        /**
         * Only in the shell. The roots are read through a function rather
         * than captured, so a folder added in Settings is allowed on the next
         * action instead of at the next launch.
         */
        ...(platform.kind === 'tauri' && typeof window !== 'undefined'
          ? {
              computer: {
                invoke: tauriInvoke(),
                // The same roots the vault indexer is given, so the folders
                // Victor may *open* are exactly the folders it may *read* -
                // one list, one decision, no chance of the two disagreeing.
                roots: () => parseFolders(settings.get('vaultFolders')),
              },
            }
          : {}),
        docs,
        google: { gmail: mail, calendar, outbound },
      }),
    );
    /*
      Turning the camera on and off by asking.

      Registered separately rather than threaded through
      `builtinActions`, because the camera is already built above and
      belongs to the kernel - handing it down only to hand it back would
      put a second owner on a device that must have exactly one.
    */
    actions.registerAll(cameraActions(camera));
    /*
      Opening and closing Victor's own screens. These only ask - the
      shell listens for WORKSPACE_REQUESTED and decides - so the kernel
      still holds no reference to the interface.
    */
    actions.registerAll(workspaceActions({ bus }));

    /*
      Finding a file by describing it, and opening it. Only in the
      shell: there is no filesystem in a browser, and registering these
      there would offer an ability that cannot work.
    */
    if (platform.kind === 'tauri' && typeof window !== 'undefined') {
      const invoke = tauriInvoke();
      if (invoke) actions.registerAll(
        fileActions({
          catalogue: fileCatalogue,
          bus,
          // Asked about every time, by the runner. The shell checks the folders
          // again, and puts them where they can be got back from.
          recycle: (paths) => invoke('files_recycle', { paths, roots: parseFolders(settings.get('vaultFolders')) }),
          open: async (path) => {
            // The same root check as every other file action: the
            // folders Victor may open are the folders he may read.
            await invoke<void>('computer_reveal', {
              path,
              roots: parseFolders(settings.get('vaultFolders')),
            });
          },
        }),
      );
    }
    /*
      So Victor can answer "is my Mistral key set?" without trying a
      request and reading the failure - a failure means "no key" and
      "wrong key" and "no network" all at once. Built from the
      transport's yes/no check; no value is read here or reachable from
      the action.
    */
    actions.registerAll(
      credentialActions({
        providers: [
          { id: 'mistral', name: 'Mistral' },
          { id: 'gemini', name: 'Gemini' },
          { id: 'cerebras', name: 'Cerebras' },
        ],
        has: (id) => inferenceTransport.hasCredential(id),
        all: async () => (await running.keys())?.map(({ name, label, set }) => ({ id: name, name: label, configured: set })) ?? null,
      }),
    );
    /*
      The real desktop: seeing it, using it, and showing it. Only in the
      shell. Everything here waits to be asked; building it opens nothing,
      looks at nothing and moves nothing.
    */
    const shell = platform.kind === 'tauri' && typeof window !== 'undefined' ? tauriInvoke() : null;
    const screenMemory = new ScreenMemory({ store });
    const neverLook = () => screenMemory.excluded();
    const gaming = new Gaming({
      sample: () => new ShellDisplays().sample(),
      mode: () => settings.get('gamingMode'),
    });
    const glances = new Glances();
    const desktop = shell === null ? null : new Desktop({ port: shellDesktop(shell), never: neverLook });
    const feed =
      desktop === null
        ? null
        : new Feed({
            port: desktop.port,
            hide: neverLook,
            easy: () => gaming.easy || (typeof document !== 'undefined' && document.hidden),
          });
    const galaxy = new Galaxy({
      library: shell === null ? null : (iconsFor) => shell<ChromeLibrary>('chrome_library', { iconsFor }),
      tabs: desktop === null ? null : async () => {
        const window = await desktop.chromeWindow();
        return window === null ? [] : (await desktop.tabs(window)).map((tab) => tab.name).filter((name) => name.trim() !== '');
      },
      wanted: () => settings.get('chromeInGalaxy'),
      store,
      logger,
    });
    if (galaxy.canReadChrome) actions.registerAll(libraryActions(galaxy));
    if (desktop !== null && feed !== null) {
      actions.registerAll(desktopActions({ desktop, feed, settings, looked: () => glances.note() }));

      // What the sphere shows while he is moving things.
      let using: ActivityToken | null = null;
      desktop.subscribe((state) => {
        using?.end(state.stopped === '' ? 'completed' : 'failed', state.stopped);
        using = state.active ? activity.begin('controlling', { detail: state.doing }) : null;
      });
      void import('@tauri-apps/api/event')
        .then(({ listen }) => listen<string>('hands:stopped', (event) => desktop.stopped(event.payload)))
        .catch((error: unknown) => logger.warn('Will not be told when he is stopped.', { reason: String(error) }));

      linkComputerControl({ settings, permissions, stop: () => void desktop.stop() });
      await allowWithoutAsking(permissions);

      const gamingWatch = setInterval(() => void gaming.tick(), 20_000);
      (gamingWatch as unknown as { unref?: () => void }).unref?.();
      bus.on('victor:shutdown', () => {
        clearInterval(gamingWatch);
        feed.close();
        void desktop.stop();
      });
    }
    actions.registerAll(webActions({ transport: webTransport, research }));
    const thinksHere = () => { const picked = ai.describeSelection(classify('')); return picked?.model ? picked.provider?.location === 'local' : false; };
    const web = new WebDesk({
      search: (query, onFound) => activity.track('thinking', () => research.search(query, onFound), { label: 'Searching...', detail: query }),
      read: async (url) => {
        const blocked = webTransport.unavailableReason();
        if (blocked !== null) throw new VictorError('PROVIDER_UNREACHABLE', blocked, { technical: 'web page not reachable' });
        const page = await webTransport.fetch(url);
        if (page.status >= 400) throw new VictorError('NOT_FOUND', `That page answered with an error (${page.status}).`, { technical: `status ${page.status}` });
        const read = pageText(page.body);
        if (read.text.length < 40) throw new VictorError('NOT_FOUND', 'That page has no words I can read this way. It may need a real browser to show itself.', { technical: 'no text' });
        return read;
      },
      // In a turn of its own, under the question. Web text never sits where a model looks for orders.
      think: async (system, evidence, question) => (await activity.track('thinking', () => ai.generate([
        { role: 'system', content: `${system}\nIt is ${new Date().toDateString()}.` }, { role: 'user', content: evidence }, { role: 'user', content: question },
      ], classify(question), undefined, { effort: howHardToRead(question) }), { label: 'Writing...', detail: question })).text,
      each: () => (thinksHere() ? 2_000 : undefined),
    });
    elementRegistry.use(settings.get('elementColours'));
    settings.subscribe(() => elementRegistry.use(settings.get('elementColours')));
    const lab = new Lab(webTransport, {
      level: { get: () => settings.get('chemistryLevel'), set: (level) => { void settings.set('chemistryLevel', level); } },
      research,
      /*
        For a mixture, the name of what it is mostly made of. Only a name is
        taken from the model: the structure comes from a database, or not at all.
      */
      standIn: async (name) => {
        const said = await ai.generate([
          { role: 'system', content: 'You name chemicals. You are given the name of a material or mixture. Reply with the common name of the ONE pure chemical compound that best stands for it at the scale of molecules, as PubChem would list it. Reply with only that name and nothing else. If it is not a chemical material at all, such as a phone, a person or a file, reply NONE.' },
          { role: 'user', content: name },
        ], classify(''), undefined, { effort: 'none' });
        const words = said.text.trim().split('\n')[0]?.replace(/[."*]/g, '').trim() ?? '';
        return words === '' || /^none$/i.test(words) || words.length > 60 ? null : words;
      },
      // For what nobody has measured. Only numbers are taken from it, and it is shown as a guess.
      guess: async (name) => (await ai.generate([{ role: 'system', content: GUESS }, { role: 'user', content: name.slice(0, 80) }], classify(''), undefined, { effort: 'low' })).text,
    });
    const experiments = new Experiments({ lab, store, logger: logger.child('experiments'), ...(typeof localStorage === 'undefined' ? {} : { pocket: { read: () => localStorage.getItem('victor.experiment'), write: (text: string | null) => (text === null ? localStorage.removeItem('victor.experiment') : localStorage.setItem('victor.experiment', text)) } }) });
    bus.on('victor:shutdown', () => void experiments.settled());
    if (typeof window !== 'undefined') window.addEventListener('pagehide', () => experiments.closing());
    const shelf = new Shelf(projects, knowledge);
    const filing = new Filing(experiments, shelf);
    actions.registerAll(shelfActions({
      shelf, notepad, conversations, bus,
      // Only ever into the folders they gave him, which the shell checks again.
      ...(platform.kind === 'tauri' && typeof window !== 'undefined' ? { saving: { folders: () => parseFolders(settings.get('vaultFolders')), save: async (folder: string, name: string, text: string) => { const call = tauriInvoke(); if (call === null || call === undefined) throw new VictorError('CAPABILITY_UNAVAILABLE', 'That only works in the desktop app.'); return call<string>('files_save', { folder, name, text, roots: parseFolders(settings.get('vaultFolders')) }); } } } : {}),
    }));
    if (typeof document !== 'undefined') actions.registerAll(selfActions({ screen: new DomScreen(() => document.querySelector<HTMLElement>('.hx-app')) }));
    actions.registerAll(chemistryActions({ lab, bus, experiments, filing, formFirst: () => settings.get('formFirst') }));

    const runner = new ActionRunner({
      registry: actions,
      permissions,
      logger,
      bus,
      quickActions: () => settings.get('quickActions'),
    });

    const vision = new VisionDesk({
      prepare,
      cameraOn: () => camera.state === 'live',
      still: async () => (await camera.still()).blob,
      who: async () => {
        const answering = ai.describeSelection(classify(''));
        const here = settings.get('pictureModel') === 'local' || settings.get('localInferenceOnly') || answering?.provider?.location === 'local';
        if (here) {
          const [first] = await ollama.thatSee().catch(() => []);
          return first === undefined
            ? { reason: 'No model on this computer can be shown a picture. Add one that can in Ollama, such as llava or gemma3, or let the model in the cloud look, in Settings under Vision.' }
            : { looker: { model: first.id, name: `${first.name}, on this computer`, provider: ollama.id, local: true } };
        }
        const pick = ai.plan({ capabilities: ['vision'], reason: 'This needs to look at an image.' }).find((one) => one.provider.location === 'cloud');
        return pick === undefined
          ? { reason: answering?.model ? `${answering.model.name} cannot be shown pictures, and no other model that is set up can.` : 'No model is set up that can be shown a picture. A Mistral key, in Settings under Keys, is enough.' }
          : { looker: { model: pick.model.id, name: `${pick.model.name}, at ${pick.provider.name}`, provider: pick.provider.id, local: false } };
      },
      agree: async (picture, to) => {
        const said = await runner.run('picture.send', { id: picture.id, to: to.name });
        return said.status === 'ok' ? true : said.status === 'refused' && said.reason === 'not-confirmed' ? 'All right. I have not sent it, so I have not looked at it.' : said.message;
      },
      // That one and no other. A yes was given to it by name.
      look: (to, messages) => activity.track('thinking', async () => {
        const provider = ai.provider(to.provider);
        if (provider === undefined) throw new VictorError('PROVIDER_NOT_CONFIGURED', `${to.name} is no longer set up.`, { technical: to.provider });
        try {
          return (await provider.generate({ model: to.model, messages, maxOutputTokens: 4_096 })).text;
        } catch (error) {
          throw new VictorError('PROVIDER_ERROR', `${to.name} could not look at it: ${error instanceof Error ? error.message : String(error)}`, { technical: 'vision request failed' });
        }
      }, { label: 'Looking...', detail: 'a picture' }),
    });
    actions.registerAll(visionActions({ vision: () => vision, settings }));

    const shellCall = platform.kind === 'tauri' && typeof window !== 'undefined' ? tauriInvoke() ?? undefined : undefined;
    const photoRoots = () => parseFolders(settings.get('vaultFolders'));
    const bytesOf = (given: unknown) => new Uint8Array(given instanceof ArrayBuffer ? given : Array.isArray(given) ? Uint8Array.from(given as number[]) : new ArrayBuffer(0));
    const album = new Album({
      store, logger: logger.child('photos'), vision: () => vision,
      files: async () => { await fileCatalogue.refresh(); return fileCatalogue.state.files; },
      eyes: shellCall === undefined ? null : {
        heads: async (paths, each) => {
          const all = bytesOf(await shellCall<unknown>('photo_heads', { paths, each, roots: photoRoots() }));
          const view = new DataView(all.buffer);
          let at = 0;
          return paths.map(() => { const long = at + 4 <= all.length ? view.getUint32(at, true) : 0; const one = all.subarray(at + 4, at + 4 + long); at += 4 + long; return one; });
        },
        part: async (path, from, many) => bytesOf(await shellCall<unknown>('photo_part', { path, from, many, roots: photoRoots() })),
        small: async (path, size) => new Blob([bytesOf(await shellCall<unknown>('photo_small', { path, size, roots: photoRoots() }))], { type: 'image/jpeg' }),
      },
    });
    const photoDesk = new PhotoDesk(album, bus, async (many) => {
      const who = await vision.who();
      if ('reason' in who) return who.reason;
      if (who.looker.local) return true;
      const said = await runner.run('picture.sendMany', { many, to: who.looker.name });
      return said.status === 'ok' ? true : said.status === 'refused' && said.reason === 'not-confirmed' ? 'All right. I have sent none of them, so I have not looked.' : said.message;
    });
    actions.registerAll(photoActions({ desk: photoDesk }));
    const mapSquares: Fetch | null = shellCall === undefined ? null : async (kind, z, x, y, date) => new Blob([bytesOf(await shellCall<unknown>('map_square', { kind, z, x, y, date }))]);
    const ready = new Ready({
      invoke: shellCall === undefined ? null : (command, args) => shellCall(command, args),
      service: () => { const { provider } = ai.describeSelection(classify('')); return provider === null || provider.location === 'local' ? null : provider.id; },
      searches: () => searching !== null && !searching.hasKeyFor('api.tavily.com'),
      still: () => gaming.easy,
    });
    // On a call the question is being said, and that is as good as typed.
    let hearing = false;
    voice.subscribe((state) => { const now = state.micLive && state.state !== 'speaking'; if (now && !hearing) ready.for(null); hearing = now; });
    const earthDesk = new EarthDesk({
      bus, maps: mapSquares !== null, home: { get: () => settings.get('homeTown'), set: (town) => { void settings.set('homeTown', town); } },
      ask: platform.kind === 'tauri' ? async (url) => webTransport.fetch(url) : null,
      photos: () => album.state.photos.flatMap((one) => (one.place === null ? [] : [{ id: one.path, name: one.name, latitude: one.place[0], longitude: one.place[1] }])),
    });
    actions.registerAll(earthActions({ desk: earthDesk }));
    const saveMade = toComputer(shellCall === undefined ? null : shellCall as never, () => parseFolders(settings.get('vaultFolders')));
    // A design or a drawing is written out part by part, which is longer than any reply, and is
    // better for a little thought than for a great deal of it.
    const LONG_WORK = { atLeast: 12_000, effort: 'medium' } as const;
    const askOnce = async (system: string, words: string) => (await activity.track('thinking', () => ai.generate([{ role: 'system', content: system }, { role: 'user', content: words }], classify('explain why'), undefined, LONG_WORK))).text;
    const solidDesk = new SolidDesk({
      bus, shelf, toComputer: saveMade, think: askOnce, build: buildAside, substance: (name) => lab.here(name) !== null,
      ...(shellCall === undefined ? {} : { find: async (name: string) => {
        await fileCatalogue.refresh();
        const wanted = name.trim().toLowerCase();
        const all = fileCatalogue.state.files;
        const one = all.find((file) => file.fileName.toLowerCase() === wanted) ?? all.find((file) => file.path.toLowerCase().endsWith(`\\${wanted}`) || file.path.toLowerCase().endsWith(`/${wanted}`));
        if (one === undefined) return null;
        const read = async (path: string) => bytesOf(await shellCall<unknown>('model_read', { path, roots: photoRoots() }));
        const folder = one.path.slice(0, one.path.length - one.fileName.length);
        // Its colours, or the rest of it, where they lie beside it.
        const near = all.filter((file) => file.path !== one.path && file.path.startsWith(folder) && !/[\\/]/.test(file.path.slice(folder.length)) && /\.(?:mtl|bin)$/i.test(file.fileName)).slice(0, 12);
        return { name: one.fileName, bytes: await read(one.path), beside: new Map(await Promise.all(near.map(async (file) => [file.fileName, await read(file.path)] as const))) };
      } }),
    });
    actions.registerAll(solidActions({ desk: solidDesk }));
    const paintDesk: PaintDesk = new PaintDesk({
      bus, shelf, toComputer: saveMade, think: askOnce, look: { points: pointsOf, png: pngOf },
      paint: shellCall === undefined ? null : {
        ready: () => (!inferenceTransport.hasCredential('mistral') ? 'Painting needs your Mistral key, in Settings under Keys.' : null),
        off: () => settings.get('allowPaidPictures') !== true,
        // The one that answers them first, and then two that Mistral's own pages show doing it.
        models: () => { const picked = ai.describeSelection(classify('')); return [...new Set([...(picked?.provider?.id === 'mistral' && picked.model ? [picked.model.id] : []), 'mistral-large-4', 'mistral-medium-latest', 'mistral-small-latest'])]; },
        ask: (body) => activity.track('thinking', () => inferenceTransport.request({ providerId: 'mistral', path: '/v1/chat/completions', body })),
        fetch: async (from) => {
          if ('data' in from) return (await fetch(from.data)).blob();
          const bytes = bytesOf(await shellCall<unknown>('made_picture', { id: 'id' in from ? from.id : '', url: 'url' in from ? from.url : '' }));
          return new Blob([bytes], { type: bytes[0] === 0xff ? 'image/jpeg' : bytes[0] === 0x52 ? 'image/webp' : 'image/png' });
        },
        agree: async (what) => { const said = await runner.run('picture.paint', { what }); return said.status === 'ok' ? true : said.status === 'refused' && said.reason === 'not-confirmed' ? 'All right. Nothing was painted, and nothing was spent.' : said.message; },
      },
    });
    actions.registerAll(paintActions({ desk: () => paintDesk }));
    const chemistryDesk = new ChemistryDesk(lab, bus, { experiments, filing, formFirst: () => settings.get('formFirst'), think: async (system, words) => (await ai.generate([{ role: 'system', content: system }, { role: 'user', content: words }], classify('explain why'), undefined, { effort: 'low' })).text });
    const spatialDesk: SpatialDesk = new SpatialDesk({
      bus, stage, lab, solid: solidDesk, paint: paintDesk, shelf, results: imageResults, chemistry: chemistryDesk, still: () => settings.get('reduceMotion'),
      // By the same question as in the menu that a palm opens. He cannot take something off without it.
      remove: async (id) => { const said = await runner.run('spatial.delete', { objectId: id }); return said.status === 'refused' ? 'All right, it stays.' : said.message; },
      clear: async () => { const said = await runner.run('spatial.clear', {}); return said.status === 'refused' ? 'All right, everything stays.' : said.message; },
    });
    actions.registerAll([...spatialActions(spatialDesk.scene, { toggle: (id) => spatialDesk.toggle(id) }), ...stageActions(() => spatialDesk)]);

    /**
     * The cache of what was said in earlier conversations.
     *
     * Built from the same store the Conversations screen reads, so there is
     * one archive and not a second copy that can fall behind it.
     */
    const recall = new Recall({ conversations });

    /**
     * What Victor works out about how this person works.
     *
     * On the same store as everything else, in its own namespace, so
     * clearing it cannot touch memory or settings and clearing memory
     * cannot touch it.
     */
    const routine = new RoutineMemory({ store });

    /*
      Move what Victor has noticed somewhere the person can see it.

      The habits were always found; they lived only in RoutineMemory's own
      store and coloured a brief, which means Victor held beliefs about
      someone that they could not read, correct or delete. Writing them into
      long-term memory as observed records is what makes that auditable.

      Run at startup rather than on a timer. A habit that has held for a
      week will still be there at the next launch, and a background job
      writing claims about somebody while they are mid-sentence is not worth
      the few hours it would save.
    */
    void rememberHabits({ routine, memory, store, logger }).catch((error: unknown) => {
      logger.warn('Could not write down what Victor has noticed.', {
        reason: error instanceof Error ? error.message : String(error),
      });
    });

    /**
     * Victor acting rather than only answering.
     *
     * Built here because this is the only place that holds all four parts at
     * once - the router, the action registry, the runner with its
     * confirmation gate, and the persona. Anywhere else would have to be
     * handed them, and a second place that knows how they fit is a second
     * place for them to be fitted differently.
     *
     * Not yet on the conversation path. `AIRouter.generate` does not stream,
     * and the reply path does: routing every message through this would take
     * streaming away from every answer, which is a regression the user would
     * notice before they noticed the actions. The remaining work is to stream
     * the final answer once the tool rounds have finished, not to flip a
     * switch.
     */
    const agent = connectAgent({
      router: ai,
      registry: actions,
      runner,
      systemPrompt: SYSTEM_PROMPT,
    });

    /*
      Background work. Registered here rather than with the other
      actions because a job needs an agent of its own: each one carries
      its own AbortSignal, so stopping one job does not stop the rest
      or the conversation.

      The background prompt differs in one way that matters. A job runs
      with nobody watching, so it cannot ask a question and wait - and
      the action runner already refuses anything needing confirmation
      when there is no one to ask. The job reports that as `needs-you`
      rather than as a failure, because nothing broke: it reached
      something that is yours to decide.
    */
    actions.registerAll(
      backgroundActions({
        work: background,
        perform: async (instruction, signal) => {
          const worker = connectAgent({
            router: ai,
            registry: actions,
            runner,
            systemPrompt: `${SYSTEM_PROMPT}\n\nYou are working in the background. Nobody is watching, so you cannot ask a question and wait for an answer. Finish what you can, and if something genuinely needs their decision, stop and say exactly what you need.`,
            signal,
            background: true,
          });

          const turn = await worker.turn(instruction);
          const blocked = turn.reports.some(
            (report) =>
              report.result.status === 'refused' && report.result.reason === 'not-confirmed',
          );

          return { text: turn.text, ...(blocked ? { blocked: true } : {}) };
        },
      }),
    );

    const orchestrator = new VictorOrchestrator({
      ...(desktop !== null ? { desktop } : {}),
      ...(shell !== null ? { openInside: (url: string) => shell<void>('browser_open', { url }) } : {}),
      research,
      running,
      stage,
      vision,
      photos: photoDesk,
      earth: earthDesk,
      solid: solidDesk,
      paint: paintDesk,
      chemistry: chemistryDesk, spatial: spatialDesk,
      settings,
      conversations,
      activity,
      projects,
      memory,
      notepad,
      timekeeper,
      recall,
      permissions,
      knowledge,
      logger,
      bus,
      // Without this the router was built, reported in the status panel, and
      // never asked anything: every conversational message fell through to
      // "no language provider is configured" while a model sat running on the
      // machine. Wiring, not capability, was the whole of that fault.
      ai,
      runner,
      agent,
      routine,
      actions,
      // Both were constructed above and handed only to the action registry,
      // so "what's on my calendar" and "read my inbox" answered with a
      // not-built card while the providers sat wired to nothing. Reading is
      // theirs; every write still goes through the runner.
      gmail: mail,
      calendar,
      outbound,
    });

    /**
     * Teach the registry what is actually installed, and keep asking.
     *
     * Backgrounded on purpose: probing takes a round trip and sometimes a
     * timeout, and startup must not wait on a service that may not be
     * running. The seeded local entry is `unavailable`, so until this lands
     * the router simply has no local model and says so.
     *
     * It repeats, which the one-shot version did not, and that was a real
     * hole rather than a refinement. Victor now refuses cloud inference by
     * default, so a machine where Ollama starts a moment after Victor - or is
     * started *because* Victor just said it was missing - stayed dead until
     * the app was restarted. The obvious next action, "start Ollama and try
     * again", did not work, and nothing on screen said why.
     *
     * The poll stops the moment it succeeds, and it costs one request to
     * localhost, so the cost of asking again is close to nothing and the
     * cost of not asking is a user who thinks the feature is broken.
     */
    const probeLocalModels = async (): Promise<boolean> => {
      try {
        // `refresh()`, not `getAvailableModels()`. The latter caches an empty
        // list when a probe fails, so every later call would return that
        // cached emptiness without ever reaching Ollama again - and this
        // poll would have looked like it was working while doing nothing.
        const installed = await ollama.refresh();
        if (installed.length === 0) return false;

        const hardware = await platform.getHardwareProfile();
        const assessed = assessInstalledModels(installed, hardware);
        ai.registry.replaceProviderModels('ollama', assessed);

        const usable = assessed.filter((model) => model.status !== 'unavailable').length;
        // Speed or capability, as the user asked. The default is speed: a
        // 7B at four-bit runs at a few tokens a second on a CPU where a 3B
        // runs at several times that, and an assistant that takes forty
        // seconds to say hello stops being used.
        const chosen =
          (settings.get('localModelPreference') === 'capable'
            ? preferredLocalModel(assessed)
            : fastestLocalModel(assessed)
          )?.id ?? null;
        // Told to the router AND to the provider, not merely logged.
        //
        // This is the "largest that fits" decision, and until it was wired
        // the router ignored it and answered on whichever model the registry
        // listed first. The provider needed telling too: its `activeModel`
        // fell back to the first installed model, so the Local AI screen
        // named a 7B as active while a 3B wrote the replies. One decision,
        // told to everything that reports it, is the only way those two
        // cannot drift apart.
        // The LOCAL slot, not the general one. This answers "what fits this
        // machine", which is not the same question as "what should answer".
        // Writing it to the general slot meant this poll - which repeats
        // until Ollama appears - overwrote a deliberate cloud choice
        // whenever Ollama started after Victor did. A Mistral key pasted
        // into Settings then stopped working minutes later, for no reason
        // the user could see.
        ai.setPreferredLocalModel(chosen);
        ollama.setModel(chosen);

        logger.info('Local models registered.', { installed: assessed.length, usable, chosen });
        // The status panel is computed from the registry, and until this
        // point it held only a placeholder. Without the event it goes on
        // reporting that nothing is configured while a model answers.
        bus.emit('AI_MODELS_REGISTERED', { provider: 'ollama', usable, chosen });

        // Load the weights now, while nobody is waiting. The first request
        // after a model is chosen reads several gigabytes off disk, and that
        // cost otherwise lands on whatever the user types first - usually
        // "hello", the one message that should feel instant.
        if (chosen !== null) {
          void ollama.warm(chosen).then((warmed) => {
            logger.info(warmed ? 'Local model warmed.' : 'Local model did not warm.', { chosen });
          });
        }

        return true;
      } catch (error) {
        logger.debug('Local model probe failed; the placeholder entry stands.', error);
        return false;
      }
    };

    /**
     * Ask the shell which cloud keys exist, then ask those providers what
     * they actually run.
     *
     * Neither half was happening, and between them they made every cloud
     * provider unreachable however good the key was. The transport was built
     * with `configuredProviders: ['ollama']` and a comment saying "the shell
     * confirms the rest" - and nothing ever asked it to. So
     * `hasCredential('mistral')` answered false for ever,
     * `MistralProvider.isConfigured()` reported "not configured", and the
     * router had one candidate. `refreshCredentials` existed and was tested;
     * it simply had no caller outside the test.
     *
     * The second half matters for honesty rather than reachability. The
     * registry seeds cloud models from documentation and marks them
     * `unverified`, on the understanding that the live list replaces them -
     * which only Ollama ever did. Now a configured provider is asked, and a
     * model the provider itself names becomes `available`. One it does not
     * name stays `unverified` and says so, which is the difference between a
     * list and a guess.
     */
    const refreshCloudModels = async (): Promise<readonly string[]> => {
      if (!canRefreshCredentials(inferenceTransport)) return [];

      let configured: readonly string[];
      try {
        configured = await inferenceTransport.refreshCredentials();
      } catch (error) {
        logger.debug('The shell did not report which keys it holds.', error);
        return [];
      }

      for (const id of configured) {
        // Ollama has its own probe, which also assesses what the hardware can
        // actually run - a question no cloud provider has.
        if (id === 'ollama') continue;
        const provider = ai.provider(id);
        if (!provider) continue;

        try {
          const models = await provider.getAvailableModels();
          if (models.length === 0) continue;
          ai.registry.replaceProviderModels(id, models);
          const usable = models.filter((model) => model.status !== 'unavailable').length;

          /**
           * Pin Mistral Large to the newest one the account actually serves.
           *
           * The registry seeds `mistral-large-latest` from documentation and
           * marks it unverified, because Mistral publishes no API id for
           * Large 4 and the dated Large it does publish is Large 3,
           * deprecated. So the id cannot be known in advance - only read from
           * what the account lists, which is what just arrived.
           *
           * Narrow on purpose. It re-pins only a Mistral Large selection the
           * account does not serve: a seeded alias, or a dated id since
           * retired. A model chosen deliberately and still listed is left
           * alone, because "do not change my model" has to mean something.
           *
           * The pin goes to the router and NOT to the `languageModel` setting.
           * That setting is an enum, and `coerceSetting` replaces a value
           * outside its options with the default - so writing a live id like
           * `mistral-large-2610` would silently reset the setting to the
           * seeded alias and the pin would look like it had worked while
           * doing nothing. The enum stays what it is, a stated preference for
           * a family; which model that resolved to is reported by
           * `describeReasoning`, which already answers "what would actually
           * answer" and is on the Diagnostics screen.
           */
          let chosen: string | null = null;
          const selected = settings.get('languageModel');
          const served = models.map((model) => model.id);

          /*
            The chosen model, pinned, whoever serves it.

            This was missing entirely: nothing ever told the router which
            cloud model the person had picked, so connecting a key added
            candidates and changed no preference. With "prefer local
            inference" on by default, local then won every time, and Victor
            went on answering from Ollama with a paid key sitting unused in
            Settings - which is exactly what it looked like from outside.

            A key is not on its own a decision to use the cloud. The
            decision is the model named in Settings, and this honours it
            only when the provider actually serves that id.
          */
          if (served.includes(selected)) {
            ai.setPreferredModel(selected);
            chosen = selected;
            logger.info('Pinned the chosen cloud model.', { provider: id, model: selected });
          } else if (id === 'mistral') {
            const decision = pinDecision(selected, served);

            if (decision.kind === 'repin') {
              ai.setPreferredModel(decision.id);
              chosen = decision.id;
              logger.info('Pinned Mistral Large from the live list.', {
                from: selected,
                to: decision.id,
              });
            } else if (decision.kind === 'no-large') {
              // Said rather than silently downgraded to a medium or a small.
              logger.warn('No Mistral Large is served by this account.', { selected });
            } else if (decision.kind === 'fallback') {
              /*
                Actually pinned, not merely announced.

                This branch used to log that Victor "will answer on another
                Mistral model" and then pin nothing at all. The router kept
                pointing at a model the account does not serve, so every
                request failed and the log said the opposite. A message
                that describes a fallback which does not happen is worse
                than no message: it sends you looking anywhere but here.
              */
              ai.setPreferredModel(decision.id);
              chosen = decision.id;
              logger.warn(
                'The chosen model is not served by this account. Victor is answering on the closest one it does serve.',
                { selected, using: decision.id, served },
              );
            } else if (decision.kind === 'unavailable') {
              logger.warn(
                'The chosen model is not served by this account, and neither is any other Mistral chat model. Check the key and the plan.',
                { selected, served },
              );
            }
          }

          logger.info('Cloud models registered.', { provider: id, usable });
          bus.emit('AI_MODELS_REGISTERED', { provider: id, usable, chosen });
        } catch (error) {
          // One provider being unreachable must not stop the others. The
          // seeded entries stand, and they are marked unverified.
          logger.debug('A cloud provider did not list its models.', { provider: id, error });
        }
      }

      return configured;
    };

    void refreshCloudModels();

    /**
     * And again whenever a key is saved, so pasting one into Settings works
     * without a restart. That is the whole point of holding keys in the shell
     * rather than in a file the user has to edit and then relaunch.
     */
    bus.on('CREDENTIALS_CHANGED', () => void refreshCloudModels());

    void (async () => {
      if (await probeLocalModels()) return;

      const timer = setInterval(() => {
        void probeLocalModels().then((found) => {
          if (found) clearInterval(timer);
        });
      }, LOCAL_PROBE_INTERVAL_MS);

      // Never keep the process alive on its own account. In Node this is a
      // real handle; in a browser `unref` does not exist, hence the guard.
      (timer as unknown as { unref?: () => void }).unref?.();
      // A timer that outlives the kernel would go on probing after shutdown
      // and keep a reference to a bus nobody is listening to.
      bus.on('victor:shutdown', () => clearInterval(timer));
    })();

    /**
     * The phone relay.
     *
     * Only in the shell, and only when switched on. Both halves matter: a
     * browser cannot hold the token, and a mailbox that makes Victor act is not
     * something to have running because a default said so.
     *
     * The watcher reads its configuration through a function rather than a
     * snapshot, so editing the address or the key in Settings takes effect on
     * the next poll instead of at the next restart.
     */
    const relay =
      googleTransport === null
        ? null
        : new RelayWatcher({
            gmail: new GmailProvider({ transport: googleTransport }),
            sink: orchestrator,
            config: () => ({
              ownerAddress: settings.get('relayOwnerAddress'),
              secret: settings.get('relaySecret'),
              directiveMarker: settings.get('relayDirectiveMarker'),
            }),
            intervalSeconds: settings.get('relayPollSeconds'),
            log: (message, detail) => logger.info(message, detail),
          });

    const applyRelaySetting = () => {
      if (!relay) return;
      const wanted = settings.get('relayEnabled');
      if (wanted && !relay.running) {
        relay.start();
        logger.info('Phone relay started.', { every: settings.get('relayPollSeconds') });
      } else if (!wanted && relay.running) {
        relay.stop();
        logger.info('Phone relay stopped.');
      }
    };

    applyRelaySetting();
    settings.subscribe((_values, changed) => {
      if (changed.includes('relayEnabled')) applyRelaySetting();
    });

    /**
     * The direct connection: the phone reaching this machine over Tailscale.
     *
     * Two halves. The shell owns the socket and every guard on it - peer
     * address, shared key, body size - because a check written in the web view
     * could be walked around by anything able to call the command directly.
     * This half owns running the instruction, because the orchestrator is here.
     *
     * It shares the relay's key rather than introducing a second one. Two
     * secrets for two doors into the same house is how one of them ends up
     * weak.
     */
    const phone =
      googleTransport === null
        ? null
        : new PhoneListener({
            sink: orchestrator,
            // Read per command, so moving the Shortcut over and flipping the
            // setting takes effect at once. See protocol.ts.
            directiveMarker: () => settings.get('relayDirectiveMarker'),
            /**
             * Through Tauri's own module, not a global.
             *
             * This read `window.__TAURI__.event.listen`, which Tauri 2 does
             * not define unless `withGlobalTauri` is on. It is not, so the
             * phone listener threw "the shell event bridge did not load" the
             * moment it started and no phone command ever arrived - the third
             * place in this file that hand-rolled a lookup the official
             * module already does correctly.
             *
             * Imported lazily so the browser build does not pull in a module
             * it can never use, and so the failure lands at the moment of use
             * with a real message rather than at load.
             */
            listen: async (event, handler) => {
              const { listen: subscribe } = await import('@tauri-apps/api/event');
              return subscribe(event, (message) => handler(message.payload as never));
            },
            reply: async (id, text) => {
              await shellInvoke('phone_reply', { id, text });
            },
            log: (message, detail) => logger.info(message, detail),
          });

    const applyPhoneSetting = () => {
      if (!phone) return;
      const wanted = settings.get('phoneListenerEnabled');

      if (wanted && !phone.running) {
        void (async () => {
          try {
            const status = await shellInvoke<{ addresses: string[] }>('start_phone_listener', {
              port: settings.get('phoneListenerPort'),
              key: settings.get('relaySecret'),
              ranges: settings.get('phoneAllowedRanges'),
            });
            await phone.start();

            logger.info('Phone listener started.', {
              port: settings.get('phoneListenerPort'),
              addresses: status.addresses,
            });

            // An empty address list is a different problem from a listener
            // that failed to start, and the fix is different too.
            if (status.addresses.length === 0) {
              this.#warnings.push(
                'Victor is listening for your phone, but Tailscale does not appear to be running, so nothing can reach it yet.',
              );
            }
          } catch (error) {
            logger.warn('Phone listener could not start.', error);
          }
        })();
      } else if (!wanted && phone.running) {
        phone.stop();
        logger.info('Phone listener stopped.');
      }
    };

    applyPhoneSetting();
    settings.subscribe((_values, changed) => {
      if (changed.includes('phoneListenerEnabled')) applyPhoneSetting();
    });

    /**
     * Watch free disk space, and clear Victor's own rebuildable caches when it
     * runs low.
     *
     * Polled rather than event-driven because no host offers an event for it.
     * Every ten minutes: often enough to notice a disk filling, rare enough
     * that it costs nothing, and nowhere near frequent enough to react to a
     * momentary dip - which is deliberate, because free space is a reading and
     * `assessDiskPressure` has a warning band precisely so there is a moment
     * to intervene before anything is removed.
     *
     * On a browser this finds an origin quota rather than a disk and declines
     * to act, which is the honest answer rather than a missing feature.
     */
    const diskWatch = setInterval(() => {
      void (async () => {
        const thresholdGb = settings.get('diskCleanupThresholdGb');
        if (thresholdGb <= 0) return;

        const verdict = assessDiskPressure(
          await platform.getVolumeStats(),
          thresholdGb * 1024 ** 3,
        );
        if (verdict.level === 'unmeasurable' || verdict.level === 'ample') return;

        // Only the rebuildable entry. Everything else in `Reclaimable` needs
        // the user to ask, whatever the disk is doing.
        const cleared = verdict.shouldReclaim
          ? (await storage.reclaim('orphan-index')).items
          : 0;

        // Said out loud either way, and after the fact so the count is real.
        // An automatic action nobody is told about is precisely what the
        // storage report refused to build.
        logger.info(verdict.message, { level: verdict.level, cleared });
        bus.emit('DISK_PRESSURE', {
          level: verdict.level === 'critical' ? 'critical' : 'low',
          message: verdict.message,
          cleared,
        });
      })().catch((error: unknown) => {
        logger.debug('Disk pressure check failed.', error);
      });
    }, 10 * 60 * 1000);
    // Node keeps the process alive for a bare interval; the browser does not
    // care either way, and the shell should not be held open by a timer.
    (diskWatch as unknown as { unref?: () => void }).unref?.();

    /**
     * The brightness, while a film or a game is on.
     *
     * Two things happen here and the order is the feature:
     *
     *   RECOVERY FIRST, AND UNCONDITIONALLY. `start` begins by looking for a
     *   baseline left on disk by a previous run. One being there means a
     *   screen was dimmed and never put back - Victor was killed, or the
     *   machine lost power, mid-film. That is owed whether or not the feature
     *   is still switched on, so the recovery is not behind the switch.
     *
     *   THEN WATCHING, ONLY IF ASKED. Off until the person turns it on, and
     *   doing nothing at all until they have given brightness numbers. The
     *   detection runs either way; with no numbers there is nothing to apply,
     *   and Victor guessing a brightness on somebody's behalf is worse than
     *   Victor doing nothing.
     *
     * The poll is slow on purpose. Asking Windows what is playing is cheap,
     * but asking a monitor over DDC/CI is not - it is a round trip down the
     * display cable - so the levels are only read when the activity has
     * already settled, not on every tick.
     */
    const brightness = new BrightnessKeeper({
      port: new ShellDisplays(),
      memory: new BrightnessMemory({ store }),
      onChange: (note) => logger.info(`Brightness: ${note}`),
    });

    void brightness.start().catch((error: unknown) => {
      logger.debug('Brightness watch could not start.', error);
    });

    const brightnessWatch = setInterval(() => {
      void brightness.tick().catch((error: unknown) => {
        logger.debug('Brightness check failed.', error);
      });
    }, BRIGHTNESS_POLL_MS);
    (brightnessWatch as unknown as { unref?: () => void }).unref?.();

    /**
     * Putting it back on the way out.
     *
     * The disk record covers the case where this never runs. This is the
     * ordinary case, and it is the one that matters day to day: quitting
     * Victor in the middle of a film should not leave the screen dim.
     */
    bus.on('victor:shutdown', () => {
      clearInterval(brightnessWatch);
      void brightness.stop().catch((error: unknown) => {
        logger.debug('Brightness could not be put back on shutdown.', error);
      });
    });

    /**
     * Victor glancing at the screen.
     *
     * Off. Not "off by default" in the sense of a setting that something
     * else might flip - the switch is read from the store on every single
     * tick, so nothing in memory can keep it on, and a restart cannot
     * inherit it from a field that was still true.
     *
     * The loop is here rather than inside the watch so that the watch stays
     * a thing that can be stepped one tick at a time in a test. The gap
     * between ticks is longer than the gap the watch itself enforces, so the
     * limit that matters is the one that is tested.
     */
    const screen = new ScreenWatch({
      port: new ShellScreen(),
      memory: screenMemory,
    });

    const screenWatch = setInterval(() => {
      void screen.tick().catch((error: unknown) => {
        logger.debug('Screen look failed.', error);
      });
    }, SCREEN_POLL_MS);
    (screenWatch as unknown as { unref?: () => void }).unref?.();

    bus.on('victor:shutdown', () => {
      clearInterval(screenWatch);
      // Whatever was in hand goes with it. A frame outliving the session it
      // was taken in is the kind of thing nobody intends and everybody
      // regrets.
      screen.forget();
    });

    // Newly imported files are indexed in the background. Indexing failures
    // are recorded on the document, not thrown at the import, so a file that
    // cannot be read still imports successfully.
    projects.subscribe(() => {
      void knowledge.prune().catch((error: unknown) => {
        logger.debug('Index prune failed.', error);
      });
    });

    bus.emit('victor:ready', { startedAt: Date.now() });

    return {
      bus,
      logger,
      logBuffer,
      platform,
      paths,
      store,
      settings,
      permissions,
      brightness,
      screen,
      desktop,
      feed,
      glances,
      gaming,
      images,
      imageResults,
      stage,
      galaxy,
      vision,
      album,
      photoDesk,
      earthDesk,
      solidDesk,
      paintDesk,
      spatialDesk,
      saveMade,
      mapSquares,
      ready,
      web,
      research,
      lab,
      experiments,
      filing,
      shelf,
      actions,
      runner,
      activity,
      conversations,
      projects,
      memory,
      notepad,
      timekeeper,
      recall,
      passcode,
      voiceIdentity,
      voiceWatch,
      knowledge,
      found,
      background,
      fileCatalogue,
      status,
      storage,
      ai,
      backup,
      outbound,
      voice,
      george: natural,
      camera,
      orchestrator,
      google: googleTransport,
      gmail: mail,
      calendar,
      relay,
      listener: phone,
    };
  }

  /**
   * Prefer durable storage, fall back to memory with an explicit warning.
   * Never pretend a memory store is persistent.
   */
  async #resolveStore(logger: Logger): Promise<KeyValueStore> {
    if (this.#options.store) return this.#options.store;

    if (!IndexedDbStore.isSupported()) {
      this.#warnings.push(
        'This browser has storage disabled, so Victor cannot save settings or projects.',
      );
      logger.warn('IndexedDB unavailable; using a non-durable in-memory store.');
      return new MemoryKeyValueStore();
    }

    const candidate = new IndexedDbStore();
    try {
      // Prove the database actually opens before committing to it. A private
      // window can expose the API and still refuse to open a database.
      await candidate.keys('startup-probe');
      return candidate;
    } catch (error) {
      this.#warnings.push(
        'Victor could not open its local database, so settings and projects will not be saved.',
      );
      logger.error('IndexedDB probe failed; falling back to in-memory storage.', error);
      await candidate.close().catch(() => {});
      return new MemoryKeyValueStore();
    }
  }

  /** Release resources. Flushes pending settings writes first (spec 28). */
  async shutdown(reason = 'user'): Promise<void> {
    if (!this.#services) return;
    const { bus, settings, permissions, store, logger, activity, voice, camera } =
      this.#services;

    bus.emit('victor:shutdown', { reason });
    try {
      voice.shutdown();
      camera.shutdown();
      activity.reset();
      await settings.flush();
      await permissions.flush();
      await store.close();
    } catch (error) {
      logger.error('Problem during shutdown.', error);
    }

    bus.removeAll();
    this.#services = null;
    this.#starting = null;
    this.#status = 'idle';
  }
}
